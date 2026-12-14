import { CSV_BOM, csvCell } from '../common/helpers/csv';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, QueryFilter, Types } from 'mongoose';
import type { StoreInfo } from '../common/tenant/store-info';
import { STORE_INFO, STORE_MODULES, TENANT_CONNECTION } from '../common/tenant/tenant.module';
import { StoreModule } from '../common/tenant/store-plan';
import { withTransaction } from '../common/tenant/with-transaction';
import { DEFAULT_CURRENCY, formatMinor, MoneyError } from '../common/money/money';
import { safeTimeZone, zonedDayRange } from '../common/helpers/time-zone';
import { JournalService } from '../finance/journal.service';
import { PaymentsService } from '../finance/payments.service';
import { ACCOUNT } from '../finance/accounts';
import { orderAmounts, outstandingOf, paymentStatusFor, priceOrderShares, priceToMinor, toMajor } from '../finance/order-money';
import { allocate } from '../common/money/money';
import { OffersService, rulesOf } from '../offers/offers.service';
import { OfferIssue, priceBox } from '../offers/offer-pricing';
import { Offer } from '../offers/schemas/offer.schema';
import * as bcrypt from 'bcrypt';
import { nanoid } from 'nanoid';
import { Order, OrderItem } from './schemas/order.schema';
import { Counter } from './schemas/counter.schema';
import { preorderUnits, Product } from '../products/schemas/product.schema';
import { Setting } from '../settings/schemas/setting.schema';
import { LocalizedField } from '../common/schemas/localized-field.schema';
import { InventoryService, varianceLines } from '../inventory/inventory.service';
import { StockMovement } from '../inventory/schemas/stock-movement.schema';
import { MovementType } from '../inventory/enums/movement-type.enum';
import { AdjustStockDto } from '../inventory/dto/adjust-stock.dto';
import { CustomersService } from '../customers/customers.service';
import { Customer } from '../customers/schemas/customer.schema';
import { CustomerAuthService } from '../customer-auth/customer-auth.service';
import { CouponError, CouponsService } from '../coupons/coupons.service';
import { PriceListService } from '../price-list/price-list.service';
import { AddressFields } from '../customers/schemas/customer.schema';
import { OrderNotificationsService } from './order-notifications.service';
import {
  ORDER_TRANSITIONS,
  OrderPaymentStatus,
  OrderStatus,
  PaymentMethod,
} from './enums/order-status.enum';
import {
  CreateGuestOrderDto,
  ExportOrdersDto,
  CreateOrderDto,
  OrderItemInputDto,
  QueryOrdersDto,
} from './dto/order.dto';
import { memo } from '../finance/journal-memo';
import { OnlinePaymentsService } from '../online-payments/online-payments.service';
import { TenantConnectionService } from '../common/helpers/dynamic-connection';

/** Why a basket line cannot be bought as it stands. */
export type QuoteIssue = 'unavailable' | 'no_price' | 'insufficient_stock';

/** One basket line priced against the live catalogue. */
export interface QuoteLine {
  productId: string;
  variantId?: string;
  name?: LocalizedField;
  variantLabel?: string;
  sku?: string;
  image?: string;
  slug?: string;
  unitPrice?: number;
  quantity: number;
  lineTotal: number;
  unitPriceMinor?: number;
  lineTotalMinor: number;
  /** Units that can be sold right now; null when the line is not stock-limited. */
  available: number | null;
  /**
   * Units that can be pre-ordered on top of `available` (other warehouses'
   * stock), when the store takes pre-orders; 0 otherwise or when not limited.
   */
  preorderAvailable: number;
  /** Of `quantity`, how many would be pre-ordered. */
  preorderQuantity: number;
  issue?: QuoteIssue;
  /** Set on the items of a box. */
  offerId?: string;
  offerInstance?: string;
  offerSlot?: number;
}

/** A box in the basket, priced. Its items are the lines with the same `instance`. */
export interface QuoteBox {
  instance: string;
  offerId: string;
  name?: LocalizedField;
  slug?: string;
  pricingType?: string;
  value?: number;
  /** The items at their own prices, the extra for pricier items, and what the box comes to. */
  base: number;
  surcharge: number;
  price: number;
  discount: number;
  baseMinor: number;
  surchargeMinor: number;
  priceMinor: number;
  discountMinor: number;
  allowCoupons: boolean;
  issue?: OfferIssue;
}

export interface Quote {
  items: QuoteLine[];
  boxes: QuoteBox[];
  subtotal: number;
  /** Everything taken off: the boxes' discounts and the coupon's. */
  discount: number;
  /** Of `discount`, what the boxes took off. */
  offerDiscount: number;
  /** Of `discount`, what the coupon took off. */
  couponDiscount: number;
  subtotalMinor: number;
  discountMinor: number;
  offerDiscountMinor: number;
  couponDiscountMinor: number;
  shippingFeeMinor: number;
  totalMinor: number;
  /** The coupon that was applied, when one was asked for and it applies. */
  coupon?: { code: string; type: string; value: number };
  /** Why the requested coupon doesn't apply. Doesn't make the quote invalid. */
  couponError?: { code: CouponError; minSubtotal?: number };
  /**
   * `pending` until a subzone is given, then whether the store delivers there.
   * `shippingFee` is 0 unless this is `available`.
   */
  delivery: 'pending' | 'available' | 'unavailable';
  shippingFee: number;
  total: number;
  currency?: LocalizedField;
  /** True when every line can be ordered exactly as requested. */
  valid: boolean;
}

const COUPON_MESSAGES: Record<CouponError, string> = {
  not_found: 'This coupon code is not valid.',
  not_started: 'This coupon is not active yet.',
  expired: 'This coupon has expired.',
  usage_limit: 'This coupon has been fully used.',
  customer_limit: 'You have already used this coupon.',
  min_subtotal: 'Your order is below the minimum for this coupon.',
};

/**
 * Where a guest order's customer stands, which decides what its confirmation
 * page offers: `claimable` — this order created the record, so its token
 * holder may set a password right there; `guest` — an older guest record, which
 * can only be activated through an emailed link; `registered` — the email
 * already has an account, so the shopper should just sign in.
 */
export type GuestAccountStatus = 'claimable' | 'guest' | 'registered';

/** What placing an order needs beyond the basket, whoever is placing it. */
type PlaceOrderInput = Pick<
  CreateOrderDto,
  'items' | 'couponCode' | 'paymentMethod' | 'notes' | 'locale'
>;

/** A priced line plus what placing it will do to stock, and what a box's slot rules look at. */
interface ResolvedLine extends QuoteLine {
  tracksStock: boolean;
  categoryId?: string;
  subCategoryId?: string;
}

/** The boxes priced and every line's share of their discounts. */
interface PricedBoxes {
  boxes: (QuoteBox & { offer?: Offer })[];
  /** Per line: its share of its box's discount (0 off a box). */
  offerShares: number[];
  /** Per line: what a coupon may take a share of (0 for a box that refuses coupons). */
  couponWeights: number[];
}

/** Lines priced with both discounts split across them. */
interface PricedBasket extends PricedBoxes {
  couponShares: number[];
  offerDiscountMinor: number;
  couponDiscountMinor: number;
}

/** An order as the client gets it back from checkout; online orders carry where to pay. */
export type OrderWithPayment = Order | (Record<string, unknown> & { paymentUrl?: string; paymentFailed?: boolean });

/**
 * Staff-only fields left out of what a customer sees of their order: who did
 * what, and for exchanges the internal note and whether the old unit was
 * restocked or written off.
 */
const CUSTOMER_HIDDEN = '-statusHistory.by -exchanges.by -exchanges.note -exchanges.restocked';

