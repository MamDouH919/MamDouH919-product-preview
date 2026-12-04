import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import mongoose, { Connection } from 'mongoose';
import {
  DEFAULT_MAX_WAREHOUSES,
  databaseKey,
  liveTenantMap,
  TenantConnectionService,
} from '../common/helpers/dynamic-connection';
import { DEFAULT_PRIMARY_COLOR } from '../common/tenant/store-seo';
import type { StoreInfo } from '../common/tenant/store-info';
import { TenantRecord } from '../common/tenant/tenant-registry';
import { DEFAULT_PLAN, StorePlan } from '../common/tenant/store-plan';
import { resolveStoreLanguages, type StoreLanguage } from '../common/tenant/store-languages';
import { seedTenant } from '../common/tenant/seed-tenant';
import { supportsTransactions } from '../common/tenant/with-transaction';
import { User, UserSchema } from '../auth/schemas/user.schema';
import { CreateTenantDto, SeedTenantDto, UpdateTenantDto } from './dto/tenant.dto';

/** What the dashboard is shown: the connection string never leaves the server with its credentials. */
export interface TenantView {
  host: string;
  frontendUrl: string;
  extraFrontendUrls: string[];
  aliasOf: string | null;
  disabled: boolean;
  /** An alias's own plan is ignored: it serves its primary host's. */
  plan: StorePlan;
  /** The storefront's languages, defaults filled in. An alias's own are ignored: it serves its primary host's. */
  languages: StoreLanguage[];
  defaultLanguage: StoreLanguage;
  /** How many warehouses the store may keep. */
  maxWarehouses: number;
  /** Whether the paid staff-accounts add-on (users and roles pages) is on. */
  team: boolean;
  /** Whether the online-payments add-on is on; the store then manages its own gateway keys. */
  onlinePayments: boolean;
  /** The main colour of its site and dashboard, the default filled in. */
  primaryColor: string;
  siteInfo: StoreInfo;
  /** The connection string with any user:password replaced by `***`. */
  database: string;
  /** Whether this API instance holds an open connection to it right now. */
  connected: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface TenantCheck {
  ok: boolean;
  latencyMs?: number;
  transactions?: boolean;
  collections?: number;
  users?: number;
  error?: string;
}

export function redactMongoUri(uri: string): string {
  return uri.replace(/^(mongodb(?:\+srv)?:\/\/)[^@/]*@/i, '$1***@');
}

/** Plain data only: empty fields would be stored as null. */
const plainInfo = (info: StoreInfo) => JSON.parse(JSON.stringify(info)) as StoreInfo;

const stripSlash = (url: string) => url.replace(/\/+$/, '');

@Injectable()
export class PlatformTenantsService {
  constructor(private tenants: TenantConnectionService) {}

  async list(): Promise<TenantView[]> {
    const records = await this.tenants.getRegistry().list();
    return records.map((record) => this.view(record));
  }

  async create(dto: CreateTenantDto): Promise<TenantView> {
    const registry = this.tenants.getRegistry();
    const records = await registry.list();
    if (records.some((r) => r.host === dto.host)) {
      throw new ConflictException(`${dto.host} is already registered`);
    }

    const record: TenantRecord = {
      host: dto.host,
      mongoUri: dto.mongoUri,
      frontendUrl: stripSlash(dto.frontendUrl),
      ...(dto.extraFrontendUrls?.length ? { extraFrontendUrls: dto.extraFrontendUrls.map(stripSlash) } : {}),
      ...(dto.aliasOf ? { aliasOf: dto.aliasOf } : {}),
      disabled: false,
      plan: dto.plan ?? DEFAULT_PLAN,
      ...(dto.languages ? { languages: dto.languages } : {}),
      ...(dto.defaultLanguage ? { defaultLanguage: dto.defaultLanguage } : {}),
      ...(dto.maxWarehouses ? { maxWarehouses: dto.maxWarehouses } : {}),
      ...(dto.team ? { team: true } : {}),
      ...(dto.onlinePayments ? { onlinePayments: true } : {}),
      ...(dto.siteInfo ? { siteInfo: plainInfo(dto.siteInfo) } : {}),
      ...(dto.primaryColor ? { primaryColor: dto.primaryColor } : {}),
    };
    this.assertValid([...records, record], registry.uri);
    this.assertFrontendFree(records, record);

    await registry.create(record);
    await this.tenants.reload();
    return this.view(record);
  }

  async update(host: string, dto: UpdateTenantDto): Promise<TenantView> {
    const registry = this.tenants.getRegistry();
    const records = await registry.list();
    const current = this.find(records, host);

    const next: TenantRecord = {
      ...current,
      mongoUri: dto.mongoUri ?? current.mongoUri,
      frontendUrl: dto.frontendUrl ? stripSlash(dto.frontendUrl) : current.frontendUrl,
      disabled: dto.disabled ?? current.disabled,
      plan: dto.plan ?? current.plan,
      languages: dto.languages ?? current.languages,
      defaultLanguage: dto.defaultLanguage ?? current.defaultLanguage,
      maxWarehouses: dto.maxWarehouses ?? current.maxWarehouses,
      team: dto.team ?? current.team,
      onlinePayments: dto.onlinePayments ?? current.onlinePayments,
      primaryColor: dto.primaryColor ?? current.primaryColor,
      siteInfo: dto.siteInfo ? plainInfo(dto.siteInfo) : current.siteInfo,
    };
    if (dto.extraFrontendUrls) next.extraFrontendUrls = dto.extraFrontendUrls.map(stripSlash);
    if (!next.extraFrontendUrls?.length) delete next.extraFrontendUrls;
    if (!next.maxWarehouses) delete next.maxWarehouses;
    if (!next.languages) delete next.languages;
    if (!next.defaultLanguage) delete next.defaultLanguage;
    if (!next.siteInfo) delete next.siteInfo;
    if (!next.primaryColor) delete next.primaryColor;
    // Orders-only and orders-with-stock stores never had books, so there is
    // nothing to start them from: they never become full.
    if ((current.plan === StorePlan.ORDERS || current.plan === StorePlan.STOCK) && next.plan === StorePlan.FULL) {
      throw new BadRequestException('A store without books cannot be moved to the full shop plan.');
    }
    if (dto.aliasOf !== undefined) {
      if (dto.aliasOf) next.aliasOf = dto.aliasOf;
      else delete next.aliasOf;
    }
    this.assertValid(
      records.map((r) => (r.host === host ? next : r)),
      registry.uri,
    );
    this.assertFrontendFree(records, next, current);

    await registry.replace(next);
    await this.tenants.reload();
    return this.view(next);
  }

