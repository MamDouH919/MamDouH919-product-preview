import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, SchemaTypes, Types } from 'mongoose';
import { LocalizedField, LocalizedFieldSchema } from '../../common/schemas/localized-field.schema';

/** How a box is priced from what was picked into it. */
export enum OfferPricingType {
  /** The box costs `value`, whatever goes in it (plus any surcharges). */
  FIXED_PRICE = 'fixed_price',
  /** `value`% off the picked items' prices. */
  PERCENTAGE = 'percentage',
  /** `value` off the picked items' prices, never below zero. */
  FIXED_AMOUNT = 'fixed_amount',
}

/** One variant allowed in a slot, when only some of a product's variants are. */
@Schema({ _id: false })
export class OfferVariantRef {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Product', required: true })
  product!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  variantId!: Types.ObjectId;
}

export const OfferVariantRefSchema = SchemaFactory.createForClass(OfferVariantRef);

/**
 * A part of the box: "pick `quantity` from these". A product is allowed when
 * it is listed, or its category or sub-category is. Listing some of a
 * product's variants narrows that product to just those variants.
 */
@Schema({ _id: false })
export class OfferSlot {
  @Prop({ type: LocalizedFieldSchema, required: false })
  title?: LocalizedField;

  /** Exactly this many units go in the slot. */
  @Prop({ required: true, min: 1 })
  quantity!: number;

  /** Whether the same product/variant may fill more than one place in the slot. */
  @Prop({ default: true })
  allowDuplicates!: boolean;

  @Prop({ type: [SchemaTypes.ObjectId], ref: 'Product', default: [] })
  products!: Types.ObjectId[];

  @Prop({ type: [OfferVariantRefSchema], default: [] })
  variants!: OfferVariantRef[];

  @Prop({ type: [SchemaTypes.ObjectId], ref: 'Category', default: [] })
  categories!: Types.ObjectId[];

  @Prop({ type: [SchemaTypes.ObjectId], ref: 'SubCategory', default: [] })
  subCategories!: Types.ObjectId[];
}

export const OfferSlotSchema = SchemaFactory.createForClass(OfferSlot);

/**
 * Extra paid per unit of a pricier item in a fixed-price box, so a shopper
 * can't fill a 1000 box with 2500 worth of goods. No variant: every variant.
 */
@Schema({ _id: false })
export class OfferSurcharge {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Product', required: true })
  product!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: false })
  variantId?: Types.ObjectId;

  /** In pounds, like product prices. */
  @Prop({ required: true, min: 0 })
  amount!: number;
}

export const OfferSurchargeSchema = SchemaFactory.createForClass(OfferSurcharge);

/**
 * How a box on the home page shows: a card in the "Box deals" section, or
 * its own banner. Never both. Stored as `banner.enabled`.
 */
export enum OfferHomeStyle {
  CARD = 'card',
  BANNER = 'banner',
}

/** Where on the home page a box's banner sits: between two of the page's sections. */
export enum OfferBannerPlacement {
  AFTER_CATEGORIES = 'after_categories',
  AFTER_OFFERS = 'after_offers',
  AFTER_PRODUCTS = 'after_products',
  BEFORE_FAQ = 'before_faq',
}

/**
 * A box's block on the home page: a picture on one side, a title, a
 * description and a button on the other. Whatever is left empty comes from
 * the box itself (its picture, name, description and page).
 */
@Schema({ _id: false })
export class OfferBanner {
  /** The box shows as this banner on the home page, and not as a card in "Box deals". */
  @Prop({ default: false })
  enabled!: boolean;

  @Prop({ type: String, enum: OfferBannerPlacement, default: OfferBannerPlacement.AFTER_OFFERS })
  placement!: OfferBannerPlacement;

  /** The banner's own picture; the box's when absent. */
  @Prop({ required: false })
  image?: string;

  @Prop({ type: LocalizedFieldSchema, required: false })
  title?: LocalizedField;

  @Prop({ type: LocalizedFieldSchema, required: false })
  description?: LocalizedField;

  @Prop({ type: LocalizedFieldSchema, required: false })
  buttonLabel?: LocalizedField;

  /** A path in the store or an http(s) URL; the box's page when absent. */
  @Prop({ required: false })
  link?: string;
}

export const OfferBannerSchema = SchemaFactory.createForClass(OfferBanner);

/** A "build your own box" offer, or a fixed bundle (slots of one product each). */
@Schema({ timestamps: true })
export class Offer extends Document {
  @Prop({ type: LocalizedFieldSchema, required: true })
  name!: LocalizedField;

  @Prop({ type: LocalizedFieldSchema, required: false })
  description?: LocalizedField;

  @Prop({ required: false })
  image?: string;

  @Prop({ required: true, unique: true })
  slug!: string;

  @Prop({ type: [OfferSlotSchema], default: [] })
  slots!: OfferSlot[];

  @Prop({ type: String, enum: OfferPricingType, required: true })
  pricingType!: OfferPricingType;

  /** Box price, percentage or amount off, depending on `pricingType`. Pounds where it's money. */
  @Prop({ required: true, min: 0 })
  value!: number;

  /** Only read for fixed-price boxes. */
  @Prop({ type: [OfferSurchargeSchema], default: [] })
  surcharges!: OfferSurcharge[];

  /** Whether a coupon can take more off on top of the box. */
  @Prop({ default: false })
  allowCoupons!: boolean;

  @Prop({ type: Date, required: false })
  startsAt?: Date;

  @Prop({ type: Date, required: false })
  expiresAt?: Date;

  /** Boxes that can be sold in all; unlimited when absent. */
  @Prop({ required: false, min: 1 })
  usageLimit?: number;

  /** Boxes in live orders. Goes back down when one is cancelled. */
  @Prop({ default: 0, min: 0 })
  usedCount!: number;

  @Prop({ default: true })
  isActive!: boolean;

  /** On the home page at all: as a card in "Box deals", or as its banner when `banner.enabled`. */
  @Prop({ default: true })
  showOnHome!: boolean;

  @Prop({ default: 0 })
  order!: number;

  @Prop({ type: OfferBannerSchema, required: false })
  banner?: OfferBanner;
}

export const OfferSchema = SchemaFactory.createForClass(Offer);
