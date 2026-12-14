import { OfferPricingType } from './schemas/offer.schema';
import { allowedInSlot, BoxLine, OfferRules, priceBox, splitBox } from './offer-pricing';

const rules = (over: Partial<OfferRules> = {}): OfferRules => ({
  pricingType: OfferPricingType.FIXED_PRICE,
  value: 1000,
  isActive: true,
  usedCount: 0,
  slots: [{ quantity: 5, allowDuplicates: true, products: [], variants: [], categories: ['cat'], subCategories: [] }],
  surcharges: [],
  ...over,
});

const line = (over: Partial<BoxLine> = {}): BoxLine => ({
  productId: 'p1',
  categoryId: 'cat',
  slot: 0,
  quantity: 1,
  unitPriceMinor: 26_000,
  ...over,
});

describe('priceBox', () => {
  it('charges the fixed price for a full box', () => {
    const box = priceBox(rules(), [line({ quantity: 5 })]);
    expect(box).toMatchObject({ baseMinor: 130_000, priceMinor: 100_000, discountMinor: 30_000, issue: undefined });
  });

  it('adds surcharges for pricier items', () => {
    const box = priceBox(rules({ surcharges: [{ product: 'p2', amount: 200 }] }), [
      line({ quantity: 4 }),
      line({ productId: 'p2', unitPriceMinor: 50_000 }),
    ]);
    expect(box.surchargeMinor).toBe(20_000);
    expect(box.priceMinor).toBe(120_000);
  });

  it('never charges more than the items cost loose', () => {
    const box = priceBox(rules(), [line({ quantity: 5, unitPriceMinor: 10_000 })]);
    expect(box.priceMinor).toBe(50_000);
    expect(box.discountMinor).toBe(0);
  });

  it('takes a percentage or an amount off', () => {
    expect(priceBox(rules({ pricingType: OfferPricingType.PERCENTAGE, value: 20 }), [line({ quantity: 5 })]).priceMinor).toBe(104_000);
    expect(priceBox(rules({ pricingType: OfferPricingType.FIXED_AMOUNT, value: 150 }), [line({ quantity: 5 })]).priceMinor).toBe(115_000);
  });

  it('flags a box with the wrong number of items', () => {
    expect(priceBox(rules(), [line({ quantity: 4 })]).issue).toBe('offer_incomplete');
  });

  it('flags items the slot does not allow', () => {
    expect(priceBox(rules(), [line({ quantity: 5, categoryId: 'other' })]).issue).toBe('offer_item_not_allowed');
  });

  it('flags duplicates when the slot forbids them', () => {
    const r = rules({ slots: [{ ...rules().slots[0], allowDuplicates: false }] });
    expect(priceBox(r, [line({ quantity: 5 })]).issue).toBe('offer_duplicates');
  });

  it('flags an offer that is off or sold out', () => {
    expect(priceBox(rules({ isActive: false }), [line({ quantity: 5 })]).issue).toBe('offer_unavailable');
    expect(priceBox(rules({ usageLimit: 3, usedCount: 3 }), [line({ quantity: 5 })]).issue).toBe('offer_unavailable');
  });
});

describe('allowedInSlot', () => {
  const slot = { quantity: 1, allowDuplicates: true, products: ['p1'], variants: [{ product: 'p2', variantId: 'v1' }], categories: [], subCategories: [] };

  it('narrows a product to its listed variants', () => {
    expect(allowedInSlot(slot, { productId: 'p2', variantId: 'v1' })).toBe(true);
    expect(allowedInSlot(slot, { productId: 'p2', variantId: 'v2' })).toBe(false);
    expect(allowedInSlot(slot, { productId: 'p1', variantId: 'any' })).toBe(true);
  });
});

describe('splitBox', () => {
  const items = [{ offer: { instance: 'a' } }, { offer: { instance: 'a' } }, {}];

  it('allows a whole box or loose items', () => {
    expect(splitBox(items, [{ lineIndex: 0, quantity: 1 }, { lineIndex: 1, quantity: 1 }], () => 1)).toBeUndefined();
    expect(splitBox(items, [{ lineIndex: 2, quantity: 1 }], () => 1)).toBeUndefined();
  });

  it('refuses part of a box', () => {
    expect(splitBox(items, [{ lineIndex: 0, quantity: 1 }], () => 1)).toBe('a');
  });
});