  /** Unregisters the host. Its database is left untouched. */
  async remove(host: string): Promise<void> {
    const registry = this.tenants.getRegistry();
    const records = await registry.list();
    this.find(records, host);

    const aliases = records.filter((r) => r.aliasOf === host).map((r) => r.host);
    if (aliases.length) {
      throw new ConflictException(`Remove its aliases first: ${aliases.join(', ')}`);
    }

    await registry.remove(host);
    await this.tenants.reload();
  }

  /** Connects to the store's database on a throwaway connection and reports what it finds. */
  async check(host: string): Promise<TenantCheck> {
    const record = this.find(await this.tenants.getRegistry().list(), host);
    try {
      return await this.withConnection(record, async (connection) => {
        const started = Date.now();
        await connection.db!.command({ ping: 1 });
        const latencyMs = Date.now() - started;
        const [transactions, collections, users] = await Promise.all([
          supportsTransactions(connection),
          connection.db!.listCollections({}, { nameOnly: true }).toArray(),
          connection.model(User.name, UserSchema).countDocuments(),
        ]);
        return { ok: true, latencyMs, transactions, collections: collections.length, users };
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { ok: false, error: message.split(record.mongoUri).join(redactMongoUri(record.mongoUri)) };
    }
  }

  /** Creates the store's roles and admin users; existing users are left alone. */
  async seed(host: string, dto: SeedTenantDto): Promise<{ log: string[] }> {
    const record = this.find(await this.tenants.getRegistry().list(), host);
    if (dto.superAdmin && dto.superAdmin.email === dto.admin.email) {
      throw new BadRequestException('Admin and super admin need different emails');
    }
    const log = await this.withConnection(record, (connection) =>
      seedTenant(connection, { admin: dto.admin, superAdmin: dto.superAdmin }),
    );
    return { log };
  }

  private find(records: TenantRecord[], host: string): TenantRecord {
    const record = records.find((r) => r.host === host);
    if (!record) throw new NotFoundException(`${host} is not registered`);
    return record;
  }

  /** The same rules the API boots with, plus: no store may live in the registry's own database. */
  private assertValid(records: TenantRecord[], registryUri: string): void {
    try {
      liveTenantMap(records);
      const registryDb = databaseKey(registryUri);
      const clash = records.find((r) => databaseKey(r.mongoUri) === registryDb);
      if (clash) {
        throw new Error(`${clash.host} points at the platform registry's database; give the store its own database`);
      }
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : String(err));
    }
  }

  /**
   * The storefront finds its store by its domain, so a domain given to two
   * stores would open one of them on the other's data. Only newly added
   * addresses are checked; local ones share hostnames and differ by port.
   */
  private assertFrontendFree(records: TenantRecord[], record: TenantRecord, before?: TenantRecord): void {
    const domains = (r?: TenantRecord) =>
      r ? [r.frontendUrl, ...(r.extraFrontendUrls ?? [])].flatMap((u) => (URL.canParse(u) ? [new URL(u).hostname] : [])) : [];
    const primary = (r: TenantRecord) => r.aliasOf ?? r.host;
    const known = new Set(domains(before));
    for (const domain of domains(record)) {
      if (known.has(domain) || /^(localhost|127\.0\.0\.1)$|\.localhost$/.test(domain)) continue;
      const owner = records.find((r) => primary(r) !== primary(record) && r.host !== record.host && domains(r).includes(domain));
      if (owner) throw new ConflictException(`${domain} is already the website of ${owner.host}`);
    }
  }

  private async withConnection<T>(record: TenantRecord, fn: (connection: Connection) => Promise<T>): Promise<T> {
    const connection = await mongoose
      .createConnection(record.mongoUri, { serverSelectionTimeoutMS: 5_000 })
      .asPromise();
    try {
      return await fn(connection);
    } finally {
      await connection.close();
    }
  }

  private view(record: TenantRecord): TenantView {
    return {
      host: record.host,
      frontendUrl: record.frontendUrl,
      extraFrontendUrls: record.extraFrontendUrls ?? [],
      aliasOf: record.aliasOf ?? null,
      disabled: record.disabled,
      plan: record.plan,
      ...resolveStoreLanguages(record.host, record.languages, record.defaultLanguage),
      maxWarehouses: record.maxWarehouses ?? DEFAULT_MAX_WAREHOUSES,
      team: record.team ?? false,
      onlinePayments: record.onlinePayments ?? false,
      siteInfo: record.siteInfo?.currency ? { currency: record.siteInfo.currency } : {},
      primaryColor: record.primaryColor ?? DEFAULT_PRIMARY_COLOR,
      database: redactMongoUri(record.mongoUri),
      connected: this.tenants.isConnected(record.host),
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }
}
