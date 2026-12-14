import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { STORE_MODULES } from '../common/tenant/tenant.module';
import { StoreModule } from '../common/tenant/store-plan';
import { buildSlug } from '../common/helpers/slug';
import { compressImage, deleteFile, toPublicPath } from '../common/helpers/compress-image';
import { tenantImageStorage } from '../common/helpers/upload-storage';
import { MoneyError, parseDecimal, parseMoney } from '../common/money/money';
import { sanitizeDeep } from '../common/helpers/sanitize-html';
import { Product } from '../products/schemas/product.schema';
import { Offer, OfferBanner, OfferBannerPlacement, OfferHomeStyle, OfferPricingType } from './schemas/offer.schema';
import { CreateOfferDto, OfferBannerDto, UpdateOfferDto } from './dto/offer.dto';
import { boxSize, offerAvailability, OfferRules, allowedInSlot, surchargeOf } from './offer-pricing';

export const offerImageStorage = tenantImageStorage('offers');

const idStr = (id: unknown) => String(id);

/** An offer's rules with plain string ids, for the pricing functions. */
export function rulesOf(offer: Offer): OfferRules {
  return {
    pricingType: offer.pricingType,
    value: offer.value,
    isActive: offer.isActive,
    startsAt: offer.startsAt,
    expiresAt: offer.expiresAt,
    usageLimit: offer.usageLimit,
    usedCount: offer.usedCount ?? 0,
    slots: (offer.slots ?? []).map((s) => ({
      quantity: s.quantity,
      allowDuplicates: s.allowDuplicates !== false,
      products: (s.products ?? []).map(idStr),
      variants: (s.variants ?? []).map((v) => ({ product: idStr(v.product), variantId: idStr(v.variantId) })),
      categories: (s.categories ?? []).map(idStr),
      subCategories: (s.subCategories ?? []).map(idStr),
    })),
    surcharges: (offer.surcharges ?? []).map((s) => ({
      product: idStr(s.product),
      variantId: s.variantId ? idStr(s.variantId) : undefined,
      amount: s.amount,
    })),
  };
}

/** An item the storefront offers in one slot of a box. */
export interface OfferChoice {
  productId: string;
  name: Product['name'];
  slug: string;
  image?: string;
  price?: number;
  /** Units that can go in a box now; null when stock isn't limited. */
  available: number | null;
  surcharge: number;
  variants: {
    _id: string;
    label: string;
    price?: number;
    available: number | null;
    surcharge: number;
  }[];
}

@Injectable()
export class OffersService {
  constructor(
    @InjectModel(Offer.name) private offerModel: Model<Offer>,
    @InjectModel(Product.name) private productModel: Model<Product>,
    @Optional() @Inject(STORE_MODULES) private readonly modules?: readonly StoreModule[],
  ) {}

  // ── Storefront ────────────────────────────────────────────────────────────

  /** Offers on sale now, for the home page and the offers list. */
  async listPublic(homeOnly = false) {
    const offers = await this.offerModel
      // A box shown as its banner is left out of the home page's cards: one look or the other.
      .find({ isActive: true, ...(homeOnly ? { showOnHome: true, 'banner.enabled': { $ne: true } } : {}) })
      .sort({ order: 1, createdAt: -1 })
      .lean()
      .exec();
    return offers
      .filter((o) => offerAvailability(rulesOf(o as unknown as Offer)) === 'active')
      .map((o) => this.publicSummary(o as unknown as Offer));
  }

