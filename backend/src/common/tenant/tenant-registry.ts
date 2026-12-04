import mongoose, { Connection, Model, Schema } from 'mongoose';
import { decryptSecret, encryptSecret } from '../helpers/secret-box';
import type { TenantConfig } from '../helpers/dynamic-connection';
import { DEFAULT_PLAN, StorePlan } from './store-plan';
import type { StoreInfo } from './store-info';
import type { StoreSeo } from './store-seo';
import { ErrorLogStore } from './error-log-store';
import { PriceChangeStore } from './price-change-store';

/** One store as the platform dashboard sees it. `mongoUri` is plain text here. */
export interface TenantRecord extends TenantConfig {
  host: string;
  /** A disabled store answers 404 everywhere, as if it weren't registered. */
  disabled: boolean;
  plan: StorePlan;
  createdAt?: Date;
  updatedAt?: Date;
}

interface StoredTenant {
  host: string;
  /** Encrypted with secret-box: connection strings carry database credentials. */
  mongoUri: string;
  frontendUrl: string;
  extraFrontendUrls?: string[];
  aliasOf?: string;
  disabled: boolean;
  /** Missing on stores registered before plans existed; read as DEFAULT_PLAN. */
  plan?: StorePlan;
  /** Missing on stores registered before languages were set here; read as the defaults. */
  languages?: string[];
  defaultLanguage?: string;
  /** Missing on stores registered before warehouses; read as DEFAULT_MAX_WAREHOUSES. */
  maxWarehouses?: number;
  /** The paid staff-accounts add-on; missing reads as off. */
  team?: boolean;
  /** The online-payments add-on; missing reads as off. */
  onlinePayments?: boolean;
  /** Missing reads as DEFAULT_PRIMARY_COLOR. */
  primaryColor?: string;
  siteInfo?: StoreInfo;
  seo?: StoreSeo;
  createdAt: Date;
  updatedAt: Date;
}

const StoredTenantSchema = new Schema<StoredTenant>(
  {
    host: { type: String, required: true, unique: true },
    mongoUri: { type: String, required: true },
    frontendUrl: { type: String, required: true },
    extraFrontendUrls: { type: [String], default: undefined },
    aliasOf: { type: String },
    disabled: { type: Boolean, default: false },
    plan: { type: String, enum: Object.values(StorePlan), default: DEFAULT_PLAN },
    // No defaults: an unset value keeps following DEFAULT_LANGUAGES / DEFAULT_LANGUAGE.
    languages: { type: [String], default: undefined },
    defaultLanguage: { type: String },
    maxWarehouses: { type: Number, min: 1 },
    team: { type: Boolean },
    onlinePayments: { type: Boolean },
    primaryColor: { type: String },
    siteInfo: { type: Schema.Types.Mixed },
    seo: { type: Schema.Types.Mixed },
  },
  { timestamps: true, collection: 'tenants' },
);

/**
 * The tenant map kept in its own database (PLATFORM_MONGO_URL), so stores can
 * be added and changed from the platform dashboard without a redeploy. It
 * holds no store data — only which host goes to which database.
 */
export class TenantRegistry {
  private constructor(
    readonly uri: string,
    private readonly connection: Connection,
    private readonly model: Model<StoredTenant>,
    readonly errors: ErrorLogStore,
    readonly priceChanges: PriceChangeStore,
  ) {}

  static async open(uri: string): Promise<TenantRegistry> {
    const connection = await mongoose.createConnection(uri).asPromise();
    const model = connection.model<StoredTenant>('PlatformTenant', StoredTenantSchema);
    await model.init();
    const errors = new ErrorLogStore(connection);
    await errors.init();
    const priceChanges = new PriceChangeStore(connection);
    await priceChanges.init();
    return new TenantRegistry(uri, connection, model, errors, priceChanges);
  }

