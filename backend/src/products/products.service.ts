import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, PipelineStage, Types } from 'mongoose';
import { Product, totalUnits } from './schemas/product.schema';
import { DeletedProduct } from './schemas/deleted-product.schema';
import { Order } from '../orders/schemas/order.schema';
import { OrderStatus } from '../orders/enums/order-status.enum';
import { CreateProductDto, ProductVariantDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { ListProductsDto, ProductSort, SearchProductsDto } from './dto/search-products.dto';
import { compressImage, toPublicPath, deleteFile } from '../common/helpers/compress-image';
import { tenantImageStorage } from '../common/helpers/upload-storage';
import { InventoryService } from '../inventory/inventory.service';
import { MovementType } from '../inventory/enums/movement-type.enum';
import { withTransaction } from '../common/tenant/with-transaction';
import { buildSlug } from '../common/helpers/slug';
import { parseMoney } from '../common/money/money';
import { STORE_HOST, STORE_MODULES } from '../common/tenant/tenant.module';
import { StoreModule } from '../common/tenant/store-plan';
import { PriceChangeRecorder } from '../common/tenant/price-change-recorder';
import { diffProductPrices } from './price-diff';

export const productImageStorage = tenantImageStorage('products');

/** Units a new product or variant starts with, and what one of them cost. */
interface OpeningLine {
  stock: number;
  unitCost?: number;
  /** Split by warehouse; when present `stock` is their sum and they are what gets booked. */
  openingStocks?: { warehouseId: string; quantity: number }[];
}

/** The (warehouse, quantity) pieces of an opening line; no warehouse means the main one. */
function openingParts(line: OpeningLine): { warehouseId?: string; quantity: number }[] {
  const split = (line.openingStocks ?? []).filter((s) => s.quantity > 0);
  if (line.openingStocks?.length) return split;
  return line.stock > 0 ? [{ quantity: line.stock }] : [];
}

/** Total cost of one part: the unit cost times its own quantity. */
function partValue(line: OpeningLine, quantity: number): number | undefined {
  return openingValue({ ...line, stock: quantity });
}

/** Total cost of the opening units in minor units; undefined leaves them uncosted. */
function openingValue(line: OpeningLine): number | undefined {
  if (line.unitCost === undefined || line.unitCost === null) return undefined;
  try {
    return line.stock * parseMoney(String(line.unitCost));
  } catch (error) {
    throw new BadRequestException((error as Error).message);
  }
}

/**
 * What a product still holds: units on the shelf and the value the books carry
 * for them — on the product itself and on each of its variants. Nothing here
 * means it can leave the catalogue or change shape without stranding money.
 */
export function stockHeld(product: Pick<Product, 'trackStock' | 'stock' | 'stocks' | 'inventoryValueMinor' | 'variants'>) {
  if (!product.trackStock) return { units: 0, valueMinor: 0 };
  const parts = [product, ...(product.variants ?? [])];
  return {
    units: parts.reduce((t, part) => t + totalUnits(part), 0),
    valueMinor: parts.reduce((t, part) => t + (part.inventoryValueMinor ?? 0), 0),
  };
}

function totalOpening(split: { quantity: number }[] | undefined, fallback?: number): number {
  return split?.length ? split.reduce((sum, s) => sum + s.quantity, 0) : (fallback ?? 0);
}

@Injectable()
export class ProductsService {
  constructor(
    @InjectModel(Product.name) private productModel: Model<Product>,
    @InjectModel(Order.name) private orderModel: Model<Order>,
    @InjectModel(DeletedProduct.name) private deletedModel: Model<DeletedProduct>,
    private readonly inventoryService: InventoryService,
    // Where price changes are reported for the platform to follow. Optional so a service built by hand (tests, scripts) still works.
    @Optional() @Inject(STORE_HOST) private readonly storeHost?: string,
    @Optional() private readonly priceLog?: PriceChangeRecorder,
    // What the store's plan has. Stock is only guarded where the plan keeps stock books (unknown: guarded).
    @Optional() @Inject(STORE_MODULES) private readonly modules?: readonly StoreModule[],
  ) {}

  /** The stock guards apply only where there is stock to write off: a store without the inventory module has no stock take to do it with. */
  private get guardsStock(): boolean {
    return !this.modules || this.modules.includes(StoreModule.INVENTORY);
  }

  async create(
    createProductDto: CreateProductDto,
    files: Express.Multer.File[],
    userId?: string,
  ): Promise<Product> {
    if (typeof (createProductDto as any).variants === 'string') {
      try { createProductDto.variants = JSON.parse((createProductDto as any).variants); }
      catch { createProductDto.variants = []; }
    }

    const preexisting = new Set(createProductDto.images ?? []);
    if (files.length > 0) {
      const compressed = await Promise.all(
        files.map(async (f) => toPublicPath(await compressImage(f))),
      );
      createProductDto.images = [...(createProductDto.images ?? []), ...compressed];
    }

    if (!createProductDto.slug) {
      createProductDto.slug = await this.slugFromName(createProductDto.name);
    } else {
      await this.assertSlugFree(createProductDto.slug);
    }

    // Save at zero and let the ledger put the opening stock in, so the stored
    // count is always the sum of its movements — never a number that appeared
    // from nowhere.
    const opening = {
      product: {
        stock: totalOpening(createProductDto.openingStocks, createProductDto.stock),
        unitCost: createProductDto.unitCost,
        openingStocks: createProductDto.openingStocks,
      },
      variants: (createProductDto.variants ?? []).map((v) => ({
        label: v.label,
        stock: totalOpening(v.openingStocks, v.stock),
        unitCost: v.unitCost,
        openingStocks: v.openingStocks,
      })),
    };
    createProductDto.stock = 0;
    delete createProductDto.unitCost;
    delete createProductDto.openingStocks;
    createProductDto.variants = (createProductDto.variants ?? []).map(({ unitCost: _cost, openingStocks: _split, ...v }) => ({
      ...v,
      stock: 0,
    }));

    await this.assertSkusFree(createProductDto);

    // One transaction: a product whose opening stock failed must not be left
    // behind at zero, or every retry of the form adds a duplicate.
    let productId: string;
    try {
      productId = await withTransaction(this.productModel.db, async (session) => {
        const product = new this.productModel(createProductDto);
        await product.save({ session });
        await this.recordOpeningStock(product, opening.product, opening.variants, userId, session);
        return product._id!.toString();
      });
    } catch (error) {
      await Promise.all((createProductDto.images ?? []).filter((img) => !preexisting.has(img)).map(deleteFile));
      throw error;
    }

    const created = await this.findOne(productId);
    this.priceLog?.record(this.storeHost, userId, diffProductPrices(null, created.toObject(), 'product_created'));
    return created;
  }

  /** A SKU names one sellable item, so it can't repeat across products or variants. */
  private async assertSkusFree(dto: { sku?: string; variants?: { sku?: string }[] }, exceptId?: string) {
    const skus = [dto.sku, ...(dto.variants ?? []).map((v) => v.sku)].filter((s): s is string => !!s?.trim());
    if (new Set(skus).size !== skus.length) {
      throw new ConflictException('The same SKU is used twice in this product');
    }
    if (!skus.length) return;
    const clash = await this.productModel
      .findOne({
        ...(exceptId ? { _id: { $ne: exceptId } } : {}),
        $or: [{ sku: { $in: skus } }, { 'variants.sku': { $in: skus } }],
      })
      .select('name sku')
      .lean()
      .exec();
    if (clash) {
      throw new ConflictException(`SKU already used by "${clash.name?.en ?? clash.name?.ar ?? clash.name?.es ?? clash.sku}"`);
    }
  }

  async findAll(): Promise<Product[]> {
    return this.productModel
      .find()
      .populate('category', 'name slug')
      .populate('subCategory', 'name slug')
      .sort({ order: 1, createdAt: -1 })
      .exec();
  }

  /** The dashboard list: every product, active or not, one page at a time. */
  async findPage(query: ListProductsDto): Promise<{
    data: Product[];
    total: number;
    page: number;
    limit: number;
  }> {
    // Coerced here as well: the controller is handed the raw query strings.
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(query.limit) || 25));
    const filter = this.buildAdminFilter(query);
    const [data, total] = await Promise.all([
      this.productModel
        .find(filter)
        .populate('category', 'name slug')
        .populate('subCategory', 'name slug')
        .sort({ order: 1, createdAt: -1, _id: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .exec(),
      this.productModel.countDocuments(filter).exec(),
    ]);
    return { data, total, page, limit };
  }

  /** Filters for the dashboard list. Unlike the storefront search, inactive products are included. */
  private buildAdminFilter(query: ListProductsDto): Record<string, unknown> {
    const filter: Record<string, unknown> = {};
    const and: Record<string, unknown>[] = [];
    if (query.categoryId) filter.category = new Types.ObjectId(query.categoryId);
    if (query.subCategoryId) filter.subCategory = new Types.ObjectId(query.subCategoryId);
    if (query.status) filter.isActive = query.status === 'active';

    const term = query.q?.trim();
    if (term) {
      const pattern = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      and.push({
        $or: [{ 'name.en': pattern }, { 'name.ar': pattern }, { 'name.es': pattern }, { tags: pattern }, { sku: pattern }, { 'variants.sku': pattern }],
      });
    }

    // Same notion of "sellable now" as the storefront's in-stock filter.
    if (query.stock) {
      const sellable = {
        $or: [
          { $eq: ['$trackStock', false] },
          { $eq: ['$allowBackorder', true] },
          { $gt: ['$stock', 0] },
          { $gt: [{ $max: '$variants.stock' }, 0] },
        ],
      };
      and.push({ $expr: query.stock === 'in' ? sellable : { $not: [sellable] } });
    }

    const min = query.minPrice === undefined ? undefined : Number(query.minPrice);
    const max = query.maxPrice === undefined ? undefined : Number(query.maxPrice);
    if (min !== undefined || max !== undefined) {
      // What the list shows: the cheapest variant, or the product price.
      const price = { $ifNull: [{ $min: '$variants.price' }, '$price'] };
      if (min !== undefined && !Number.isNaN(min)) and.push({ $expr: { $gte: [price, min] } });
      if (max !== undefined && !Number.isNaN(max)) and.push({ $expr: { $lte: [price, max] } });
    }

    if (and.length) filter.$and = and;
    return filter;
  }

  async findActive(): Promise<Product[]> {
    return this.productModel
      .find({ isActive: true })
      .populate('category', 'name slug')
      .populate('subCategory', 'name slug')
      .sort({ order: 1, createdAt: -1 })
      .exec();
  }

  /**
   * The storefront catalogue: active products only, filtered and sorted on the
   * server, one page at a time.
   *
   * Search is a case-insensitive substring match rather than a text index —
   * Mongo's text index matches whole words and has no Arabic stemming, so
   * typing part of an Arabic name would find nothing.
   */
  async search(query: SearchProductsDto): Promise<{
    data: Product[];
    total: number;
    page: number;
    limit: number;
  }> {
    // Coerced here as well: the global ValidationPipe validates the
    // transformed DTO but hands the controller the raw query strings.
    const num = (v: unknown) => (v === undefined || v === '' ? undefined : Number(v));
    const page = num(query.page) ?? 1;
    const limit = num(query.limit) ?? 24;
    const minPrice = num(query.minPrice);
    const maxPrice = num(query.maxPrice);
    const inStock = String(query.inStock) === 'true';

    // An aggregation doesn't cast, so the ids are ObjectIds here, as stored.
    const match: Record<string, unknown> = { isActive: true };
    if (query.categoryId) match.category = new Types.ObjectId(query.categoryId);
    if (query.subCategoryId) match.subCategory = new Types.ObjectId(query.subCategoryId);

    const term = query.q?.trim();
    if (term) {
      const pattern = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      match.$or = [
        { 'name.en': pattern },
        { 'name.ar': pattern },
        { 'name.es': pattern },
        { tags: pattern },
        { sku: pattern },
        { 'variants.sku': pattern },
      ];
    }

    const derived: PipelineStage[] = [
      { $match: match },
      {
        $addFields: {
          // What the card shows: the cheapest variant, or the product price.
          effectivePrice: { $ifNull: [{ $min: '$variants.price' }, '$price'] },
          inStock: {
            $or: [
              { $eq: ['$trackStock', false] },
              { $eq: ['$allowBackorder', true] },
              { $gt: ['$stock', 0] },
              { $gt: [{ $max: '$variants.stock' }, 0] },
            ],
          },
        },
      },
    ];

    const filters: Record<string, unknown> = {};
    if (minPrice !== undefined || maxPrice !== undefined) {
      const range: Record<string, number> = {};
      if (minPrice !== undefined) range.$gte = minPrice;
      if (maxPrice !== undefined) range.$lte = maxPrice;
      filters.effectivePrice = range;
    }
    if (inStock) filters.inStock = true;
    if (Object.keys(filters).length) derived.push({ $match: filters });

    const sorts: Record<ProductSort, Record<string, 1 | -1>> = {
      [ProductSort.FEATURED]: { order: 1, createdAt: -1 },
      [ProductSort.NEWEST]: { createdAt: -1 },
      // `hasPrice` first so unpriced products sink to the end either way.
      [ProductSort.PRICE_ASC]: { hasPrice: -1, effectivePrice: 1, createdAt: -1 },
      [ProductSort.PRICE_DESC]: { hasPrice: -1, effectivePrice: -1, createdAt: -1 },
    };

    const [result] = await this.productModel
      .aggregate<{ data: Product[]; total: { count: number }[] }>([
        ...derived,
        {
          $facet: {
            data: [
              { $addFields: { hasPrice: { $ne: [{ $ifNull: ['$effectivePrice', null] }, null] } } },
              { $sort: { ...sorts[query.sort ?? ProductSort.FEATURED], _id: 1 } },
              { $skip: (page - 1) * limit },
              { $limit: limit },
              {
                $lookup: {
                  from: 'categories',
                  let: { categoryId: { $convert: { input: '$category', to: 'objectId', onError: null, onNull: null } } },
                  as: 'category',
                  pipeline: [
                    { $match: { $expr: { $eq: ['$_id', '$$categoryId'] } } },
                    { $project: { name: 1, slug: 1 } },
                  ],
                },
              },
              { $unwind: { path: '$category', preserveNullAndEmptyArrays: true } },
              { $project: { description: 0, hasPrice: 0, views: 0, whatsappClicks: 0 } },
            ],
            total: [{ $count: 'count' }],
          },
        },
      ])
      .exec();

    return { data: result.data, total: result.total[0]?.count ?? 0, page, limit };
  }

  async findByCategory(categoryId: string): Promise<Product[]> {
    return this.productModel
      .find({ category: categoryId })
      .populate('category', 'name slug')
      .populate('subCategory', 'name slug')
      .sort({ order: 1, createdAt: -1 })
      .exec();
  }

  async findBySubCategory(subCategoryId: string): Promise<Product[]> {
    return this.productModel
      .find({ subCategory: subCategoryId })
      .populate('category', 'name slug')
      .populate('subCategory', 'name slug')
      .sort({ order: 1, createdAt: -1 })
      .exec();
  }

  /**
   * Active products to show beside this one, best match first. A product
   * scores for sharing its sub-category (3), category (2), each tag (1), and
   * for being in the same orders as this one (1 per order, up to 5) — what
   * people actually bought together counts as much as catalogue placement.
   * Topped up with the newest products when the catalogue is thin.
   */
  async findRelated(id: string, limit = 8): Promise<Product[]> {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException(`Product with id ${id} not found`);
    const self = await this.productModel.findById(id).select('category subCategory tags').lean().exec();
    if (!self) throw new NotFoundException(`Product with id ${id} not found`);
    const selfId = new Types.ObjectId(id);

    const boughtWith: { _id: Types.ObjectId; count: number }[] = await this.orderModel
      .aggregate([
        { $match: { 'items.product': selfId, status: { $ne: OrderStatus.CANCELLED } } },
        { $sort: { createdAt: -1 } },
        { $limit: 500 },
        { $unwind: '$items' },
        { $match: { 'items.product': { $ne: selfId } } },
        // Once per order, however many of a line it had.
        { $group: { _id: { order: '$_id', product: '$items.product' } } },
        { $group: { _id: '$_id.product', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 20 },
      ])
      .exec();
    const coCount = new Map(boughtWith.map((row) => [String(row._id), row.count]));

    const tags = self.tags ?? [];
    const candidates = await this.productModel
      .find({
        _id: { $ne: selfId },
        isActive: true,
        $or: [
          { category: self.category },
          ...(self.subCategory ? [{ subCategory: self.subCategory }] : []),
          ...(tags.length ? [{ tags: { $in: tags } }] : []),
          ...(boughtWith.length ? [{ _id: { $in: boughtWith.map((row) => row._id) } }] : []),
        ],
      })
      .select('-description')
      .limit(200)
      .populate('category', 'name slug')
      .exec();

    // A ref is an ObjectId or, once populated, a document — compare either by id string.
    const refId = (ref: unknown) => String((ref as { _id?: unknown } | undefined)?._id ?? ref ?? '');
    const score = (p: Product) =>
      (self.subCategory && refId(p.subCategory) === refId(self.subCategory) ? 3 : 0) +
      (refId(p.category) === refId(self.category) ? 2 : 0) +
      (p.tags ?? []).filter((t) => tags.includes(t)).length +
      Math.min(coCount.get(String(p._id)) ?? 0, 5);

    const ranked = candidates
      .map((product) => ({ product, score: score(product) }))
      .sort((a, b) => b.score - a.score || a.product.order - b.product.order)
      .slice(0, limit)
      .map((row) => row.product);

    if (ranked.length < limit) {
      const fill = await this.productModel
        .find({ _id: { $nin: [selfId, ...ranked.map((p) => p._id)] }, isActive: true })
        .select('-description')
        .sort({ createdAt: -1 })
        .limit(limit - ranked.length)
        .populate('category', 'name slug')
        .exec();
      ranked.push(...fill);
    }
    return ranked;
  }

  /**
   * Active products by id, in the order asked for — the storefront's
   * "recently viewed" strip keeps ids, newest first. Unknown and hidden ids
   * are skipped rather than failing the list.
   */
  async findByIds(ids: string[]): Promise<Product[]> {
    const valid = [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id)).slice(0, 24);
    if (!valid.length) return [];
    const products = await this.productModel
      .find({ _id: { $in: valid }, isActive: true })
      .select('-description')
      .populate('category', 'name slug')
      .exec();
    const position = new Map(valid.map((id, i) => [id, i]));
    return products.sort((a, b) => position.get(String(a._id))! - position.get(String(b._id))!);
  }

  async findOne(id: string): Promise<Product> {
    const product = await this.productModel
      .findById(id)
      .populate('category', 'name slug')
      .populate('subCategory', 'name slug')
      .exec();
    if (!product) throw new NotFoundException(`Product with id ${id} not found`);
    return product;
  }

  /**
   * The product at this slug, or the one that had it before (an old link, or
   * one typed in another case: "Candy" for "candy"). The result's own `slug`
   * tells the caller when it was the latter, so it can redirect.
   */
  async findBySlug(slug: string): Promise<Product> {
    const populated = (filter: object) =>
      this.productModel.findOne(filter).populate('category', 'name slug').populate('subCategory', 'name slug').exec();
    const product =
      (await populated({ slug })) ??
      (await populated({ $or: [{ slug: slug.toLowerCase() }, { previousSlugs: { $in: [slug, slug.toLowerCase()] } }] }));
    if (!product) throw new NotFoundException(`Product "${slug}" not found`);
    return product;
  }

  async update(
    id: string,
    updateProductDto: UpdateProductDto,
    files: Express.Multer.File[],
    userId?: string,
  ): Promise<Product> {
    if (typeof (updateProductDto as any).variants === 'string') {
      try { updateProductDto.variants = JSON.parse((updateProductDto as any).variants); }
      catch { updateProductDto.variants = []; }
    }

    const existing = await this.productModel.findById(id).exec();
    if (!existing) throw new NotFoundException(`Product with id ${id} not found`);

    // Stock is ledger-owned. Editing a product must never move it, so drop the
    // product-level figure and re-attach each existing variant's real stock —
    // the incoming variants array replaces the stored one wholesale, and
    // whatever the form sent back is stale by definition.
    delete (updateProductDto as { stock?: number }).stock;
    delete (updateProductDto as { stocks?: unknown }).stocks;
    delete (updateProductDto as { unitCost?: number }).unitCost;
    // Likewise the rating, which ReviewsService derives from approved reviews.
    delete (updateProductDto as { ratingAverage?: number }).ratingAverage;
    delete (updateProductDto as { ratingCount?: number }).ratingCount;

    // Once a product has variants its stock lives on them. Units already on the product itself would be
    // left behind: not sellable, not counted, their value stranded in the books.
    if (this.guardsStock && updateProductDto.variants?.length && !existing.variants?.length) {
      const held = stockHeld(existing);
      if (held.units !== 0 || held.valueMinor !== 0) {
        throw new ConflictException(
          `This product already holds ${held.units} unit(s) of stock. Write it off with a stock take (count 0) before adding variants, then give each variant its own opening stock.`,
        );
      }
    }

    let addedVariants: ProductVariantDto[] = [];
    if (updateProductDto.variants) {
      const { merged, added } = this.mergeVariantStock(existing, updateProductDto.variants);
      updateProductDto.variants = merged.map(({ unitCost: _cost, ...v }) => v);
      addedVariants = added;
    }

    // An emptied slug field means "make one for me", same as on create.
    if (updateProductDto.slug === '') {
      updateProductDto.slug = await this.slugFromName(updateProductDto.name ?? existing.name, id);
    } else if (updateProductDto.slug && updateProductDto.slug !== existing.slug) {
      await this.assertSlugFree(updateProductDto.slug, id);
    }

    if (updateProductDto.sku !== undefined || updateProductDto.variants) {
      await this.assertSkusFree(
        { sku: updateProductDto.sku ?? existing.sku, variants: updateProductDto.variants ?? existing.variants },
        id,
      );
    }

    // `images` is the list to keep. Absent means "leave the images alone" — a
    // price-only edit must never touch them. Only this product's own paths
    // count, so a client can't get another product's files deleted.
    const current = existing.images ?? [];
    const imagesSent = updateProductDto.images !== undefined;
    const keptImages = imagesSent ? updateProductDto.images!.filter((img) => current.includes(img)) : current;
    const removedImages = current.filter((img) => !keptImages.includes(img));

    if (files.length > 0) {
      const compressed = await Promise.all(
        files.map(async (f) => toPublicPath(await compressImage(f))),
      );
      updateProductDto.images = [...keptImages, ...compressed];
    } else if (imagesSent) {
      updateProductDto.images = keptImages;
    }

    // A new slug keeps the old one, so links to it still resolve (and redirect).
    const slugChanged = !!updateProductDto.slug && updateProductDto.slug !== existing.slug;
    const previousSlugs = slugChanged
      ? [...new Set([...(existing.previousSlugs ?? []), existing.slug])].filter((s) => s !== updateProductDto.slug)
      : undefined;

    const before = existing.toObject();
    const updated = (await this.productModel
      .findByIdAndUpdate(id, previousSlugs ? { ...updateProductDto, previousSlugs } : updateProductDto, {
        returnDocument: 'after',
      })
      .populate('category', 'name slug')
      .populate('subCategory', 'name slug')
      .exec()) as Product;

    // Files go only once the product no longer points at them.
    await Promise.all(removedImages.map(deleteFile));

    this.priceLog?.record(this.storeHost, userId, diffProductPrices(before, updated.toObject(), 'product_edit'));

    // Variants added during this edit get their opening stock through the
    // ledger too. They were stored at zero above, so this is what fills them.
    if (addedVariants.length > 0) {
      await this.recordOpeningStock(
        updated,
        { stock: 0 },
        addedVariants.map((v) => ({ label: v.label, stock: totalOpening(v.openingStocks, v.stock), unitCost: v.unitCost, openingStocks: v.openingStocks })),
        userId,
      );
      return this.findOne(id);
    }

    return updated;
  }

  async incrementViews(slug: string): Promise<Product> {
    const product = await this.productModel
      .findOneAndUpdate({ slug }, { $inc: { views: 1 } }, { new: true })
      .exec();
    if (!product) throw new NotFoundException(`Product "${slug}" not found`);
    return product;
  }

  async incrementWhatsappClicks(slug: string): Promise<Product> {
    const product = await this.productModel
      .findOneAndUpdate({ slug }, { $inc: { whatsappClicks: 1 } }, { new: true })
      .exec();
    if (!product) throw new NotFoundException(`Product "${slug}" not found`);
    return product;
  }

  /**
   * A product can be deleted whatever its history — orders already finished
   * and stock movements stay, pointing at the copy kept in `DeletedProduct`.
   * The one thing that blocks it is an order still in flight (not delivered or
   * cancelled), which would otherwise be left with nothing to fulfil.
   */
  async remove(id: string, userId?: string): Promise<Product> {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException(`Product with id ${id} not found`);
    const product = await this.productModel.findById(id).exec();
    if (!product) throw new NotFoundException(`Product with id ${id} not found`);

    const open = await this.orderModel
      .exists({
        'items.product': product._id,
        status: { $nin: [OrderStatus.DELIVERED, OrderStatus.CANCELLED] },
      })
      .exec();
    if (open) {
      throw new ConflictException(
        'This product is on an order that is not finished yet, so it cannot be deleted. Finish or cancel the order first.',
      );
    }

    // Deleting would leave the units' value in the books with nothing in the catalogue to carry it.
    const held = stockHeld(product);
    if (this.guardsStock && (held.units !== 0 || held.valueMinor !== 0)) {
      throw new ConflictException(
        `This product still holds ${held.units} unit(s) of stock, so it cannot be deleted: the books would keep their value for a product that no longer exists. Sell the stock or write it off with a stock take (count 0) first, or hide the product instead.`,
      );
    }

    await this.deletedModel
      .updateOne(
        { _id: product._id },
        {
          $set: {
            snapshot: product.toObject(),
            deletedAt: new Date(),
            ...(userId && Types.ObjectId.isValid(userId) ? { deletedBy: new Types.ObjectId(userId) } : {}),
          },
        },
        { upsert: true },
      )
      .exec();
    await this.productModel.deleteOne({ _id: product._id }).exec();
    return product;
  }

  /**
   * Keeps every existing variant's stock at whatever the ledger says, ignoring
   * the value the edit form sent back — that number was read when the form
   * opened and may be minutes stale. Only brand-new variants (no `_id`) get to
   * declare stock, and even then it lands as an OPENING movement.
   */
  private mergeVariantStock(
    existing: Product,
    incoming: ProductVariantDto[],
  ): { merged: ProductVariantDto[]; added: ProductVariantDto[] } {
    // Units per warehouse and their cost belong to the ledger as much as `stock`.
    const stockById = new Map(
      (existing.variants ?? []).map((v) => [
        v._id.toString(),
        {
          stock: v.stock ?? 0,
          stocks: v.stocks ?? [],
          inventoryValueMinor: v.inventoryValueMinor,
          lastUnitCostMinor: v.lastUnitCostMinor,
        },
      ]),
    );

    const added: ProductVariantDto[] = [];
    const merged = incoming.map((variant) => {
      if (variant._id && stockById.has(variant._id)) {
        return { ...variant, ...stockById.get(variant._id) };
      }
      added.push(variant);
      return { ...variant, stock: 0 };
    });

    return { merged, added };
  }

  /**
   * Writes the OPENING movements that fill a freshly created product or
   * variant — valued, when the admin gave the unit cost, so the stock never
   * sits uncosted.
   */
  private async recordOpeningStock(
    product: Product,
    productOpening: OpeningLine,
    variants: (OpeningLine & { label: string })[],
    userId?: string,
    session?: ClientSession,
  ): Promise<void> {
    if (!product.trackStock) return;

    const productId = product._id!.toString();
    const hasVariants = (product.variants?.length ?? 0) > 0;

    if (!hasVariants) {
      for (const part of openingParts(productOpening)) {
        await this.inventoryService.adjust(
          {
            productId,
            warehouseId: part.warehouseId,
            type: MovementType.OPENING,
            quantity: part.quantity,
            reason: 'Opening stock',
          },
          userId,
          session,
          partValue(productOpening, part.quantity),
        );
      }
      return;
    }

    for (const opening of variants) {
      // Variant ids only exist after the save, so match on the label the
      // admin typed.
      const saved = product.variants.find((v) => v.label === opening.label);
      if (!saved) continue;

      for (const part of openingParts(opening)) {
        await this.inventoryService.adjust(
          {
            productId,
            variantId: saved._id.toString(),
            warehouseId: part.warehouseId,
            type: MovementType.OPENING,
            quantity: part.quantity,
            reason: 'Opening stock',
          },
          userId,
          session,
          partValue(opening, part.quantity),
        );
      }
    }
  }

  /** Arabic-only names strip down to nothing, so those fall back to "product". */
  private slugFromName(name: { en?: string; ar?: string; es?: string } | undefined, exceptId?: string): Promise<string> {
    const base = buildSlug(name?.en ?? '') || buildSlug(name?.ar ?? '') || buildSlug(name?.es ?? '') || 'product';
    return this.uniqueSlug(base, exceptId);
  }

  private async uniqueSlug(base: string, exceptId?: string): Promise<string> {
    const notSelf = exceptId ? { _id: { $ne: exceptId } } : {};
    let slug = base;
    let count = 0;
    while (await this.productModel.exists({ ...notSelf, slug })) {
      count++;
      slug = `${base}-${count}`;
    }
    return slug;
  }

  /** A slug the user typed is kept as-is, so a clash is theirs to resolve. */
  private async assertSlugFree(slug: string, exceptId?: string) {
    const notSelf = exceptId ? { _id: { $ne: exceptId } } : {};
    if (await this.productModel.exists({ ...notSelf, slug })) {
      throw new ConflictException(`Slug "${slug}" is already used by another product`);
    }
  }
}