  /**
   * The home page banners of the boxes on sale now, with what the banner
   * leaves empty filled from the box: its picture, name, description and page.
   */
  async listBanners() {
    const offers = await this.offerModel
      .find({ isActive: true, showOnHome: { $ne: false }, 'banner.enabled': true })
      .sort({ order: 1, createdAt: -1 })
      .lean()
      .exec();
    const filled = (field?: Record<string, unknown>) =>
      field && Object.values(field).some((v) => typeof v === 'string' && v.trim()) ? field : undefined;
    return offers
      .filter((o) => offerAvailability(rulesOf(o as unknown as Offer)) === 'active')
      .map((o) => {
        const banner = o.banner!;
        return {
          _id: String(o._id),
          slug: o.slug,
          placement: banner.placement,
          image: banner.image || o.image,
          title: filled(banner.title as never) ?? o.name,
          description: filled(banner.description as never) ?? o.description,
          buttonLabel: filled(banner.buttonLabel as never),
          link: banner.link || `/offers/${o.slug}`,
        };
      });
  }

  /** One offer with every item a shopper may pick for each slot. */
  async getPublic(slug: string) {
    const offer = await this.offerModel.findOne({ slug }).lean().exec();
    if (!offer) throw new NotFoundException('Offer not found');
    const rules = rulesOf(offer as unknown as Offer);
    const availability = offerAvailability(rules);

    // Every product any slot could take, read once.
    const productIds = new Set<string>();
    const categoryIds = new Set<string>();
    const subCategoryIds = new Set<string>();
    for (const slot of rules.slots) {
      slot.products.forEach((id) => productIds.add(id));
      slot.variants.forEach((v) => productIds.add(v.product));
      slot.categories.forEach((id) => categoryIds.add(id));
      slot.subCategories.forEach((id) => subCategoryIds.add(id));
    }
    const or: Record<string, unknown>[] = [];
    if (productIds.size) or.push({ _id: { $in: [...productIds].map((id) => new Types.ObjectId(id)) } });
    if (categoryIds.size) or.push({ category: { $in: [...categoryIds].map((id) => new Types.ObjectId(id)) } });
    if (subCategoryIds.size) or.push({ subCategory: { $in: [...subCategoryIds].map((id) => new Types.ObjectId(id)) } });

    const products = or.length
      ? await this.productModel
          .find({ isActive: true, $or: or })
          .select('name slug images price variants stock trackStock allowBackorder category subCategory order')
          .sort({ order: 1, createdAt: -1 })
          .limit(1000)
          .lean()
          .exec()
      : [];

    const takesStock = this.modules?.includes(StoreModule.INVENTORY) ?? true;
    const slots = rules.slots.map((slot, index) => {
      const choices: OfferChoice[] = [];
      for (const p of products) {
        const base = {
          productId: idStr(p._id),
          categoryId: p.category ? idStr(p.category) : undefined,
          subCategoryId: p.subCategory ? idStr(p.subCategory) : undefined,
        };
        // Boxes are never pre-ordered: only what's on the shelf can go in.
        const limited = takesStock && p.trackStock && !p.allowBackorder;
        const variants = (p.variants ?? [])
          .filter((v) => allowedInSlot(slot, { ...base, variantId: idStr(v._id) }))
          .filter((v) => (v.price ?? p.price) != null)
          .map((v) => ({
            _id: idStr(v._id),
            label: v.label,
            price: v.price ?? p.price,
            available: limited ? Math.max(v.stock ?? 0, 0) : null,
            surcharge: surchargeOf(rules, { ...base, variantId: idStr(v._id) }),
          }));
        if (p.variants?.length) {
          if (!variants.length) continue;
        } else if (!allowedInSlot(slot, base) || p.price == null) {
          continue;
        }
        choices.push({
          productId: base.productId,
          name: p.name,
          slug: p.slug,
          image: p.images?.[0],
          price: p.price,
          available: p.variants?.length ? null : limited ? Math.max(p.stock ?? 0, 0) : null,
          surcharge: surchargeOf(rules, base),
          variants,
        });
      }
      const s = offer.slots[index];
      return {
        index,
        title: s.title,
        quantity: s.quantity,
        allowDuplicates: s.allowDuplicates !== false,
        choices,
      };
    });

    return { ...this.publicSummary(offer as unknown as Offer), availability, slots };
  }

