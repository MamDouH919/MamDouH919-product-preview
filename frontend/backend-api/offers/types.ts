import { LocalizedField } from "../globalTypes";

export type OfferPricingType = "fixed_price" | "percentage" | "fixed_amount";

export type OfferSlot = {
  title?: LocalizedField;
  quantity: number;
  allowDuplicates: boolean;
  products: string[];
  variants: { product: string; variantId: string }[];
  categories: string[];
  subCategories: string[];
};

export type OfferSurcharge = { product: string; variantId?: string; amount: number };

/** Where a box's banner sits on the home page: between two of its sections. */
export type OfferBannerPlacement = "after_categories" | "after_offers" | "after_products" | "before_faq";

export const OFFER_BANNER_PLACEMENTS: OfferBannerPlacement[] = ["after_categories", "after_offers", "after_products", "before_faq"];

/** A box's home page block. Empty texts, picture and link come from the box. */
export type OfferBanner = {
  enabled: boolean;
  placement: OfferBannerPlacement;
  image?: string;
  title?: LocalizedField;
  description?: LocalizedField;
  buttonLabel?: LocalizedField;
  link?: string;
};

export type OfferBannerPayload = Omit<OfferBanner, "image">;

/** A banner as the home page shows it, already filled from its box. */
export type PublicOfferBanner = {
  _id: string;
  slug: string;
  placement: OfferBannerPlacement;
  image?: string;
  title: LocalizedField;
  description?: LocalizedField;
  buttonLabel?: LocalizedField;
  link: string;
};

/** An offer as the dashboard edits it. */
export type Offer = {
  _id: string;
  name: LocalizedField;
  description?: LocalizedField;
  image?: string;
  slug: string;
  slots: OfferSlot[];
  pricingType: OfferPricingType;
  value: number;
  surcharges: OfferSurcharge[];
  allowCoupons: boolean;
  startsAt?: string | null;
  expiresAt?: string | null;
  usageLimit?: number | null;
  usedCount: number;
  isActive: boolean;
  showOnHome: boolean;
  order: number;
  banner?: OfferBanner;
  createdAt: string;
};

/** Optional limits and dates are sent as null to clear them on edit. */
export type OfferPayload = Omit<Offer, "_id" | "image" | "usedCount" | "createdAt" | "slug" | "banner"> & {
  slug?: string;
  /** On the home page, a card in "Box deals" or the box's banner. */
  homeStyle?: "card" | "banner";
};

/** An offer as the storefront lists it. */
export type PublicOffer = {
  _id: string;
  name: LocalizedField;
  description?: LocalizedField;
  image?: string;
  slug: string;
  pricingType: OfferPricingType;
  value: number;
  allowCoupons: boolean;
  /** Items the box takes across its slots. */
  size: number;
  expiresAt?: string | null;
};

/** One item a shopper may pick for a slot. `available` is null when stock isn't limited. */
export type OfferChoice = {
  productId: string;
  name: LocalizedField;
  slug: string;
  image?: string;
  price?: number;
  available: number | null;
  surcharge: number;
  variants: { _id: string; label: string; price?: number; available: number | null; surcharge: number }[];
};

export type PublicOfferDetail = PublicOffer & {
  availability: "active" | "inactive" | "not_started" | "expired" | "used_up";
  slots: {
    index: number;
    title?: LocalizedField;
    quantity: number;
    allowDuplicates: boolean;
    choices: OfferChoice[];
  }[];
};

/** Why a box can't be bought — mirrors OfferIssue on the server. */
export type OfferIssue = "offer_unavailable" | "offer_incomplete" | "offer_item_not_allowed" | "offer_duplicates";