  async list(): Promise<TenantRecord[]> {
    const docs = await this.model.find().sort({ host: 1 }).lean();
    return docs.map((doc) => ({
      host: doc.host,
      mongoUri: decryptSecret(doc.mongoUri),
      frontendUrl: doc.frontendUrl,
      ...(doc.extraFrontendUrls?.length ? { extraFrontendUrls: [...doc.extraFrontendUrls] } : {}),
      ...(doc.aliasOf ? { aliasOf: doc.aliasOf } : {}),
      disabled: Boolean(doc.disabled),
      plan: doc.plan ?? DEFAULT_PLAN,
      ...(doc.languages?.length ? { languages: [...doc.languages] } : {}),
      ...(doc.defaultLanguage ? { defaultLanguage: doc.defaultLanguage } : {}),
      ...(doc.maxWarehouses ? { maxWarehouses: doc.maxWarehouses } : {}),
      ...(doc.team ? { team: true } : {}),
      ...(doc.onlinePayments ? { onlinePayments: true } : {}),
      ...(doc.primaryColor ? { primaryColor: doc.primaryColor } : {}),
      ...(doc.siteInfo ? { siteInfo: doc.siteInfo } : {}),
      ...(doc.seo ? { seo: doc.seo } : {}),
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    }));
  }

  async isEmpty(): Promise<boolean> {
    return (await this.model.estimatedDocumentCount()) === 0;
  }

  async create(record: Omit<TenantRecord, 'createdAt' | 'updatedAt'>): Promise<void> {
    await this.model.create({ ...record, mongoUri: encryptSecret(record.mongoUri) });
  }

  /** Writes the whole record but its `seo` (see setSeo); `aliasOf` left out clears it. */
  async replace(record: Omit<TenantRecord, 'createdAt' | 'updatedAt'>): Promise<void> {
    // An edit made from an older copy must not undo an SEO change.
    const { aliasOf, extraFrontendUrls, seo: _seo, ...rest } = record;
    const $set = {
      ...rest,
      mongoUri: encryptSecret(record.mongoUri),
      ...(aliasOf ? { aliasOf } : {}),
      ...(extraFrontendUrls?.length ? { extraFrontendUrls } : {}),
    };
    const $unset = {
      ...(aliasOf ? {} : { aliasOf: 1 }),
      ...(extraFrontendUrls?.length ? {} : { extraFrontendUrls: 1 }),
    };
    await this.model.updateOne({ host: record.host }, Object.keys($unset).length ? { $set, $unset } : { $set });
  }

  /** Sets the given SEO fields and leaves the others; `undefined` clears one. */
  async setSeo(host: string, fields: Partial<StoreSeo>): Promise<void> {
    const $set: Record<string, unknown> = {};
    const $unset: Record<string, 1> = {};
    for (const [key, value] of Object.entries(fields)) {
      if (value === undefined) $unset[`seo.${key}`] = 1;
      else $set[`seo.${key}`] = value;
    }
    await this.model.updateOne(
      { host },
      { ...(Object.keys($set).length ? { $set } : {}), ...(Object.keys($unset).length ? { $unset } : {}) },
    );
  }

  async remove(host: string): Promise<void> {
    await this.model.deleteOne({ host });
  }

  /** Copies a TENANT_MAP / config.json map in — used once, into an empty registry. */
  async importMap(map: Record<string, TenantConfig>): Promise<void> {
    for (const [host, cfg] of Object.entries(map)) {
      await this.create({ host, ...cfg, plan: cfg.plan ?? DEFAULT_PLAN, disabled: false });
    }
  }

  /**
   * Claims a one-off job (e.g. "backup:shop.com:2026-11-12") for this
   * instance. True for exactly one caller across every API instance sharing
   * this registry; false when another already has it.
   */
  async claimJob(key: string): Promise<boolean> {
    try {
      await this.connection
        .collection<{ _id: string; claimedAt: Date }>('job_claims')
        .insertOne({ _id: key, claimedAt: new Date() });
      return true;
    } catch (error: any) {
      if (error?.code === 11000) return false;
      throw error;
    }
  }

  /** Gives a claim back, so a job that failed can be retried. */
  async releaseJob(key: string): Promise<void> {
    await this.connection.collection<{ _id: string }>('job_claims').deleteOne({ _id: key });
  }

  close(): Promise<void> {
    return this.connection.close();
  }
}
