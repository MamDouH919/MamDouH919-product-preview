import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { STORE_MODULES, TENANT_CONNECTION } from '../common/tenant/tenant.module';
import { StoreModule } from '../common/tenant/store-plan';
import { withTransaction } from '../common/tenant/with-transaction';
import { allocate, mulDiv } from '../common/money/money';
import { toMajor } from '../finance/order-money';
import { ACCOUNT } from '../finance/accounts';
import { JournalService } from '../finance/journal.service';
import { memo } from '../finance/journal-memo';
import { InventoryService, varianceLines } from '../inventory/inventory.service';
import { MovementType } from '../inventory/enums/movement-type.enum';
import { Product } from '../products/schemas/product.schema';
import { ReturnRequest, ReturnStatus } from '../returns/schemas/return-request.schema';
import { Refund, RefundStatus } from '../refunds/schemas/refund.schema';
import { OffersService, rulesOf } from '../offers/offers.service';
import { allowedInSlot } from '../offers/offer-pricing';
import { Order, OrderItem } from './schemas/order.schema';
import { OrderStatus } from './enums/order-status.enum';
import { ExchangeItemDto } from './dto/order.dto';

type JournalLines = Parameters<JournalService['post']>[0]['lines'];

/**
 * Swaps units of an order line for another item at the same price — a
 * faulty piece of a box replaced by another the box allows. The customer
 * pays nothing more and gets nothing back; what changes is stock and cost:
 *
 * - the replacement leaves the shelf at its cost;
 * - the replaced units come back to the shelf at what they cost, or, when
 *   faulty, their cost is written off as an inventory loss.
 *
 * Before delivery the costs sit in "goods awaiting delivery"; after it, in
 * cost of goods sold — so the books keep matching the orders either way.
 */
@Injectable()
export class OrderExchangeService {
  constructor(
    @InjectModel(Order.name) private orderModel: Model<Order>,
    @InjectModel(Product.name) private productModel: Model<Product>,
    @InjectModel(ReturnRequest.name) private returnModel: Model<ReturnRequest>,
    @InjectModel(Refund.name) private refundModel: Model<Refund>,
    @Inject(TENANT_CONNECTION) private connection: Connection,
    private readonly inventory: InventoryService,
    private readonly journal: JournalService,
    private readonly offers: OffersService,
    @Inject(STORE_MODULES) private readonly modules: readonly StoreModule[],
  ) {}

  private get takesStock() {
    return this.modules.includes(StoreModule.INVENTORY);
  }

  private get keepsBooks() {
    return this.modules.includes(StoreModule.FINANCE);
  }

  async exchange(orderId: string, dto: ExchangeItemDto, userId?: string): Promise<Order> {
    if (!Types.ObjectId.isValid(orderId)) throw new NotFoundException('Order not found');
    return withTransaction(this.connection, (session) => this.run(orderId, dto, userId, session));
  }

