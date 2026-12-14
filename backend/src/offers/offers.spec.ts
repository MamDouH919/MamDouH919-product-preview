import { BadRequestException } from '@nestjs/common';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Connection, Types } from 'mongoose';
import { startReplSet, tenantConnection } from '../../test/helpers/replset';
import { buildStore, Store } from '../../test/helpers/store';
import { OrderStatus } from '../orders/enums/order-status.enum';
import { CouponType } from '../coupons/schemas/coupon.schema';
import { ReturnReason } from '../returns/schemas/return-request.schema';
import { RefundMethod, RefundReason } from '../refunds/schemas/refund.schema';
import { OfferBannerPlacement, OfferHomeStyle, OfferPricingType } from './schemas/offer.schema';

jest.setTimeout(180_000);

/** Buying a box: priced as one, sold out as one, and returned only as one. */
describe('Offers in orders', () => {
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

  /** A box of 3 from two products (200 and 400), for 600 — 200 off 800. */
  const setup = async (fields: Record<string, unknown> = {}) => {
    const a = await store.product(200, 10);
    const b = await store.product(400, 10);
    const offer = await db.model('Offer').create({
      name: { en: 'Box' },
      slug: `box-${new Types.ObjectId()}`,
      slots: [{ quantity: 3, products: [a, b] }],
      pricingType: OfferPricingType.FIXED_PRICE,
      value: 600,
      ...fields,
    });
    return { a, b, offerId: String(offer._id) };
  };

  const boxItems = (offerId: string, a: string, b: string, instance = 'box-instance-1') => [
    { productId: a, quantity: 2, offerId, offerInstance: instance, offerSlot: 0 },
    { productId: b, quantity: 1, offerId, offerInstance: instance, offerSlot: 0 },
  ];

  const place = (customer: string, items: unknown[], couponCode?: string) =>
    store.orders.create(customer, { items, addressId: String(new Types.ObjectId()), couponCode } as never, 'shop.test');

  it('prices a box and splits its discount across its own lines', async () => {
    const { a, b, offerId } = await setup();
    const loose = await store.product(100, 10);
    const quote = await store.orders.quote([...boxItems(offerId, a, b), { productId: loose, quantity: 1 }] as never);
    expect(quote).toMatchObject({ valid: true, subtotalMinor: 90_000, offerDiscountMinor: 20_000, totalMinor: 70_000 });
    expect(quote.boxes).toMatchObject([{ baseMinor: 80_000, priceMinor: 60_000, discountMinor: 20_000 }]);

    const order: any = await place(await store.customer(), [...boxItems(offerId, a, b), { productId: loose, quantity: 1 }]);
    expect(order.totalMinor).toBe(70_000);
    expect(order.offers).toHaveLength(1);
    expect(order.items.map((i: any) => i.offerDiscountMinor ?? 0)).toEqual([10_000, 10_000, 0]);
    expect((await db.model('Offer').findById(offerId).lean<any>()).usedCount).toBe(1);
  });

  it('refuses an incomplete box at checkout', async () => {
    const { a, offerId } = await setup();
    const items = [{ productId: a, quantity: 2, offerId, offerInstance: 'box-instance-1', offerSlot: 0 }];
    expect((await store.orders.quote(items as never)).valid).toBe(false);
    await expect(place(await store.customer(), items)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('keeps coupons off boxes that refuse them, and on boxes that allow them', async () => {
    const { a, b, offerId } = await setup();
    await store.coupon({ code: 'TEN', type: CouponType.PERCENTAGE, value: 10 });
    const loose = await store.product(100, 10);
    const items = [...boxItems(offerId, a, b), { productId: loose, quantity: 1 }];

    expect(await store.orders.quote(items as never, 'TEN')).toMatchObject({ couponDiscountMinor: 1_000 });
    await db.model('Offer').updateOne({ _id: offerId }, { $set: { allowCoupons: true } });
    expect(await store.orders.quote(items as never, 'TEN')).toMatchObject({ couponDiscountMinor: 7_000 });
  });

  it('sells no more boxes than the limit, and gets one back on cancel', async () => {
    const { a, b, offerId } = await setup({ usageLimit: 1 });
    const first: any = await place(await store.customer(), boxItems(offerId, a, b));
    await expect(place(await store.customer(), boxItems(offerId, a, b, 'box-instance-2'))).rejects.toBeInstanceOf(BadRequestException);

    await store.orders.updateStatus(String(first._id), OrderStatus.CANCELLED, undefined, undefined, 'shop.test');
    expect((await db.model('Offer').findById(offerId).lean<any>()).usedCount).toBe(0);
    await expect(place(await store.customer(), boxItems(offerId, a, b, 'box-instance-3'))).resolves.toBeDefined();
  });

  it('returns and refunds a box only whole', async () => {
    const { a, b, offerId } = await setup();
    const placed: any = await place(await store.customer(), boxItems(offerId, a, b));
    const orderId = String(placed._id);
    await store.advance(orderId);

    const split = { response: expect.objectContaining({ code: 'offer_split' }) };
    await expect(
      store.returns.createByStore({ orderId, items: [{ lineIndex: 0, quantity: 2 }], reason: ReturnReason.OTHER }, undefined, 'shop.test'),
    ).rejects.toMatchObject(split);
    await expect(
      store.refunds.request({ orderId, lines: [{ lineIndex: 1, quantity: 1 }], reason: RefundReason.CHANGED_MIND, method: RefundMethod.CREDIT_AGAINST_RECEIVABLE } as never, undefined),
    ).rejects.toMatchObject(split);

    await expect(
      store.returns.createByStore(
        { orderId, items: [{ lineIndex: 0, quantity: 2 }, { lineIndex: 1, quantity: 1 }], reason: ReturnReason.OTHER },
        undefined,
        'shop.test',
      ),
    ).resolves.toBeDefined();
  });

  it("shows a box's banner on the home page, filled from the box where it's left empty", async () => {
    const { offerId } = await setup({ description: { en: 'Pick three' }, image: '/uploads/offers/box.webp' });
    const slug = (await db.model('Offer').findById(offerId).lean<any>()).slug;
    expect(await store.offers.listBanners()).toEqual([]);

    await store.offers.setBanner(offerId, { enabled: true, placement: OfferBannerPlacement.AFTER_PRODUCTS, title: { en: 'Summer box', ar: '' } } as never);
    expect(await store.offers.listBanners()).toEqual([
      expect.objectContaining({
        placement: 'after_products',
        title: { en: 'Summer box', ar: '' },
        description: { en: 'Pick three' },
        image: '/uploads/offers/box.webp',
        link: `/offers/${slug}`,
      }),
    ]);

    // An empty title falls back to the box's name; a banner switched off, or a box off sale, shows nothing.
    await store.offers.setBanner(offerId, { enabled: true, placement: OfferBannerPlacement.AFTER_OFFERS, title: { en: ' ' }, link: '/categories/perfume' } as never);
    expect(await store.offers.listBanners()).toEqual([expect.objectContaining({ title: { en: 'Box' }, link: '/categories/perfume' })]);
    await db.model('Offer').updateOne({ _id: offerId }, { expiresAt: new Date(Date.now() - 1000) });
    expect(await store.offers.listBanners()).toEqual([]);
  });

  it('shows a box on the home page as a card or as its banner, never both', async () => {
    const { offerId } = await setup();
    const cards = async () => (await store.offers.listPublic(true)).length;
    const banners = async () => (await store.offers.listBanners()).length;
    expect([await cards(), await banners()]).toEqual([1, 0]);

    await store.offers.update(offerId, { homeStyle: OfferHomeStyle.BANNER } as never);
    expect([await cards(), await banners()]).toEqual([0, 1]);
    // Still listed on the offers page, which shows every box on sale.
    expect(await store.offers.listPublic(false)).toHaveLength(1);

    await store.offers.update(offerId, { homeStyle: OfferHomeStyle.CARD } as never);
    expect([await cards(), await banners()]).toEqual([1, 0]);

    // Turning the banner on from its dialog brings a hidden box back, as the banner.
    await store.offers.update(offerId, { showOnHome: false } as never);
    expect([await cards(), await banners()]).toEqual([0, 0]);
    await store.offers.setBanner(offerId, { enabled: true, placement: OfferBannerPlacement.BEFORE_FAQ } as never);
    expect([await cards(), await banners()]).toEqual([0, 1]);
  });

  it('never pre-orders a box item', async () => {
    const { a, b, offerId } = await setup();
    await db.model('Product').updateOne({ _id: b }, { $set: { stock: 0 } });
    const quote = await store.orders.quote(boxItems(offerId, a, b) as never);
    expect(quote.valid).toBe(false);
    expect(quote.items.find((l) => l.productId === b)).toMatchObject({ issue: 'insufficient_stock', preorderAvailable: 0 });
  });
});