  private publicSummary(o: Offer) {
    return {
      _id: idStr(o._id),
      name: o.name,
      description: o.description,
      image: o.image,
      slug: o.slug,
      pricingType: o.pricingType,
      value: o.value,
      allowCoupons: o.allowCoupons,
      size: boxSize(rulesOf(o)),
      expiresAt: o.expiresAt,
    };
  }

  // ── Orders ────────────────────────────────────────────────────────────────

  /** The offers a basket names, by id. Unknown ids are simply missing. */
  async findMany(ids: string[]): Promise<Map<string, Offer>> {
    const valid = ids.filter((id) => Types.ObjectId.isValid(id));
    if (!valid.length) return new Map();
    const offers = await this.offerModel.find({ _id: { $in: valid } }).exec();
    return new Map(offers.map((o) => [idStr(o._id), o]));
  }

  /**
   * Takes `count` boxes off the offer's limit. The condition is the guard:
   * two checkouts racing for the last box can't both get it.
   */
  async claim(offerId: Types.ObjectId, count: number, session: ClientSession): Promise<boolean> {
    const result = await this.offerModel
      .updateOne(
        {
          _id: offerId,
          $or: [
            { usageLimit: null },
            { usageLimit: { $exists: false } },
            { $expr: { $lte: [{ $add: ['$usedCount', count] }, '$usageLimit'] } },
          ],
        },
        { $inc: { usedCount: count } },
        { session },
      )
      .exec();
    return result.modifiedCount === 1;
  }

  /** Gives boxes back to the limit — their order was cancelled. */
  async release(offerId: Types.ObjectId, count: number, session: ClientSession): Promise<void> {
    await this.offerModel
      .updateOne({ _id: offerId, usedCount: { $gte: count } }, { $inc: { usedCount: -count } }, { session })
      .exec();
  }

  // ── Admin ─────────────────────────────────────────────────────────────────

  async findAll(): Promise<Offer[]> {
    return this.offerModel.find().sort({ order: 1, createdAt: -1 }).exec();
  }

  async findOne(id: string): Promise<Offer> {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Offer not found');
    const offer = await this.offerModel.findById(id).exec();
    if (!offer) throw new NotFoundException('Offer not found');
    return offer;
  }

  async create(dto: CreateOfferDto): Promise<Offer> {
    const { homeStyle, ...clean } = sanitizeDeep(dto);
    this.assertValue(clean.pricingType, clean.value, clean.surcharges);
    const slug = clean.slug || (await this.slugFrom(clean.name));
    await this.assertSlugFree(slug);
    // A new box shown as a banner starts with one filled from the box at the default place.
    const banner = homeStyle === OfferHomeStyle.BANNER ? { enabled: true, placement: OfferBannerPlacement.AFTER_OFFERS } : undefined;
    return this.offerModel.create({ ...clean, slug, ...(banner ? { banner } : {}) } as Record<string, unknown>);
  }