const ORDER_COUNTER = 'order';
/** Order numbers start here so the first order isn't "#1". */
const ORDER_NUMBER_BASE = 1000;

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectModel(Order.name) private orderModel: Model<Order>,
    @InjectModel(Counter.name) private counterModel: Model<Counter>,
    @InjectModel(Product.name) private productModel: Model<Product>,
    @InjectModel(Setting.name) private settingModel: Model<Setting>,
    @Inject(TENANT_CONNECTION) private connection: Connection,
    private readonly journal: JournalService,
    private readonly payments: PaymentsService,
    private readonly inventoryService: InventoryService,
    private readonly customersService: CustomersService,
    private readonly customerAuthService: CustomerAuthService,
    private readonly couponsService: CouponsService,
    private readonly priceListService: PriceListService,
    private readonly notifications: OrderNotificationsService,
    private readonly onlinePayments: OnlinePaymentsService,
    private readonly tenants: TenantConnectionService,
    private readonly offersService: OffersService,
    @Inject(STORE_MODULES) private readonly modules: readonly StoreModule[],
    @Optional() @Inject(STORE_INFO) private readonly storeInfo: StoreInfo = {},
  ) {}

  /** Whether orders take stock off the shelf. Without it every product sells as if untracked. */
  private get takesStock(): boolean {
    return this.modules.includes(StoreModule.INVENTORY);
  }

  /** Whether orders post to the books: their cost when placed, the sale when delivered. */
  private get keepsBooks(): boolean {
    return this.modules.includes(StoreModule.FINANCE);
  }

  // ── Pricing ─────────────────────────────────────────────────────────────────

  /**
   * Prices a basket against the catalogue as it is right now. The cart page
   * calls this to show real prices and flag problems before checkout, and
   * placing an order runs the same check — the client never supplies a price.
   */
  async quote(items: OrderItemInputDto[], couponCode?: string, subZoneId?: string): Promise<Quote> {
    const lines = await this.resolveLines(items);
    const { currency } = await this.getCheckoutSettings();
    const delivery = subZoneId ? await this.priceListService.resolve(subZoneId) : undefined;
    const shippingFeeMinor = delivery ? priceToMinor(delivery.price) : 0;

    const subtotalMinor = lines.reduce((sum, line) => sum + line.lineTotalMinor, 0);
    const boxes = await this.priceBoxes(lines);
    const valid = lines.every((line) => !line.issue) && boxes.boxes.every((box) => !box.issue);

    let couponDiscountMinor = 0;
    let coupon: Quote['coupon'];
    let couponError: Quote['couponError'];
    if (couponCode?.trim()) {
      const check = await this.couponsService.check(couponCode, this.couponBase(boxes));
      if (check.ok) {
        couponDiscountMinor = check.discountMinor;
        coupon = { code: check.coupon.code, type: check.coupon.type, value: check.coupon.value };
      } else {
        couponError = { code: check.error, minSubtotal: check.minSubtotal };
      }
    }
    const offerDiscountMinor = boxes.offerShares.reduce((a, b) => a + b, 0);
    const discountMinor = offerDiscountMinor + couponDiscountMinor;

    const totalMinor = subtotalMinor - discountMinor + shippingFeeMinor;
    return {
      items: lines.map(({ tracksStock, categoryId, subCategoryId, ...line }) => line),
      boxes: boxes.boxes.map(({ offer, ...box }) => box),
      subtotal: toMajor(subtotalMinor),
      discount: toMajor(discountMinor),
      offerDiscount: toMajor(offerDiscountMinor),
      couponDiscount: toMajor(couponDiscountMinor),
      subtotalMinor,
      discountMinor,
      offerDiscountMinor,
      couponDiscountMinor,
      shippingFeeMinor,
      totalMinor,
      coupon,
      couponError,
      delivery: delivery === undefined ? 'pending' : delivery ? 'available' : 'unavailable',
      shippingFee: toMajor(shippingFeeMinor),
      total: toMajor(totalMinor),
      currency,
      valid,
    };
  }

  // ── Placing an order ────────────────────────────────────────────────────────

  async create(customerId: string, dto: CreateOrderDto, host: string, apiOrigin?: string): Promise<OrderWithPayment> {
    const customer = await this.customersService.getProfile(customerId);
    // The customer guard only checks the token, which stays valid after an
    // admin blocks the account — so check here too.
    if (!customer.isActive) {
      throw new ForbiddenException('This account is blocked from placing orders.');
    }

    const address = await this.customersService.getAddress(customerId, dto.addressId);

    const order = await this.place(customer, address, dto, host);
    return this.withPayment(order, host, apiOrigin, dto.locale, `/account/orders/${order._id}`);
  }

  /**
   * Checkout without signing in, Shopify style. The email links the order to
   * a customer — a new guest record built from the checkout details, or the
   * existing one for that email — and the order gets a secret token, so the
   * confirmation page and emails can show it without a session.
   */
  async createGuest(
    dto: CreateGuestOrderDto,
    host: string,
    apiOrigin?: string,
  ): Promise<{ order: OrderWithPayment; token: string; account: GuestAccountStatus }> {
    // Checked before a customer record exists, so a refused area leaves nothing behind.
    const { subZoneId, ...rest } = dto.shippingAddress;
    const address: AddressFields = {
      ...rest,
      ...(await this.customersService.deliveryLocation(subZoneId)),
    };
    const { customer, created } = await this.customersService.findOrCreateForCheckout(
      dto.email,
      address,
    );
    if (!customer.isActive) {
      throw new ForbiddenException('This account is blocked from placing orders.');
    }

    const token = nanoid(32);
    let order: Order;
    try {
      order = await this.place(customer, address, dto, host, {
        guestToken: token,
        canClaimAccount: created,
      });
    } catch (error) {
      // Don't leave a customer behind for an order that never happened —
      // unless a concurrent checkout with the same email got one through.
      if (created && !(await this.orderModel.exists({ customer: customer._id }))) {
        await this.customersService.removeGuest(customer._id as Types.ObjectId);
      }
      throw error;
    }

    return {
      order: await this.withPayment(order, host, apiOrigin, dto.locale, `/orders/${order._id}`, token),
      token,
      account: this.accountStatus(customer, order),
    };
  }

  /**
   * Opens a payment for an online order, for the customer who has it unpaid
   * (a failed card, a closed tab). Their own order only.
   */
  async payMine(customerId: string, orderId: string, host: string, apiOrigin: string): Promise<{ paymentUrl: string }> {
    const order = await this.findMine(customerId, orderId);
    return this.onlinePayments.startCheckout(order, {
      apiOrigin,
      returnUrl: this.returnUrl(host, order.locale, `/account/orders/${order._id}`),
    });
  }

  /**
   * Asks the gateway what became of the order's checkout, for a customer
   * whose confirmation is late. The order is read again afterwards by the page.
   */
  async syncMine(customerId: string, orderId: string): Promise<{ ok: true }> {
    await this.onlinePayments.syncOrder(await this.findMine(customerId, orderId));
    return { ok: true };
  }

  async syncGuest(orderId: string, token: string): Promise<{ ok: true }> {
    await this.onlinePayments.syncOrder(await this.findByGuestToken(orderId, token));
    return { ok: true };
  }

  /** The same, for a guest order, with the token it was issued. */
  async payGuest(orderId: string, token: string, host: string, apiOrigin: string): Promise<{ paymentUrl: string }> {
    const order = await this.findByGuestToken(orderId, token);
    return this.onlinePayments.startCheckout(order, {
      apiOrigin,
      returnUrl: this.returnUrl(host, order.locale, `/orders/${order._id}`, token),
    });
  }

  /**
   * An online order leaves checkout with the address to pay at. If the gateway
   * can't be reached the order still stands (unpaid), and the customer is told
   * to pay from the order page — it is not thrown away over a payment hiccup.
   */
  private async withPayment(
    order: Order,
    host: string,
    apiOrigin: string | undefined,
    locale: string | undefined,
    path: string,
    token?: string,
  ): Promise<OrderWithPayment> {
    if (order.paymentMethod !== PaymentMethod.ONLINE || !apiOrigin) return order;
    try {
      const { paymentUrl } = await this.onlinePayments.startCheckout(order, {
        apiOrigin,
        returnUrl: this.returnUrl(host, locale ?? order.locale, path, token),
      });
      return Object.assign(order.toObject(), { paymentUrl });
    } catch (error) {
      this.logger.warn(`Order #${order.orderNumber}: payment could not be opened: ${(error as Error).message}`);
      return Object.assign(order.toObject(), { paymentFailed: true });
    }
  }

  /** Where the gateway sends the customer back to. The page there must read the order, not trust the URL. */
  private returnUrl(host: string, locale: string | undefined, path: string, token?: string): string {
    const base = this.tenants.getFrontendUrl(host) ?? '';
    const lang = locale || this.tenants.getLanguages(host).defaultLanguage;
    const query = new URLSearchParams({ payment: 'return', ...(token ? { token } : {}) });
    return `${base}/${lang}${path}?${query}`;
  }

  /**
   * Order status for someone who knows the order number and the email or phone
   * it was placed with. Deliberately a narrower view than the token page: no
   * street, no phone and no guest token — the token can also claim the
   * account, and an order number plus an email is not proof of owning it.
   * Every mismatch reads the same, so the form can't confirm which part was right.
   */
  async track(orderNumber: number, contact: string) {
    const notFound = new NotFoundException('No order matches those details');
    const order = await this.orderModel
      .findOne({ orderNumber })
      .populate<{ customer: Customer }>('customer', 'email')
      .lean()
      .exec();
    if (!order) throw notFound;

    const given = contact.trim().toLowerCase();
    const matches = given.includes('@')
      ? given === order.customer?.email?.toLowerCase()
      : this.samePhone(given, order.shippingAddress.phone);
    if (!matches) throw notFound;

    const a = order.shippingAddress;
    return {
      _id: order._id,
      orderNumber: order.orderNumber,
      status: order.status,
      createdAt: (order as unknown as { createdAt: Date }).createdAt,
      statusHistory: order.statusHistory.map(({ status, note, at }) => ({ status, note, at })),
      items: order.items.map(({ name, variantLabel, image, slug, quantity, unitPrice, lineTotal }) => ({
        name,
        variantLabel,
        image,
        slug,
        quantity,
        unitPrice,
        lineTotal,
      })),
      subtotal: order.subtotal,
      discount: order.discount,
      shippingFee: order.shippingFee,
      total: order.total,
      currency: order.currency,
      paymentMethod: order.paymentMethod,
      // Where it's going in broad strokes only.
      delivery: { zoneName: a.zoneName, subZoneName: a.subZoneName, city: a.city },
      recipient: a.fullName.trim().split(/\s+/)[0],
    };
  }

  /** "+20 100 123 4567" and "01001234567" are the same phone: compare the last nine digits. */
  private samePhone(given: string, stored?: string): boolean {
    const a = given.replace(/\D/g, '');
    const b = (stored ?? '').replace(/\D/g, '');
    return a.length >= 8 && b.length >= 8 && a.slice(-9) === b.slice(-9);
  }

  /** A guest order, for whoever holds its token. */
  async findGuestOrder(
    orderId: string,
    token: string,
  ): Promise<Record<string, unknown> & { account: GuestAccountStatus }> {
    const order = await this.findByGuestToken(orderId, token);
    const customer = await this.customersService.getProfile(order.customer.toString());
    return { ...order.toObject(), account: this.accountStatus(customer, order) };
  }

  /**
   * Turns a guest order's customer into a real account. When this order
   * created the record, its token holder sets a password and is signed in on
   * the spot. Otherwise the record predates them, so all they get is an
   * activation email to the address on file.
   */
  async claimGuestAccount(
    orderId: string,
    token: string,
    password: string | undefined,
    host: string,
  ) {
    const order = await this.findByGuestToken(orderId, token);
    const customer = await this.customersService.getProfile(order.customer.toString());

    if (!customer.isGuest) {
      throw new BadRequestException({
        message: 'An account already exists for this email. Please sign in.',
        code: 'registered',
      });
    }
    if (!customer.isActive) {
      throw new ForbiddenException('This account has been disabled');
    }

    if (order.canClaimAccount) {
      if (!password) throw new BadRequestException('password must be at least 6 characters');
      const activated = await this.customersService.activateGuest(
        customer._id as Types.ObjectId,
        await bcrypt.hash(password, 10),
      );
      if (!activated) {
        throw new BadRequestException({
          message: 'An account already exists for this email. Please sign in.',
          code: 'registered',
        });
      }
      await this.orderModel.updateOne({ _id: order._id }, { $set: { canClaimAccount: false } }).exec();
      return { session: await this.customerAuthService.createSession(activated, host) };
    }

    await this.customerAuthService.sendActivationEmail(customer, host, order.locale);
    return { activationSent: true };
  }

  private accountStatus(customer: Customer, order: Order): GuestAccountStatus {
    if (!customer.isGuest) return 'registered';
    return order.canClaimAccount ? 'claimable' : 'guest';
  }

  private async findByGuestToken(orderId: string, token: string): Promise<Order> {
    if (!Types.ObjectId.isValid(orderId) || !token) throw new NotFoundException('Order not found');
    const order = await this.orderModel
      .findOne({ _id: orderId, guestToken: token })
      .select(CUSTOMER_HIDDEN)
      .exec();
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  /**
   * Prices the basket again, writes the order, claims the coupon and takes the
   * stock — undoing everything if any step loses a race. Shared by signed-in
   * and guest checkout; only who it's for and where it ships differ.
   */
  private async place(
    customer: Customer,
    address: AddressFields,
    dto: PlaceOrderInput,
    host: string,
    guest?: { guestToken: string; canClaimAccount: boolean },
  ): Promise<Order> {
    const customerId = (customer._id as Types.ObjectId).toString();

    // Refused before anything is reserved: a store without a working gateway can't take online payment.
    if (dto.paymentMethod === PaymentMethod.ONLINE) await this.onlinePayments.assertAvailable();

    const lines = await this.resolveLines(dto.items);
    const preorderEnabled = await this.takesPreorders();
    const problems = lines.filter((line) => line.issue);
    if (problems.length) {
      throw new BadRequestException({
        message: 'Some items in your cart can no longer be ordered as they are.',
        issues: problems.map(({ tracksStock, categoryId, subCategoryId, ...line }) => line),
      });
    }
    const priced = await this.priceBoxes(lines);
    const badBoxes = priced.boxes.filter((box) => box.issue);
    if (badBoxes.length) {
      throw new BadRequestException({
        message: 'A box in your cart can no longer be ordered as it is. Please review it and try again.',
        code: 'offer_invalid',
        boxes: badBoxes.map(({ offer, ...box }) => box),
      });
    }

    const settings = await this.getCheckoutSettings();
    const { currency } = settings;
    // Priced again from the subzone — the store may have stopped delivering
    // there, or changed the price, since the address was saved.
    const delivery = await this.priceListService.resolve(address.subZone);
    if (!delivery) this.rejectDelivery();
    const shippingFeeMinor = priceToMinor(delivery.price);
    const subtotalMinor = lines.reduce((sum, line) => sum + line.lineTotalMinor, 0);
    const customerOid = new Types.ObjectId(customerId);

    // One transaction: the order number, the order, the coupon use and every
    // stock movement commit together or not at all. A checkout that loses a
    // race for the last unit or the last coupon use leaves nothing behind —
    // not even a burnt order number.
    const order = await withTransaction(this.connection, async (session) => {
      // Checked again here with the customer, so per-customer limits apply.
      let applied: Extract<Awaited<ReturnType<CouponsService['check']>>, { ok: true }> | undefined;
      if (dto.couponCode?.trim()) {
        const check = await this.couponsService.check(dto.couponCode, this.couponBase(priced), customerId, session);
        if (!check.ok) this.rejectCoupon(check.error, check.minSubtotal);
        applied = check;
      }

      const basket = this.splitCoupon(priced, applied?.discountMinor ?? 0);
      const amounts = priceOrderShares(
        lines.map((line, i) => ({
          unitPriceMinor: line.unitPriceMinor!,
          quantity: line.quantity,
          discountMinor: basket.offerShares[i] + basket.couponShares[i],
        })),
        shippingFeeMinor,
      );

      // Each offer's limit counts boxes; the conditional write decides a race for the last one.
      const boxesPerOffer = new Map<string, number>();
      for (const box of priced.boxes) boxesPerOffer.set(box.offerId, (boxesPerOffer.get(box.offerId) ?? 0) + 1);
      for (const [offerId, count] of boxesPerOffer) {
        if (!(await this.offersService.claim(new Types.ObjectId(offerId), count, session))) {
          throw new ConflictException({
            message: 'An offer in your cart has just sold out.',
            code: 'offer_sold_out',
          });
        }
      }
      const boxByInstance = new Map(priced.boxes.map((box) => [box.instance, box]));
      const orderNumber = await this.nextOrderNumber(session);

      const [created] = await this.orderModel.create(
        [
          {
            orderNumber,
            customer: customerOid,
            items: lines.map<OrderItem>((line, i) => ({
              product: new Types.ObjectId(line.productId),
              variantId: line.variantId ? new Types.ObjectId(line.variantId) : undefined,
              name: line.name!,
              variantLabel: line.variantLabel,
              sku: line.sku,
              image: line.image,
              slug: line.slug,
              unitPrice: toMajor(amounts.lines[i].unitPriceMinor),
              quantity: line.quantity,
              lineTotal: toMajor(amounts.lines[i].lineTotalMinor),
              unitPriceMinor: amounts.lines[i].unitPriceMinor,
              lineTotalMinor: amounts.lines[i].lineTotalMinor,
              discountMinor: amounts.lines[i].discountMinor,
              ...(line.offerInstance && boxByInstance.has(line.offerInstance)
                ? {
                    offer: {
                      id: new Types.ObjectId(line.offerId!),
                      instance: line.offerInstance,
                      slot: line.offerSlot ?? 0,
                      name: boxByInstance.get(line.offerInstance)!.name!,
                    },
                    offerDiscountMinor: basket.offerShares[i],
                  }
                : {}),
              refundedQty: 0,
              refundedMinor: 0,
              costEstimated: false,
              costReturnedMinor: 0,
              stockDeducted: line.tracksStock,
              preorderQuantity: 0,
            })),
            shippingAddress: {
              fullName: address.fullName,
              phone: address.phone,
              zone: delivery.zone,
              subZone: delivery.subZone,
              zoneName: delivery.zoneName,
              subZoneName: delivery.subZoneName,
              area: address.area,
              street: address.street,
              building: address.building,
              notes: address.notes,
            },
            subtotal: toMajor(amounts.subtotalMinor),
            discount: toMajor(amounts.discountMinor),
            coupon: applied
              ? {
                  id: applied.coupon._id,
                  code: applied.coupon.code,
                  type: applied.coupon.type,
                  value: applied.coupon.value,
                }
              : undefined,
            offers: priced.boxes.map((box) => ({
              id: new Types.ObjectId(box.offerId),
              instance: box.instance,
              name: box.name!,
              slug: box.slug,
              pricingType: box.pricingType!,
              value: box.value!,
              baseMinor: box.baseMinor,
              priceMinor: box.priceMinor,
              discountMinor: box.discountMinor,
            })),
            offerDiscount: toMajor(basket.offerDiscountMinor),
            offerDiscountMinor: basket.offerDiscountMinor,
            shippingFee: toMajor(amounts.shippingFeeMinor),
            total: toMajor(amounts.totalMinor),
            subtotalMinor: amounts.subtotalMinor,
            discountMinor: amounts.discountMinor,
            shippingFeeMinor: amounts.shippingFeeMinor,
            taxMinor: amounts.taxMinor,
            totalMinor: amounts.totalMinor,
            currency,
            currencyCode: settings.currencyCode,
            paymentMethod: dto.paymentMethod ?? PaymentMethod.CASH_ON_DELIVERY,
            paymentStatus: OrderPaymentStatus.UNPAID,
            status: OrderStatus.PENDING,
            statusHistory: [{ status: OrderStatus.PENDING, at: new Date() }],
            notes: dto.notes,
            locale: dto.locale,
            guestToken: guest?.guestToken,
            canClaimAccount: guest?.canClaimAccount ?? false,
          },
        ],
        { session },
      );

      // The check above can lose a race for the last redemption; this write is where it's decided.
      if (applied) {
        const lost = await this.couponsService.redeem(applied.coupon, customerOid, created._id as Types.ObjectId, session);
        if (lost) this.rejectCoupon(lost);
      }

      // The availability check in `resolveLines` can be beaten by a concurrent
      // checkout; the conditional stock writes here are the real guard.
      // One write per tracked line, in line order (markPreorders and reserveCost
      // pair them up by position). A box's items are never sold ahead of stock.
      const movements: Awaited<ReturnType<InventoryService['adjustMany']>> = [];
      try {
        for (const line of lines.filter((l) => l.tracksStock)) {
          const sale: AdjustStockDto = {
            productId: line.productId,
            variantId: line.variantId,
            type: MovementType.SALE,
            quantity: line.quantity,
            reference: this.reference(orderNumber),
          };
          movements.push(
            ...(await this.inventoryService.adjustMany([sale], undefined, session, {
              preorder: preorderEnabled && !line.offerInstance,
            })),
          );
        }
      } catch (error) {
        // The inventory message quotes the stock it read before losing the race
        // ("2 available, 2 requested"), which reads as nonsense to a shopper.
        if (error instanceof BadRequestException) {
          throw new ConflictException(
            'Someone just bought the last of an item in your cart. Please review your cart and try again.',
          );
        }
        throw error;
      }

      // The stock writes, not the quote, say how many units went out ahead of stock.
      await this.markPreorders(created, lines, movements, session);
      if (this.keepsBooks) await this.reserveCost(created, lines, movements, session);
      return created;
    });

    // A guest's confirmation carries the invite to finish their account. Mail
    // is best effort, so a failure making the link mustn't fail the order.
    const activationLink = customer.isGuest
      ? await this.customerAuthService
          .createActivationLink(customer._id as Types.ObjectId, host, dto.locale)
          .catch(() => undefined)
      : undefined;

    // Best effort: a stale saved cart only risks one needless reminder.
    this.customersService
      .clearSavedCart(customer._id as Types.ObjectId)
      .catch((error: Error) => this.logger.warn(`Saved cart not cleared: ${error.message}`));

    this.notifications.orderPlaced(order, {
      host,
      customerEmail: customer.email,
      storeName: settings.storeName,
      currency,
      activationLink,
    });

    return order;
  }

  private rejectCoupon(code: CouponError, minSubtotal?: number): never {
    throw new BadRequestException({
      message: COUPON_MESSAGES[code],
      couponError: { code, minSubtotal },
    });
  }

  private rejectDelivery(): never {
    throw new BadRequestException({
      message: "We don't deliver to this address. Please choose another area.",
      code: 'delivery_unavailable',
    });
  }

  // ── Status changes ──────────────────────────────────────────────────────────

  /** Admin moves an order along. Only transitions in ORDER_TRANSITIONS are allowed. */
  async updateStatus(
    orderId: string,
    status: OrderStatus,
    note: string | undefined,
    userId: string | undefined,
    host: string,
  ): Promise<Order> {
    const order = await this.findOne(orderId);
    const updated = await this.transition(order, status, { note, by: userId });

    const customer = order.customer as unknown as { email?: string } | undefined;
    await this.notifyStatus(updated, host, customer?.email, { note });
    return updated;
  }

  /**
   * A customer may call off their own order only while the store hasn't
   * accepted it yet. After that it's a conversation with the store.
   */
  async cancelByCustomer(
    customerId: string,
    orderId: string,
    reason: string | undefined,
    host: string,
  ): Promise<Order> {
    const order = await this.findMine(customerId, orderId);
    if (order.status === OrderStatus.CANCELLED) {
      throw new BadRequestException('This order is already cancelled.');
    }
    if (order.status !== OrderStatus.PENDING) {
      throw new BadRequestException(
        'This order is already being prepared and can no longer be cancelled here. Please contact the store.',
      );
    }
    const updated = await this.transition(order, OrderStatus.CANCELLED, { note: reason });

    const customer = await this.customersService.getProfile(customerId);
    await this.notifyStatus(updated, host, customer.email, { note: reason, byCustomer: true });
    return updated;
  }

  /**
   * Calls off an online order nobody paid for, putting its stock and coupon use
   * back. Re-checked against the database first: the customer may have paid, the
   * store may have taken the order, or a new checkout may have just been opened,
   * in which case it is left alone. Returns whether it was cancelled.
   */
  async expireUnpaidOnline(orderId: string, host: string, idleSince: Date): Promise<boolean> {
    const order = await this.orderModel.findById(orderId).populate('customer', 'email').exec();
    if (
      !order ||
      order.paymentMethod !== PaymentMethod.ONLINE ||
      order.status !== OrderStatus.PENDING ||
      (order.money?.collectedMinor ?? 0) > 0 ||
      (await this.onlinePayments.hasAttemptSince(order._id as Types.ObjectId, idleSince))
    ) {
      return false;
    }
    try {
      const updated = await this.transition(order, OrderStatus.CANCELLED, { note: 'Online payment was not completed in time' });
      const customer = order.customer as unknown as { email?: string } | undefined;
      await this.notifyStatus(updated, host, customer?.email, { note: 'Online payment was not completed in time' });
      return true;
    } catch (error) {
      // Someone moved it first (a paid notice, an admin): nothing left to expire.
      if (error instanceof ConflictException || error instanceof BadRequestException) return false;
      throw error;
    }
  }

  private async notifyStatus(
    order: Order,
    host: string,
    customerEmail: string | undefined,
    change: { note?: string; byCustomer?: boolean },
  ): Promise<void> {
    const settings = await this.getCheckoutSettings();
    this.notifications.statusChanged(
      order,
      {
        host,
        customerEmail,
        storeName: settings.storeName,
        currency: order.currency,
      },
      change,
    );
  }

  /**
   * Moves an order along, as one transaction with everything the move
   * implies: delivering books the sale; cancelling puts stock back and gives
   * the coupon use back. Conditional on the status that was read, so two
   * admins acting at once can't both succeed.
   */
  private async transition(
    order: Order,
    to: OrderStatus,
    change: { note?: string; by?: string },
  ): Promise<Order> {
    const from = order.status;
    if (from === to) {
      throw new BadRequestException(`The order is already ${to}.`);
    }
    if (!ORDER_TRANSITIONS[from].includes(to)) {
      throw new BadRequestException(`An order cannot go from ${from} to ${to}.`);
    }

    const moved = await withTransaction(this.connection, async (session) => {
      if (to === OrderStatus.SHIPPED && order.preorder) await this.assertPreordersArrived(order, session);
      const at = new Date();
      const updated = await this.orderModel
        .findOneAndUpdate(
          { _id: order._id, status: from },
          {
            $set: {
              status: to,
              ...(to === OrderStatus.DELIVERED ? { deliveredAt: at } : {}),
              ...(to === OrderStatus.CANCELLED ? { cancelledAt: at } : {}),
            },
            $push: {
              statusHistory: {
                status: to,
                note: change.note,
                by: change.by ? new Types.ObjectId(change.by) : undefined,
                at,
              },
            },
          },
          { returnDocument: 'after', session },
        )
        .exec();

      if (!updated) {
        throw new ConflictException(
          'This order was just changed by someone else. Reload it and try again.',
        );
      }

      // A store without the books leaves the sale unbooked; nothing waits on it.
      if (to === OrderStatus.DELIVERED && this.keepsBooks) {
        await this.bookDelivery(updated, change.by, session);
      }
      if (to === OrderStatus.CANCELLED) {
        await this.restock(updated, change.by, session);
        // A cancelled order no longer counts against the coupon's limits.
        if (updated.coupon) await this.couponsService.release(updated.coupon, updated.customer, session);
        // Its boxes no longer count against their offers' limits.
        const boxes = new Map<string, number>();
        for (const box of updated.offers ?? []) boxes.set(String(box.id), (boxes.get(String(box.id)) ?? 0) + 1);
        for (const [offerId, count] of boxes) await this.offersService.release(new Types.ObjectId(offerId), count, session);
        // What the customer paid online is to go back to them (below, once this has committed).
        await this.payments.markGatewayRefundsPending(updated._id as Types.ObjectId, session);
      }

      return (await this.orderModel.findById(updated._id).session(session).exec())!;
    });

    // The gateway is asked only after the cancellation is safely recorded. If it
    // can't be reached the cancellation stands and the payment is left marked
    // "failed", for staff to retry from the order page.
    if (to === OrderStatus.CANCELLED && moved.paymentMethod === PaymentMethod.ONLINE) {
      await this.onlinePayments.refundCancelled(moved._id as Types.ObjectId);
    }
    return (await this.orderModel.findById(moved._id).exec())!;
  }

  /**
   * Delivery is when the sale is recognised: the customer now owes the total,
   * split into product sales, the discount given and delivery income. Posted
   * in the delivery's own transaction. Orders written before the books carry
   * pounds only; their minor-unit amounts are filled in here, from the same
   * figures, so every booked order can be reconciled.
   */
  private async bookDelivery(order: Order, userId: string | undefined, session: ClientSession): Promise<void> {
    await this.journal.goLiveAt(session);

    let amounts: ReturnType<typeof orderAmounts>;
    try {
      amounts = orderAmounts(order);
    } catch (error) {
      if (error instanceof MoneyError) {
        throw new InternalServerErrorException(
          `Order #${order.orderNumber} can't be booked: ${error.message}. Nothing was changed.`,
        );
      }
      throw error;
    }

    const ref = { order: order._id as Types.ObjectId };
    // What the delivered goods cost leaves "awaiting delivery" for cost of goods sold.
    const costMinor = order.items.reduce((sum, item) => sum + (item.costMinor ?? 0), 0);
    await this.journal.post(
      {
        date: order.deliveredAt!,
        source: { type: 'order', id: order._id as Types.ObjectId, number: order.orderNumber, event: 'delivered' },
        lines: [
          { account: ACCOUNT.RECEIVABLES, debitMinor: amounts.totalMinor, ...ref, customer: order.customer },
          { account: ACCOUNT.SALES_DISCOUNTS, debitMinor: amounts.discountMinor, ...ref },
          { account: ACCOUNT.PRODUCT_SALES, creditMinor: amounts.subtotalMinor, ...ref },
          { account: ACCOUNT.DELIVERY_INCOME, creditMinor: amounts.shippingFeeMinor, ...ref },
          { account: ACCOUNT.TAX_PAYABLE, creditMinor: amounts.taxMinor, ...ref },
          { account: ACCOUNT.COGS, debitMinor: costMinor, ...ref },
          { account: ACCOUNT.GOODS_AWAITING_DELIVERY, creditMinor: costMinor, ...ref },
        ],
        memo: memo('order_delivered', { order: order.orderNumber }),
        createdBy: userId,
      },
      session,
    );

    const lineFields = Object.fromEntries(
      amounts.lines.flatMap((line, i) => [
        [`items.${i}.unitPriceMinor`, line.unitPriceMinor],
        [`items.${i}.lineTotalMinor`, line.lineTotalMinor],
        [`items.${i}.discountMinor`, line.discountMinor],
      ]),
    );
    // What the customer paid online before delivery now settles the receivable just posted.
    await this.payments.applyDeposits(order, order.deliveredAt!, userId, session);

    await this.orderModel
      .updateOne(
        { _id: order._id },
        {
          $set: {
            bookedAt: order.deliveredAt,
            paymentStatus: paymentStatusFor(amounts.totalMinor, order.money ?? {}),
            subtotalMinor: amounts.subtotalMinor,
            discountMinor: amounts.discountMinor,
            shippingFeeMinor: amounts.shippingFeeMinor,
            taxMinor: amounts.taxMinor,
            totalMinor: amounts.totalMinor,
            currencyCode: order.currencyCode ?? DEFAULT_CURRENCY,
            ...lineFields,
          },
        },
        { session },
      )
      .exec();
  }

  /**
   * Puts a cancelled order's stock back, in the cancellation's transaction,
   * at the cost each line was taken out at — and takes that cost back out of
   * "awaiting delivery". Best effort per line: a product that stopped tracking
   * stock since the sale has nowhere to return to, and that must not block
   * the cancellation. Those refusals come from our own checks, before any
   * write, so they don't spoil the transaction.
   */
  private async restock(order: Order, userId: string | undefined, session: ClientSession): Promise<void> {
    const lines: Parameters<JournalService['post']>[0]['lines'] = [];
    const ref = { order: order._id as Types.ObjectId };
    for (const item of order.items.filter((i) => i.stockDeducted)) {
      try {
        const movement = await this.inventoryService.adjust(
          {
            productId: item.product.toString(),
            variantId: item.variantId?.toString(),
            type: MovementType.ORDER_CANCELLED,
            quantity: item.quantity,
            reference: this.reference(order.orderNumber),
          },
          userId,
          session,
          item.costMinor,
        );
        const value = movement.valueMinor ?? 0;
        if (item.costMinor !== undefined) {
          lines.push(
            { account: ACCOUNT.INVENTORY, debitMinor: value, ...ref },
            { account: ACCOUNT.GOODS_AWAITING_DELIVERY, creditMinor: item.costMinor, ...ref },
            ...varianceLines(movement.varianceMinor ?? 0).map((l) => ({ ...l, ...ref })),
          );
        } else if (value > 0) {
          // Sold before its stock had a cost, back now that it has one: the
          // units gain today's cost, with nothing awaiting delivery to undo.
          lines.push(
            { account: ACCOUNT.INVENTORY, debitMinor: value, ...ref },
            { account: ACCOUNT.INVENTORY_LOSSES, creditMinor: value, ...ref },
          );
        }
      } catch (error) {
        if (!(error instanceof BadRequestException || error instanceof NotFoundException)) throw error;
        this.logger.warn(
          `Could not return stock for ${this.reference(order.orderNumber)}, product ${item.product}: ${(error as Error).message}`,
        );
      }
    }
    if (lines.length) {
      await this.journal.post(
        {
          date: order.cancelledAt ?? new Date(),
          source: { type: 'order', id: order._id as Types.ObjectId, number: order.orderNumber, event: 'cancelled' },
          lines,
          memo: memo('order_cancelled', { order: order.orderNumber }),
          createdBy: userId,
        },
        session,
      );
    }
  }

  /**
   * Records what each line's units cost as they left the shelf, and moves
   * that cost from inventory to "awaiting delivery" — the goods are spoken
   * for but not yet sold. Lines whose stock has no cost stay uncosted.
   */
  private async reserveCost(
    order: Order,
    lines: ResolvedLine[],
    movements: StockMovement[],
    session: ClientSession,
  ): Promise<void> {
    const tracked = lines.map((line, i) => ({ line, i })).filter(({ line }) => line.tracksStock);
    const set: Record<string, unknown> = {};
    let total = 0;
    tracked.forEach(({ i }, k) => {
      const movement = movements[k];
      if (movement?.valueMinor === undefined || movement.valueMinor === null) return;
      set[`items.${i}.costMinor`] = -movement.valueMinor;
      set[`items.${i}.costEstimated`] = movement.costEstimated;
      total += -movement.valueMinor;
    });
    if (!Object.keys(set).length) return;

    await this.orderModel.updateOne({ _id: order._id }, { $set: set }, { session }).exec();
    await this.journal.post(
      {
        date: new Date(),
        source: { type: 'order', id: order._id as Types.ObjectId, number: order.orderNumber, event: 'reserved' },
        lines: [
          { account: ACCOUNT.GOODS_AWAITING_DELIVERY, debitMinor: total, order: order._id as Types.ObjectId },
          { account: ACCOUNT.INVENTORY, creditMinor: total, order: order._id as Types.ObjectId },
        ],
        memo: memo('order_placed', { order: order.orderNumber }),
      },
      session,
    );
  }

  // ── Reading ─────────────────────────────────────────────────────────────────

  async findAll(query: QueryOrdersDto): Promise<{
    data: Order[];
    total: number;
    page: number;
    limit: number;
  }> {
    return this.paginate(await this.buildFilter(query), query, true);
  }

  async findOne(id: string): Promise<Order> {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Order not found');

    const order = await this.orderModel
      .findById(id)
      .populate('customer', 'name email phone')
      .populate('statusHistory.by', 'name email')
      .exec();
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  /** The customer's own orders. Never matches another customer's. */
  async findAllMine(
    customerId: string,
    query: QueryOrdersDto,
  ): Promise<{ data: Order[]; total: number; page: number; limit: number }> {
    const filter: QueryFilter<Order> = { customer: new Types.ObjectId(customerId) };
    if (query.status) filter.status = query.status;
    return this.paginate(filter, query, false);
  }

  /** One of the customer's own orders — someone else's id is a 404, not a 403. */
  async findMine(customerId: string, orderId: string): Promise<Order> {
    if (!Types.ObjectId.isValid(orderId)) throw new NotFoundException('Order not found');

    const order = await this.orderModel
      .findOne({ _id: orderId, customer: new Types.ObjectId(customerId) })
      .select(CUSTOMER_HIDDEN)
      .exec();
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  /**
   * Every order matching the list filters as CSV, one row per order — for
   * accounting and delivery spreadsheets. Streamed row by row from a cursor,
   * so a long range comes out whole instead of being cut off at a cap.
   * Amounts are exact decimals ("315.00"); dates are ISO instants.
   */
  async exportCsv(query: ExportOrdersDto, write: (chunk: string) => Promise<void>): Promise<void> {
    const lang = query.lang ?? 'en';
    const name = (field?: LocalizedField) => field?.[lang] || field?.en || field?.ar || field?.es || '';
    const cursor = this.orderModel
      .find(await this.buildFilter(query))
      .sort({ createdAt: -1 })
      .populate<{ customer: Customer }>('customer', 'name email')
      .lean()
      .cursor();

    const header = [
      'order_number', 'date', 'status', 'customer_name', 'customer_email', 'phone',
      'zone', 'sub_zone', 'address', 'items', 'item_count', 'subtotal', 'discount',
      'coupon', 'shipping_fee', 'total', 'refunded', 'payment_method', 'notes',
      'delivered_at', 'payment_status', 'collected', 'outstanding',
    ];
    await write(CSV_BOM + header.map(csvCell).join(',') + '\r\n');

    for await (const o of cursor) {
      const a = o.shippingAddress;
      // Amounts from minor units where the order has them; older orders are
      // converted from their pounds, which are whole piastres.
      let money: { subtotal: string; discount: string; fee: string; total: string; collected: string; outstanding: string };
      try {
        const m = orderAmounts(o);
        money = {
          subtotal: formatMinor(m.subtotalMinor),
          discount: formatMinor(m.discountMinor),
          fee: formatMinor(m.shippingFeeMinor),
          total: formatMinor(m.totalMinor),
          collected: o.bookedAt ? formatMinor(o.money?.collectedMinor ?? 0) : '',
          outstanding: o.bookedAt ? formatMinor(outstandingOf(m.totalMinor, o.money)) : '',
        };
      } catch {
        money = {
          subtotal: String(o.subtotal),
          discount: String(o.discount ?? 0),
          fee: String(o.shippingFee),
          total: String(o.total),
          collected: '',
          outstanding: '',
        };
      }
      const row = [
        o.orderNumber,
        (o as unknown as { createdAt: Date }).createdAt,
        o.status,
        a.fullName,
        o.customer?.email ?? '',
        a.phone,
        name(a.zoneName) || a.city || '',
        name(a.subZoneName) || a.area || '',
        [a.street, a.building, a.notes].filter(Boolean).join(', '),
        o.items
          .map((i) => `${i.quantity} × ${name(i.name)}${i.variantLabel ? ` (${i.variantLabel})` : ''}`)
          .join('; '),
        o.items.reduce((sum, i) => sum + i.quantity, 0),
        money.subtotal,
        money.discount,
        o.coupon?.code ?? '',
        money.fee,
        money.total,
        o.refundedTotal ?? 0,
        o.paymentMethod,
        o.notes ?? '',
        o.deliveredAt ?? '',
        o.paymentStatus ?? '',
        money.collected,
        money.outstanding,
      ];
      await write(row.map(csvCell).join(',') + '\r\n');
    }
  }

  // ── Helpers ─────────────────────────────────────────────────────────────────

  /**
   * Prices each requested line from the catalogue and notes anything that
   * stops it being bought. Repeated product/variant pairs are merged first, so
   * the stock check sees the true total asked for.
   */
  /**
   * Prices every box in the basket against its offer as it is now, and splits
   * each box's discount across the box's own lines by value. A box that
   * breaks its offer's rules is priced at its items' own prices and flagged.
   */
  private async priceBoxes(lines: ResolvedLine[]): Promise<PricedBoxes> {
    const offerShares = lines.map(() => 0);
    const couponWeights = lines.map((line) => line.lineTotalMinor);
    const groups = new Map<string, number[]>();
    lines.forEach((line, i) => {
      if (!line.offerInstance) return;
      groups.set(line.offerInstance, [...(groups.get(line.offerInstance) ?? []), i]);
    });
    if (!groups.size) return { boxes: [], offerShares, couponWeights };

    const offers = await this.offersService.findMany([...new Set(lines.map((l) => l.offerId).filter((x): x is string => !!x))]);
    const boxes: PricedBoxes['boxes'] = [];
    for (const [instance, indexes] of groups) {
      const group = indexes.map((i) => lines[i]);
      const offerId = group[0].offerId!;
      const offer = offers.get(offerId);
      const box = offer
        ? priceBox(
            rulesOf(offer),
            group.map((l) => ({
              productId: l.productId,
              variantId: l.variantId,
              categoryId: l.categoryId,
              subCategoryId: l.subCategoryId,
              slot: l.offerSlot ?? 0,
              quantity: l.quantity,
              unitPriceMinor: l.unitPriceMinor ?? 0,
            })),
          )
        : undefined;
      const baseMinor = group.reduce((sum, l) => sum + l.lineTotalMinor, 0);
      // One box, one offer: items claiming another offer's box don't belong.
      const issue: OfferIssue | undefined = !box
        ? 'offer_unavailable'
        : group.some((l) => l.offerId !== offerId)
          ? 'offer_item_not_allowed'
          : box.issue;
      // A flagged box can't be checked out, so it isn't discounted either.
      const discountMinor = issue || !box ? 0 : box.discountMinor;
      if (discountMinor > 0) {
        allocate(discountMinor, group.map((l) => l.lineTotalMinor)).forEach((share, k) => {
          offerShares[indexes[k]] = share;
        });
      }
      for (const i of indexes) {
        couponWeights[i] = offer?.allowCoupons ? lines[i].lineTotalMinor - offerShares[i] : 0;
      }
      const priceMinor = baseMinor - discountMinor;
      boxes.push({
        instance,
        offerId,
        offer,
        name: offer?.name,
        slug: offer?.slug,
        pricingType: offer?.pricingType,
        value: offer?.value,
        base: toMajor(baseMinor),
        surcharge: toMajor(box?.surchargeMinor ?? 0),
        price: toMajor(priceMinor),
        discount: toMajor(discountMinor),
        baseMinor,
        surchargeMinor: box?.surchargeMinor ?? 0,
        priceMinor,
        discountMinor,
        allowCoupons: !!offer?.allowCoupons,
        issue,
      });
    }
    return { boxes, offerShares, couponWeights };
  }

  /** What a coupon is worked out on: loose items, plus boxes that allow coupons at their box price. */
  private couponBase(priced: PricedBoxes): number {
    return priced.couponWeights.reduce((a, b) => a + b, 0);
  }

  /** The coupon's discount split across the lines it applies to, by what they cost after any box discount. */
  private splitCoupon(priced: PricedBoxes, couponDiscountMinor: number): PricedBasket {
    const base = this.couponBase(priced);
    const couponShares =
      couponDiscountMinor > 0 && base > 0
        ? allocate(Math.min(couponDiscountMinor, base), priced.couponWeights)
        : priced.couponWeights.map(() => 0);
    return {
      ...priced,
      couponShares,
      offerDiscountMinor: priced.offerShares.reduce((a, b) => a + b, 0),
      couponDiscountMinor: couponShares.reduce((a, b) => a + b, 0),
    };
  }

  private async resolveLines(items: OrderItemInputDto[]): Promise<ResolvedLine[]> {
    const merged = new Map<string, OrderItemInputDto>();
    for (const raw of items) {
      // A box item needs both its offer and its box; half of that is a loose item.
      const item =
        raw.offerId && raw.offerInstance
          ? raw
          : { productId: raw.productId, variantId: raw.variantId, quantity: raw.quantity };
      // Items of a box stay apart from loose ones and from other boxes.
      const key = `${item.productId}:${item.variantId ?? ''}:${item.offerInstance ?? ''}:${item.offerSlot ?? ''}`;
      const existing = merged.get(key);
      if (existing) existing.quantity += item.quantity;
      else merged.set(key, { ...item });
    }

    const ids = [...new Set([...merged.values()].map((i) => i.productId))];
    const [products, preorderEnabled] = await Promise.all([
      this.productModel.find({ _id: { $in: ids } }).exec(),
      this.takesPreorders(),
    ]);
    const byId = new Map(products.map((p) => [p._id!.toString(), p]));

    return [...merged.values()].map((item) => {
      const base: ResolvedLine = {
        productId: item.productId,
        variantId: item.variantId,
        quantity: item.quantity,
        lineTotal: 0,
        lineTotalMinor: 0,
        available: null,
        preorderAvailable: 0,
        preorderQuantity: 0,
        tracksStock: false,
        ...(item.offerInstance
          ? { offerId: item.offerId, offerInstance: item.offerInstance, offerSlot: item.offerSlot ?? 0 }
          : {}),
      };

      const product = byId.get(item.productId);
      if (!product || !product.isActive) return { ...base, issue: 'unavailable' };

      const hasVariants = (product.variants?.length ?? 0) > 0;
      const variant = item.variantId
        ? product.variants?.find((v) => v._id.toString() === item.variantId)
        : undefined;

      // A variant product must name an existing variant; a plain one must not.
      if (hasVariants ? !variant : !!item.variantId) {
        return { ...base, name: product.name, slug: product.slug, issue: 'unavailable' };
      }

      const price = variant?.price ?? product.price;
      // A price stored before validation with more than two decimals can't be
      // charged exactly, so it reads as unpriced rather than being rounded.
      let unitPriceMinor: number | undefined;
      try {
        unitPriceMinor = price != null ? priceToMinor(price) : undefined;
      } catch (error) {
        if (!(error instanceof MoneyError)) throw error;
      }
      const unitPrice = unitPriceMinor !== undefined ? toMajor(unitPriceMinor) : undefined;
      // Without inventory nothing is counted, so nothing runs out.
      const tracksStock = this.takesStock && product.trackStock;
      const limited = tracksStock && !product.allowBackorder;
      const stockSource = variant ?? product;
      const available = limited ? Math.max(stockSource.stock ?? 0, 0) : null;
      // A box's items come off the shelf now, never as a pre-order.
      const preorderAvailable = limited && preorderEnabled && !item.offerInstance ? preorderUnits(stockSource) : 0;
      const preorderQuantity = available !== null ? Math.min(Math.max(item.quantity - available, 0), preorderAvailable) : 0;

      const line: ResolvedLine = {
        ...base,
        name: product.name,
        variantLabel: variant?.label,
        sku: variant?.sku ?? product.sku,
        image: product.images?.[0],
        slug: product.slug,
        unitPrice,
        unitPriceMinor,
        lineTotal: unitPriceMinor !== undefined ? toMajor(unitPriceMinor * item.quantity) : 0,
        lineTotalMinor: unitPriceMinor !== undefined ? unitPriceMinor * item.quantity : 0,
        available,
        preorderAvailable,
        preorderQuantity,
        tracksStock,
        categoryId: product.category ? String(product.category) : undefined,
        subCategoryId: product.subCategory ? String(product.subCategory) : undefined,
      };

      if (unitPriceMinor === undefined) return { ...line, issue: 'no_price' };
      if (available !== null && available + preorderAvailable < item.quantity) {
        return { ...line, issue: 'insufficient_stock' };
      }
      return line;
    });
  }

  /** Whether the store takes pre-orders: its setting, and only where stock is counted at all. */
  private async takesPreorders(): Promise<boolean> {
    if (!this.takesStock) return false;
    const settings = await this.settingModel.findOne().select('preorderEnabled').lean().exec();
    return !!settings?.preorderEnabled;
  }

  /** Records, line by line, how many units each sale took ahead of stock. */
  private async markPreorders(
    order: Order,
    lines: ResolvedLine[],
    movements: StockMovement[],
    session: ClientSession,
  ): Promise<void> {
    const tracked = lines.map((line, i) => ({ line, i })).filter(({ line }) => line.tracksStock);
    const set: Record<string, number | boolean> = {};
    tracked.forEach(({ i }, k) => {
      const qty = movements[k]?.preorderQuantity ?? 0;
      if (qty > 0) set[`items.${i}.preorderQuantity`] = qty;
    });
    if (!Object.keys(set).length) return;
    set.preorder = true;
    await this.orderModel.updateOne({ _id: order._id }, { $set: set }, { session }).exec();
    order.preorder = true;
  }

  /**
   * A pre-order ships once the main warehouse has the units back: its stock
   * of every pre-ordered line is no longer below zero.
   */
  private async assertPreordersArrived(order: Order, session: ClientSession): Promise<void> {
    const waiting: string[] = [];
    for (const item of order.items.filter((i) => (i.preorderQuantity ?? 0) > 0)) {
      const product = await this.productModel.findById(item.product).session(session).lean().exec();
      const source = item.variantId ? product?.variants.find((v) => v._id.equals(item.variantId)) : product;
      if (source && (source.stock ?? 0) < 0) {
        const name = item.name.en ?? item.name.ar ?? item.name.es ?? '';
        waiting.push(item.variantLabel ? `${name} (${item.variantLabel})` : name);
      }
    }
    if (waiting.length) {
      throw new ConflictException(
        `This is a pre-order and the main warehouse is still waiting for: ${waiting.join(', ')}. Transfer the stock in before shipping it.`,
      );
    }
  }

  private async getCheckoutSettings(): Promise<{
    currency?: LocalizedField;
    currencyCode: string;
    storeName?: LocalizedField;
    timezone: string;
  }> {
    const settings = await this.settingModel
      .findOne()
      .select('currencyCode siteTitle timezone')
      .exec();
    return {
      currency: this.storeInfo.currency,
      currencyCode: settings?.currencyCode ?? DEFAULT_CURRENCY,
      storeName: settings?.siteTitle,
      timezone: safeTimeZone(settings?.timezone),
    };
  }

  /** Inside the checkout's transaction, so an order that never commits never takes a number. */
  private async nextOrderNumber(session: ClientSession): Promise<number> {
    const counter = await this.counterModel
      .findOneAndUpdate(
        { name: ORDER_COUNTER },
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: 'after', session },
      )
      .exec();
    return ORDER_NUMBER_BASE + counter!.seq;
  }

  private reference(orderNumber: number): string {
    return `Order #${orderNumber}`;
  }

  /**
   * `from` and `to` are calendar days in the store's own time zone, both
   * inclusive — the same days the dashboard means, whatever zone the server
   * runs in.
   */
  private async buildFilter(query: Pick<QueryOrdersDto, 'status' | 'search' | 'from' | 'to' | 'paymentMethod'>): Promise<QueryFilter<Order>> {
    const filter: QueryFilter<Order> = {};
    if (query.status) filter.status = query.status;
    if (query.paymentMethod === PaymentMethod.ONLINE) filter.paymentMethod = PaymentMethod.ONLINE;
    // Orders placed before online payments existed have no paymentMethod: they were all cash.
    else if (query.paymentMethod === PaymentMethod.CASH_ON_DELIVERY)
      filter.paymentMethod = { $ne: PaymentMethod.ONLINE };

    if (query.from || query.to) {
      const { timezone } = await this.getCheckoutSettings();
      const { start, end } = zonedDayRange(query.from, query.to, timezone);
      filter.createdAt = {};
      if (start) filter.createdAt.$gte = start;
      if (end) filter.createdAt.$lt = end;
    }

    const search = query.search?.trim().replace(/^#/, '');
    if (search) {
      const term = new RegExp(this.escapeRegex(search), 'i');
      filter.$or = [
        { 'shippingAddress.fullName': term },
        { 'shippingAddress.phone': term },
      ];
      if (/^\d+$/.test(search)) filter.$or.push({ orderNumber: Number(search) });
    }

    return filter;
  }

  private async paginate(
    filter: QueryFilter<Order>,
    query: QueryOrdersDto,
    withCustomer: boolean,
  ): Promise<{ data: Order[]; total: number; page: number; limit: number }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 25;

    let find = this.orderModel
      .find(filter)
      .select('-statusHistory')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);
    if (withCustomer) find = find.populate('customer', 'name email phone');

    const [data, total] = await Promise.all([
      find.exec(),
      this.orderModel.countDocuments(filter).exec(),
    ]);

    return { data, total, page, limit };
  }

  private escapeRegex(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
}
