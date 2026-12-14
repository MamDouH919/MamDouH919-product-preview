import { BadRequestException } from '@nestjs/common';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Connection, Types } from 'mongoose';
import { startReplSet, tenantConnection } from '../../test/helpers/replset';
import { buildStore, Store } from '../../test/helpers/store';
import { ACCOUNT } from '../finance/accounts';
import { ReturnReason } from '../returns/schemas/return-request.schema';
import { OfferPricingType } from '../offers/schemas/offer.schema';
import { OrderStatus } from './enums/order-status.enum';

jest.setTimeout(180_000);

/** Swapping a faulty item for another at the same price: stock, cost and the books. */
describe('Order exchanges', () => {
  let replSet: MongoMemoryReplSet;
  let db: Connection;
  let store: Store;

  beforeAll(async () => {
    replSet = await startReplSet();
    db = await tenantConnection(replSet, 'shop');
  });

  afterAll(async () => {
    await db?.close();
    await replSet?.stop();
  });

  beforeEach(async () => {
    await Promise.all(db.modelNames().map((name) => db.model(name).deleteMany({})));
    store = buildStore(db);
    store.delivery.price = 0;
  });

  const order = (id: unknown) => db.model('Order').findById(id).lean<any>().exec();
  const stock = async (id: string) => (await db.model('Product').findById(id).lean<any>()).stock;
  const balance = async (account: string) => {
    const rows = await db
      .model('JournalEntry')
      .aggregate([{ $unwind: '$lines' }, { $match: { 'lines.account': account } }, { $group: { _id: null, net: { $sum: { $subtract: ['$lines.debitMinor', '$lines.creditMinor'] } } } }]);
    return rows[0]?.net ?? 0;
  };
  const reconciled = async () => {
    const report = await store.reconciliation.run();
    expect(report.checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.offenders.join('; ')}`)).toEqual([]);
  };

  /** A box of 2 × A (cost 60) and 1 × B (cost 90), plus C (cost 70) as the replacement. */
  const boxOrder = async () => {
    const a = await store.product(100, 10, 60);
    const b = await store.product(150, 10, 90);
    const c = await store.product(120, 10, 70);
    const offer = await db.model('Offer').create({
      name: { en: 'Box' },
      slug: `box-${new Types.ObjectId()}`,
      slots: [{ quantity: 3, products: [a, b, c] }],
      pricingType: OfferPricingType.FIXED_PRICE,
      value: 300,
    });
    const offerId = String(offer._id);
    const placed: any = await store.orders.create(
      await store.customer(),
      {
        items: [
          { productId: a, quantity: 2, offerId, offerInstance: 'box-instance-1', offerSlot: 0 },
          { productId: b, quantity: 1, offerId, offerInstance: 'box-instance-1', offerSlot: 0 },
        ],
        addressId: String(new Types.ObjectId()),
      } as never,
      'shop.test',
    );
    return { a, b, c, orderId: String(placed._id) };
  };

  it('before delivery: swaps one unit, moves the stock and keeps goods awaiting delivery at cost', async () => {
    const { a, c, orderId } = await boxOrder();
    expect(await balance(ACCOUNT.GOODS_AWAITING_DELIVERY)).toBe(21_000);

    await store.exchanges.exchange(orderId, { lineIndex: 0, quantity: 1, productId: c, restock: true });

    const o = await order(orderId);
    expect(o.items).toHaveLength(3);
    expect(o.items[0]).toMatchObject({ quantity: 1, lineTotalMinor: 10_000, costMinor: 6_000 });
    expect(o.items[2]).toMatchObject({ product: new Types.ObjectId(c), quantity: 1, lineTotalMinor: 10_000, costMinor: 7_000, offer: { instance: 'box-instance-1' } });
    expect(o.totalMinor).toBe(30_000);
    expect(o.exchanges).toHaveLength(1);
    expect(await stock(a)).toBe(9); // 10 − 2 sold + 1 back
    expect(await stock(c)).toBe(9);
    expect(await balance(ACCOUNT.GOODS_AWAITING_DELIVERY)).toBe(22_000); // at cost: 60 + 70 (the replacement) + 90
    await reconciled();

    // Delivered afterwards, the books still agree.
    await store.advance(orderId);
    await reconciled();
  });

  it('after delivery: a faulty unit is written off and the replacement costed to sales', async () => {
    const { b, c, orderId } = await boxOrder();
    await store.advance(orderId);
    const cogs = await balance(ACCOUNT.COGS);

    await store.exchanges.exchange(orderId, { lineIndex: 1, productId: c, restock: false, note: 'cracked' });

    const o = await order(orderId);
    expect(o.items).toHaveLength(2);
    expect(o.items[1]).toMatchObject({ product: new Types.ObjectId(c), costMinor: 7_000 });
    expect(o.exchanges[0]).toMatchObject({ restocked: false, note: 'cracked', from: { product: new Types.ObjectId(b) } });
    expect(await stock(b)).toBe(9); // not back on the shelf
    expect(await balance(ACCOUNT.COGS)).toBe(cogs - 9_000 + 7_000);
    expect(await balance(ACCOUNT.INVENTORY_LOSSES)).toBe(9_000);
    await reconciled();

    // The whole box can still come back, and the replacement goes back at its own cost.
    await expect(
      store.returns.createByStore(
        { orderId, items: [{ lineIndex: 0, quantity: 2 }, { lineIndex: 1, quantity: 1 }], reason: ReturnReason.OTHER },
        undefined,
        'shop.test',
      ),
    ).resolves.toBeDefined();
  });

  it('after delivery: a restocked unit goes back at its cost', async () => {
    const { b, c, orderId } = await boxOrder();
    await store.advance(orderId);
    const cogs = await balance(ACCOUNT.COGS);

    await store.exchanges.exchange(orderId, { lineIndex: 1, productId: c, restock: true });

    expect(await stock(b)).toBe(10);
    expect(await balance(ACCOUNT.COGS)).toBe(cogs - 9_000 + 7_000);
    await reconciled();
  });

  it('refuses items the box does not allow, shipped orders and lines being returned', async () => {
    const { orderId } = await boxOrder();
    const other = await store.product(50, 10, 20);
    await expect(store.exchanges.exchange(orderId, { lineIndex: 0, productId: other, restock: true })).rejects.toBeInstanceOf(BadRequestException);

    const second = await boxOrder();
    await store.advance(second.orderId, OrderStatus.SHIPPED);
    await expect(
      store.exchanges.exchange(second.orderId, { lineIndex: 0, productId: second.c, restock: true }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const third = await boxOrder();
    await store.advance(third.orderId);
    await store.returns.createByStore(
      { orderId: third.orderId, items: [{ lineIndex: 0, quantity: 2 }, { lineIndex: 1, quantity: 1 }], reason: ReturnReason.OTHER },
      undefined,
      'shop.test',
    );
    await expect(
      store.exchanges.exchange(third.orderId, { lineIndex: 0, productId: third.c, restock: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('the customer sees what was swapped, not the staff note or whether it was written off', async () => {
    const { c, orderId } = await boxOrder();
    await store.exchanges.exchange(orderId, { lineIndex: 0, quantity: 1, productId: c, restock: false, note: 'cracked lid' }, String(new Types.ObjectId()));

    const saved = await order(orderId);
    const mine: any = (await store.orders.findMine(String(saved.customer), orderId)).toObject();
    expect(mine.exchanges).toHaveLength(1);
    expect(mine.exchanges[0].to.product).toEqual(new Types.ObjectId(c));
    expect(mine.exchanges[0]).not.toHaveProperty('note');
    expect(mine.exchanges[0]).not.toHaveProperty('restocked');
    expect(mine.exchanges[0]).not.toHaveProperty('by');
  });

  it('cancelling after an exchange puts the replacement back, not the original', async () => {
    const { a, c, orderId } = await boxOrder();
    await store.exchanges.exchange(orderId, { lineIndex: 0, productId: c, restock: true });
    await store.orders.updateStatus(orderId, OrderStatus.CANCELLED, undefined, undefined, 'shop.test');
    expect(await stock(a)).toBe(10);
    expect(await stock(c)).toBe(10);
    expect(await balance(ACCOUNT.GOODS_AWAITING_DELIVERY)).toBe(0);
    await reconciled();
  });
});