  async update(id: string, dto: UpdateOfferDto): Promise<Offer> {
    const existing = await this.findOne(id);
    const { homeStyle, ...clean } = sanitizeDeep(dto);
    this.assertValue(clean.pricingType ?? existing.pricingType, clean.value ?? existing.value, clean.surcharges);
    if (clean.slug === '') clean.slug = await this.slugFrom(clean.name ?? existing.name, id);
    if (clean.slug) await this.assertSlugFree(clean.slug, id);

    // Nulls clear an optional limit or date.
    const set: Record<string, unknown> = {};
    const unset: Record<string, 1> = {};
    for (const [key, value] of Object.entries(clean)) {
      if (value === null) unset[key] = 1;
      else if (value !== undefined) set[key] = value;
    }
    if (homeStyle) {
      set['banner.enabled'] = homeStyle === OfferHomeStyle.BANNER;
      if (!existing.banner?.placement) set['banner.placement'] = OfferBannerPlacement.AFTER_OFFERS;
    }
    // `usedCount` isn't in the DTO, so an edit never resets what was sold.
    const offer = await this.offerModel
      .findByIdAndUpdate(id, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) }, { returnDocument: 'after', runValidators: true })
      .exec();
    if (!offer) throw new NotFoundException('Offer not found');
    return offer;
  }

  async setImage(id: string, file?: Express.Multer.File): Promise<Offer> {
    if (!file) throw new BadRequestException('image is required');
    const offer = await this.findOne(id);
    const path = toPublicPath(await compressImage(file));
    if (offer.image) await deleteFile(offer.image).catch(() => undefined);
    offer.image = path;
    return offer.save();
  }

  /** Sets a box's home page banner; its own picture, if it has one, is kept. */
  async setBanner(id: string, dto: OfferBannerDto): Promise<Offer> {
    const offer = await this.findOne(id);
    const clean = sanitizeDeep(dto);
    const link = clean.link?.trim();
    const banner: OfferBanner = {
      enabled: clean.enabled,
      placement: clean.placement,
      image: offer.banner?.image,
      title: clean.title,
      description: clean.description,
      buttonLabel: clean.buttonLabel,
      link: link || undefined,
    };
    offer.banner = banner;
    // Turning the banner on puts the box on the home page, as the banner.
    if (banner.enabled) offer.showOnHome = true;
    return offer.save();
  }

  /** Gives the banner its own picture, or with no file goes back to the box's. */
  async setBannerImage(id: string, file?: Express.Multer.File): Promise<Offer> {
    const offer = await this.findOne(id);
    if (!offer.banner) throw new BadRequestException('Save the banner before giving it a picture');
    const old = offer.banner.image;
    offer.banner.image = file ? toPublicPath(await compressImage(file, { maxWidth: 1600 })) : undefined;
    offer.markModified('banner');
    const saved = await offer.save();
    if (old) await deleteFile(old).catch(() => undefined);
    return saved;
  }

  /** Orders keep their own copy of what a box was, so deleting one rewrites no history. */
  async remove(id: string): Promise<Offer> {
    const offer = await this.offerModel.findByIdAndDelete(id).exec();
    if (!offer) throw new NotFoundException('Offer not found');
    if (offer.image) await deleteFile(offer.image).catch(() => undefined);
    if (offer.banner?.image) await deleteFile(offer.banner.image).catch(() => undefined);
    return offer;
  }

  /** Money must be whole piastres; a percentage may carry up to 4 decimals. */
  private assertValue(type: OfferPricingType | undefined, value: number | undefined, surcharges?: { amount: number }[]) {
    try {
      if (value != null) {
        if (type === OfferPricingType.PERCENTAGE) parseDecimal(value, 4, 'percentage');
        else parseMoney(value);
      }
    } catch (error) {
      if (error instanceof MoneyError) throw new BadRequestException([`value: ${error.message}`]);
      throw error;
    }
    try {
      surcharges?.forEach((s) => parseMoney(s.amount));
    } catch (error) {
      if (error instanceof MoneyError) throw new BadRequestException([`surcharges: ${error.message}`]);
      throw error;
    }
  }

  private async slugFrom(name: { en?: string; ar?: string; es?: string } | undefined, exceptId?: string): Promise<string> {
    const base = buildSlug(name?.en || name?.es || '') || 'offer';
    let slug = base;
    for (let n = 2; await this.offerModel.exists({ slug, ...(exceptId ? { _id: { $ne: exceptId } } : {}) }); n++) {
      slug = `${base}-${n}`;
    }
    return slug;
  }

  private async assertSlugFree(slug: string, exceptId?: string): Promise<void> {
    const existing = await this.offerModel.findOne({ slug }).select('_id').lean().exec();
    if (existing && idStr(existing._id) !== exceptId) {
      throw new ConflictException(`slug "${slug}" is already used by another offer.`);
    }
  }
}