  private async run(orderId: string, dto: ExchangeItemDto, userId: string | undefined, session: ClientSession): Promise<Order> {
    const order = await this.orderModel.findById(orderId).session(session).exec();
    if (!order) throw new NotFoundException('Order not found');

    const delivered = order.status === OrderStatus.DELIVERED;
    if (order.status === OrderStatus.SHIPPED) {
      throw new BadRequestException('The order is on its way. Exchange items once it is delivered.');
    }
    if (order.status === OrderStatus.CANCELLED) throw new BadRequestException('A cancelled order cannot be exchanged.');

    const lineIndex = dto.lineIndex;
    const item = order.items[lineIndex];
    if (!item) throw new BadRequestException(`Order has no line ${lineIndex + 1}`);
    const quantity = dto.quantity ?? item.quantity;
    if (quantity > item.quantity) throw new BadRequestException(`Line ${lineIndex + 1} has only ${item.quantity} unit(s).`);
    if ((item.refundedQty ?? 0) > 0) throw new BadRequestException('Units of this line were refunded; it can no longer be exchanged.');
    if ((item.preorderQuantity ?? 0) > 0) throw new BadRequestException('Pre-ordered units cannot be exchanged before they arrive.');
    if (quantity < item.quantity && item.unitPriceMinor === undefined) {
      throw new BadRequestException('Lines of orders from before the books can only be exchanged whole.');
    }
    await this.assertNotBeingReturned(order, lineIndex, session);

    // ── The replacement ────────────────────────────────────────────────────
    const product = await this.productModel.findById(dto.productId).session(session).exec();
    if (!product) throw new BadRequestException('The replacement product no longer exists.');
    const hasVariants = (product.variants?.length ?? 0) > 0;
    const variant = dto.variantId ? product.variants?.find((v) => String(v._id) === dto.variantId) : undefined;
    if (hasVariants ? !variant : !!dto.variantId) throw new BadRequestException('Choose one of the product’s variants.');
    if (String(item.product) === dto.productId && String(item.variantId ?? '') === (dto.variantId ?? '')) {
      throw new BadRequestException('The replacement is the same item.');
    }
    // A box's item is replaced by one the box allows in that place.
    if (item.offer) {
      const offer = (await this.offers.findMany([String(item.offer.id)])).get(String(item.offer.id));
      const slot = offer ? rulesOf(offer).slots[item.offer.slot] : undefined;
      const fits =
        !slot ||
        allowedInSlot(slot, {
          productId: dto.productId,
          variantId: dto.variantId,
          categoryId: product.category ? String(product.category) : undefined,
          subCategoryId: product.subCategory ? String(product.subCategory) : undefined,
        });
      if (!fits) throw new BadRequestException('This item is not one the box allows in that place.');
    }

    const holding = delivered ? ACCOUNT.COGS : ACCOUNT.GOODS_AWAITING_DELIVERY;
    const reference = `Order #${order.orderNumber} (exchange)`;
    const ref = { order: order._id as Types.ObjectId };
    const journal: JournalLines = [];

    // Out goes the replacement, at its cost. Never ahead of stock.
    const tracksNew = this.takesStock && product.trackStock;
    let newCost: number | undefined;
    let newCostEstimated = false;
    if (tracksNew) {
      let movement;
      try {
        movement = await this.inventory.adjust(
          { productId: dto.productId, variantId: dto.variantId, type: MovementType.SALE, quantity, reference },
          userId,
          session,
        );
      } catch (error) {
        if (error instanceof BadRequestException) {
          throw new BadRequestException(`Not enough stock of the replacement: ${(error as Error).message}`);
        }
        throw error;
      }
      if (movement.valueMinor !== undefined && movement.valueMinor !== null) {
        newCost = -movement.valueMinor;
        newCostEstimated = movement.costEstimated;
        journal.push(
          { account: holding, debitMinor: newCost, ...ref },
          { account: ACCOUNT.INVENTORY, creditMinor: newCost, ...ref },
        );
      }
    }

    // Back come the replaced units — on the shelf, or written off when faulty.
    const share =
      item.costMinor === undefined || item.costMinor === null
        ? undefined
        : quantity === item.quantity
          ? item.costMinor
          : mulDiv(item.costMinor, quantity, item.quantity);
    let restocked = false;
    if (item.stockDeducted && dto.restock) {
      let movement;
      try {
        movement = await this.inventory.adjust(
          {
            productId: String(item.product),
            variantId: item.variantId ? String(item.variantId) : undefined,
            type: MovementType.RETURN,
            quantity,
            reference,
          },
          userId,
          session,
          share,
        );
      } catch (error) {
        if (error instanceof BadRequestException || error instanceof NotFoundException) {
          throw new BadRequestException(
            `The replaced item can't go back on the shelf (${(error as Error).message}). Exchange it without restocking.`,
          );
        }
        throw error;
      }
      restocked = true;
      const value = movement.valueMinor ?? 0;
      if (share !== undefined) {
        journal.push(
          { account: ACCOUNT.INVENTORY, debitMinor: value, ...ref },
          { account: holding, creditMinor: share, ...ref },
          ...varianceLines(movement.varianceMinor ?? 0).map((l) => ({ ...l, ...ref })),
        );
      } else if (value > 0) {
        journal.push(
          { account: ACCOUNT.INVENTORY, debitMinor: value, ...ref },
          { account: ACCOUNT.INVENTORY_LOSSES, creditMinor: value, ...ref },
        );
      }
    } else if (share !== undefined && share > 0) {
      // Faulty: what it cost is a loss, not the cost of a sale.
      journal.push(
        { account: ACCOUNT.INVENTORY_LOSSES, debitMinor: share, ...ref },
        { account: holding, creditMinor: share, ...ref },
      );
    }

    // ── The order's lines ──────────────────────────────────────────────────
    const from = {
      product: item.product,
      variantId: item.variantId,
      name: item.name,
      variantLabel: item.variantLabel,
      sku: item.sku,
    };
    const to = {
      product: product._id as Types.ObjectId,
      variantId: variant?._id,
      name: product.name,
      variantLabel: variant?.label,
      sku: variant?.sku ?? product.sku,
    };
    const looks = { ...to, image: product.images?.[0], slug: product.slug };
    // Costs are only kept on lines when the store keeps books (as at checkout).
    const costs = this.keepsBooks
      ? { costMinor: newCost, costEstimated: newCostEstimated, costReturnedMinor: 0 }
      : {};

    let newLineIndex = lineIndex;
    if (quantity === item.quantity) {
      Object.assign(item, looks, costs, { stockDeducted: tracksNew });
    } else {
      // Part of the line: the swapped units become a line of their own, at
      // the same price and with their share of its discounts. Appended, so no
      // other line's index moves.
      const keep = item.quantity - quantity;
      const offerPart = item.offerDiscountMinor ?? 0;
      const couponPart = (item.discountMinor ?? 0) - offerPart;
      const [offerKeep, offerMove] = allocate(offerPart, [keep, quantity]);
      const [couponKeep, couponMove] = allocate(couponPart, [keep, quantity]);
      const unit = item.unitPriceMinor!;

      const moved: OrderItem = {
        ...(item as unknown as { toObject(): OrderItem }).toObject(),
        ...looks,
        quantity,
        lineTotal: toMajor(unit * quantity),
        lineTotalMinor: unit * quantity,
        discountMinor: offerMove + couponMove,
        ...(item.offer ? { offerDiscountMinor: offerMove } : {}),
        stockDeducted: tracksNew,
        refundedQty: 0,
        refundedMinor: 0,
        preorderQuantity: 0,
        costEstimated: false,
        costReturnedMinor: 0,
        costMinor: undefined,
        ...costs,
      };
      Object.assign(item, {
        quantity: keep,
        lineTotal: toMajor(unit * keep),
        lineTotalMinor: unit * keep,
        discountMinor: offerKeep + couponKeep,
        ...(item.offer ? { offerDiscountMinor: offerKeep } : {}),
        ...(this.keepsBooks && share !== undefined ? { costMinor: item.costMinor! - share } : {}),
      });
      order.items.push(moved);
      newLineIndex = order.items.length - 1;
    }

    const exchangeId = new Types.ObjectId();
    order.exchanges.push({
      _id: exchangeId,
      lineIndex,
      newLineIndex,
      quantity,
      from,
      to,
      restocked,
      note: dto.note?.trim() || undefined,
      by: userId ? new Types.ObjectId(userId) : undefined,
      at: new Date(),
    });
    await order.save({ session });

    if (this.keepsBooks && journal.length) {
      await this.journal.post(
        {
          date: new Date(),
          source: { type: 'order', id: order._id as Types.ObjectId, number: order.orderNumber, event: `exchanged:${exchangeId}` },
          lines: journal,
          memo: memo('order_exchanged', { order: order.orderNumber, qty: quantity }),
          createdBy: userId,
        },
        session,
      );
    }
    return order;
  }

  /** A line being returned or refunded is settled that way, not swapped. */
  private async assertNotBeingReturned(order: Order, lineIndex: number, session: ClientSession) {
    const [returning, refunding] = await Promise.all([
      this.returnModel
        .exists({ order: order._id, status: { $ne: ReturnStatus.REJECTED }, 'items.lineIndex': lineIndex })
        .session(session),
      this.refundModel
        .exists({ order: order._id, status: { $in: [RefundStatus.REQUESTED, RefundStatus.APPROVED] }, 'lines.lineIndex': lineIndex })
        .session(session),
    ]);
    if (returning) throw new BadRequestException('This line is in a return. Settle the return instead of exchanging it.');
    if (refunding) throw new BadRequestException('This line has a refund in progress.');
  }
}
