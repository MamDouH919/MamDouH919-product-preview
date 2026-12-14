import { percentOf } from '../common/money/money';
import { priceToMinor } from '../finance/order-money';
import { OfferPricingType } from './schemas/offer.schema';

/**
 * The rules of a box, kept free of Mongoose so they can be checked on their
 * own. Ids are plain strings here.
 */
export interface OfferRules {
  pricingType: OfferPricingType;
  value: number;
  isActive: boolean;
  startsAt?: Date | null;
  expiresAt?: Date | null;
  usageLimit?: number | null;
  usedCount: number;
  slots: {
    quantity: number;
    allowDuplicates: boolean;
    products: string[];
    variants: { product: string; variantId: string }[];
    categories: string[];
    subCategories: string[];
  }[];
  surcharges: { product: string; variantId?: string; amount: number }[];
}

/** Why an offer can't be bought right now. */
export type OfferAvailability = 'active' | 'inactive' | 'not_started' | 'expired' | 'used_up';

/** Why a box as picked can't be bought. */
export type OfferIssue =
  /** The offer is off, out of its dates or sold out. */
  | 'offer_unavailable'
  /** A slot has more or fewer items than it takes. */
  | 'offer_incomplete'
  /** An item isn't one the slot allows. */
  | 'offer_item_not_allowed'
  /** The same item twice in a slot that doesn't allow it. */
  | 'offer_duplicates';

/** A product as far as slot rules care. */
export interface SlotCandidate {
  productId: string;
  variantId?: string;
  categoryId?: string;
  subCategoryId?: string;
}

/** One picked item of a box, priced at the catalogue's price. */
export interface BoxLine extends SlotCandidate {
  slot: number;
  quantity: number;
  unitPriceMinor: number;
}

export interface BoxPrice {
  /** What the picked items cost at their own prices. */
  baseMinor: number;
  /** Extra charged for pricier items (fixed-price boxes only). */
  surchargeMinor: number;
  /** What the box costs. */
  priceMinor: number;
  /** base − price: what the offer takes off. Never negative. */
  discountMinor: number;
  issue?: OfferIssue;
}

export function offerAvailability(offer: OfferRules, now = new Date()): OfferAvailability {
  if (!offer.isActive) return 'inactive';
  if (offer.startsAt && offer.startsAt > now) return 'not_started';
  if (offer.expiresAt && offer.expiresAt < now) return 'expired';
  if (offer.usageLimit != null && offer.usedCount >= offer.usageLimit) return 'used_up';
  return 'active';
}

/** Whether a product (or one of its variants) may go in a slot. */
export function allowedInSlot(slot: OfferRules['slots'][number], item: SlotCandidate): boolean {
  // Listing some of a product's variants narrows that product to just them.
  const listed = slot.variants.filter((v) => v.product === item.productId);
  if (listed.length) return !!item.variantId && listed.some((v) => v.variantId === item.variantId);
  return (
    slot.products.includes(item.productId) ||
    (!!item.categoryId && slot.categories.includes(item.categoryId)) ||
    (!!item.subCategoryId && slot.subCategories.includes(item.subCategoryId))
  );
}

/** The surcharge on one unit of an item: its variant's own entry first, then the product's. */
export function surchargeOf(offer: Pick<OfferRules, 'surcharges'>, item: SlotCandidate): number {
  const exact = item.variantId
    ? offer.surcharges.find((s) => s.product === item.productId && s.variantId === item.variantId)
    : undefined;
  const whole = offer.surcharges.find((s) => s.product === item.productId && !s.variantId);
  return exact?.amount ?? whole?.amount ?? 0;
}

/** The box's issue, if any, from the slots' rules alone (not availability or price). */
export function slotIssue(offer: Pick<OfferRules, 'slots'>, lines: Pick<BoxLine, 'slot' | 'quantity' | 'productId' | 'variantId' | 'categoryId' | 'subCategoryId'>[]): OfferIssue | undefined {
  if (lines.some((l) => !offer.slots[l.slot])) return 'offer_item_not_allowed';
  for (const [index, slot] of offer.slots.entries()) {
    const inSlot = lines.filter((l) => l.slot === index);
    if (inSlot.some((l) => !allowedInSlot(slot, l))) return 'offer_item_not_allowed';
    if (!slot.allowDuplicates) {
      const keys = inSlot.flatMap((l) => Array.from({ length: l.quantity }, () => `${l.productId}:${l.variantId ?? ''}`));
      if (new Set(keys).size !== keys.length) return 'offer_duplicates';
    }
    const count = inSlot.reduce((sum, l) => sum + l.quantity, 0);
    if (count !== slot.quantity) return 'offer_incomplete';
  }
  return undefined;
}

/**
 * What a box costs. A fixed price below the items' own total is the offer's
 * discount; one above it (cheap picks) charges the items' own prices instead —
 * a box is never dearer than buying the same things loose.
 */
export function priceBox(offer: OfferRules, lines: BoxLine[], now = new Date()): BoxPrice {
  const baseMinor = lines.reduce((sum, l) => sum + l.unitPriceMinor * l.quantity, 0);
  let surchargeMinor = 0;
  let priceMinor = baseMinor;

  switch (offer.pricingType) {
    case OfferPricingType.FIXED_PRICE:
      surchargeMinor = lines.reduce((sum, l) => sum + priceToMinor(surchargeOf(offer, l)) * l.quantity, 0);
      priceMinor = Math.min(baseMinor, priceToMinor(offer.value) + surchargeMinor);
      break;
    case OfferPricingType.PERCENTAGE:
      priceMinor = baseMinor - percentOf(baseMinor, Math.min(offer.value, 100));
      break;
    case OfferPricingType.FIXED_AMOUNT:
      priceMinor = Math.max(0, baseMinor - priceToMinor(offer.value));
      break;
  }

  const issue = offerAvailability(offer, now) !== 'active' ? 'offer_unavailable' : slotIssue(offer, lines);
  return { baseMinor, surchargeMinor, priceMinor, discountMinor: baseMinor - priceMinor, issue };
}

/** Total units a box takes across its slots. */
export const boxSize = (offer: Pick<OfferRules, 'slots'>) => offer.slots.reduce((sum, s) => sum + s.quantity, 0);

/**
 * Whether a set of order lines may be given back: a line from a box only
 * with every other line of that box, in full. Returns the first box that
 * would be split, or undefined when none would be.
 */
export function splitBox(
  items: { offer?: { instance?: string } | null }[],
  requested: { lineIndex: number; quantity: number }[],
  remaining: (lineIndex: number) => number,
): string | undefined {
  const asked = new Map<number, number>();
  for (const r of requested) asked.set(r.lineIndex, (asked.get(r.lineIndex) ?? 0) + r.quantity);

  const instances = new Set(
    [...asked.keys()].map((i) => items[i]?.offer?.instance).filter((x): x is string => !!x),
  );
  for (const instance of instances) {
    for (const [lineIndex, item] of items.entries()) {
      if (item.offer?.instance !== instance) continue;
      if ((asked.get(lineIndex) ?? 0) !== remaining(lineIndex)) return instance;
    }
  }
  return undefined;
}
