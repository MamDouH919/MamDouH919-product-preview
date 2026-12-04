import {
    Injectable,
    Logger,
    NotFoundException,
    OnModuleDestroy,
    OnModuleInit,
    ServiceUnavailableException,
} from '@nestjs/common';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import mongoose, { Connection } from 'mongoose';
import { tenantSchemas } from '../tenant/tenant-schemas';
import { supportsTransactions } from '../tenant/with-transaction';
import { TenantRecord, TenantRegistry } from '../tenant/tenant-registry';
import { DEFAULT_PLAN, PLAN_MODULES, StoreModule, StorePlan } from '../tenant/store-plan';
import type { StoreInfo } from '../tenant/store-info';
import { DEFAULT_PRIMARY_COLOR, type StoreSeo } from '../tenant/store-seo';
import { resolveStoreLanguages, StoreLanguages } from '../tenant/store-languages';

/** How often each instance re-reads the registry, so edits made on another instance arrive. */
const REGISTRY_REFRESH_MS = 30_000;
/** Grace period before closing a connection a registry edit replaced, for requests still using it. */
const CONNECTION_DRAIN_MS = 30_000;

/** Per-tenant configuration, keyed by hostname in config.json / TENANT_MAP. */
export interface TenantConfig {
    /** Mongo connection string for this tenant's database. */
    mongoUri: string;
    /** Public frontend origin, e.g. "https://ranoshka.com". Used for CORS and
     *  for building links in emails (password reset, etc.). */
    frontendUrl: string;
    /** More frontend origins of the same store (e.g. the www. twin). Allowed by CORS only. */
    extraFrontendUrls?: string[];
    /**
     * Set on a second host for the same store (e.g. "www.example.com" with
     * aliasOf "example.com"). It must use the same database as that host.
     * Without it two hosts on one database are refused, because jobs that
     * visit each store would visit that one twice.
     */
    aliasOf?: string;
    /** Left out means DEFAULT_PLAN. An alias always follows its primary host's plan. */
    plan?: StorePlan;
    /**
     * The languages the storefront is published in, and the one "/" opens in.
     * Left out means DEFAULT_LANGUAGES / DEFAULT_LANGUAGE. An alias always
     * follows its primary host's.
     */
    languages?: string[];
    defaultLanguage?: string;
    /** How many warehouses the store may keep. Left out means DEFAULT_MAX_WAREHOUSES. */
    maxWarehouses?: number;
    /** The paid staff-accounts add-on (StoreModule.TEAM). Left out means off. An alias follows its primary host. */
    team?: boolean;
    /** The online-payments add-on (StoreModule.ONLINE_PAYMENTS). Left out means off. An alias follows its primary host. */
    onlinePayments?: boolean;
    /** The site's and dashboard's main colour, "#rrggbb". Left out means DEFAULT_PRIMARY_COLOR. An alias follows its primary host. */
    primaryColor?: string;
    /** The store's currency label. An alias follows its primary host. */
    siteInfo?: StoreInfo;
    /** Search and sharing data for the storefront. An alias follows its primary host. */
    seo?: StoreSeo;
}

/** Stores the platform hasn't given a warehouse allowance keep the one main warehouse. */
export const DEFAULT_MAX_WAREHOUSES = 1;

/**
 * Which database a URI points at, for spotting two hosts that share one:
 * the server list (sorted, lower-case) plus the database name. Only catches
 * identical spellings — "localhost" and "127.0.0.1" read as different.
 */
export function databaseKey(mongoUri: string): string {
    const match = /^mongodb(\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)(?:\/([^?]*))?/i.exec(mongoUri.trim());
    if (!match) throw new Error(`Not a MongoDB connection string: ${mongoUri.slice(0, 20)}…`);
    const [, srv, hosts, db] = match;
    const servers = hosts.toLowerCase().split(',').sort().join(',');
    return `${srv ? 'srv:' : ''}${servers}/${decodeURIComponent(db || 'test')}`;
}

/**
 * Refuses a tenant map in which two stores would share a database, or an
 * alias points at a host that isn't there, uses another database, or is
 * itself an alias. Thrown at boot, so a bad map never serves a request.
 */
export function validateTenantMap(map: Record<string, TenantConfig>): void {
    const owners = new Map<string, string>();
    for (const [host, cfg] of Object.entries(map)) {
        if (cfg.aliasOf !== undefined) {
            const target = Object.prototype.hasOwnProperty.call(map, cfg.aliasOf) ? map[cfg.aliasOf] : undefined;
            if (!target) throw new Error(`Tenant map: ${host} is an alias of unknown host ${cfg.aliasOf}`);
            if (target.aliasOf !== undefined) throw new Error(`Tenant map: ${host} is an alias of an alias (${cfg.aliasOf})`);
            if (databaseKey(target.mongoUri) !== databaseKey(cfg.mongoUri)) {
                throw new Error(`Tenant map: ${host} is an alias of ${cfg.aliasOf} but uses a different database`);
            }
            continue;
        }
        resolveStoreLanguages(host, cfg.languages, cfg.defaultLanguage);
        const key = databaseKey(cfg.mongoUri);
        const owner = owners.get(key);
        if (owner) {
            throw new Error(
                `Tenant map: ${owner} and ${host} use the same database. ` +
                    `Give each store its own database, or mark one with "aliasOf".`,
            );
        }
        owners.set(key, host);
    }
}

/**
 * The live map: every enabled store, plus the aliases of enabled stores.
 * Validation runs on the whole registry first, disabled stores included.
 */
export function liveTenantMap(records: TenantRecord[]): Record<string, TenantConfig> {
    const all: Record<string, TenantConfig> = {};
    for (const { host, mongoUri, frontendUrl, extraFrontendUrls, aliasOf, plan, languages, defaultLanguage, maxWarehouses, team, onlinePayments, primaryColor, siteInfo, seo } of records) {
        all[host] = {
            mongoUri,
            frontendUrl,
            ...(extraFrontendUrls?.length ? { extraFrontendUrls } : {}),
            plan,
            ...(maxWarehouses ? { maxWarehouses } : {}),
            ...(team ? { team } : {}),
            ...(onlinePayments ? { onlinePayments } : {}),
            ...(primaryColor ? { primaryColor } : {}),
            ...(siteInfo ? { siteInfo } : {}),
            ...(seo ? { seo } : {}),
            ...(languages?.length ? { languages } : {}),
            ...(defaultLanguage ? { defaultLanguage } : {}),
            ...(aliasOf ? { aliasOf } : {}),
        };
    }
    validateTenantMap(all);
    const disabled = new Set(records.filter((r) => r.disabled).map((r) => r.host));
    return Object.fromEntries(
        Object.entries(all).filter(([host, cfg]) => !disabled.has(host) && !(cfg.aliasOf && disabled.has(cfg.aliasOf))),
    );
}

@Injectable()
export class TenantConnectionService implements OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger(TenantConnectionService.name);
    private connections = new Map<string, Connection>();
    private tenantMap: Record<string, TenantConfig> | null = null;
    private registry: TenantRegistry | null = null;
    private refreshTimer?: NodeJS.Timeout;

    /**
     * With PLATFORM_MONGO_URL set, the tenant map lives in that database and is
     * managed from the platform dashboard. An empty registry is filled once from
     * TENANT_MAP / config.json, which are ignored from then on.
     */
    async onModuleInit(): Promise<void> {
        const uri = process.env.PLATFORM_MONGO_URL;
        if (!uri) return;

        this.registry = await TenantRegistry.open(uri);
        if (await this.registry.isEmpty()) {
            const legacy = this.loadStaticMap();
            if (Object.keys(legacy).length) {
                await this.registry.importMap(legacy);
                this.logger.log(`Imported ${Object.keys(legacy).length} tenant(s) into the platform registry.`);
            }
        }
        await this.reload();
        this.refreshTimer = setInterval(() => {
            this.reload().catch((err) => this.logger.error(`Tenant registry refresh failed: ${err.message}`));
        }, REGISTRY_REFRESH_MS).unref();
    }

    async onModuleDestroy(): Promise<void> {
        clearInterval(this.refreshTimer);
        await this.registry?.close();
    }

    /** The platform registry when configured, else null; for callers that must never fail (error logging). */
    findRegistry(): TenantRegistry | null {
        return this.registry;
    }

    /** The platform registry, or 503 when this deployment still uses TENANT_MAP / config.json. */
    getRegistry(): TenantRegistry {
        if (!this.registry) {
            throw new ServiceUnavailableException(
                'Tenant registry is not configured. Set PLATFORM_MONGO_URL to manage tenants from the dashboard.',
            );
        }
        return this.registry;
    }

    /** Re-reads the registry into the live map and retires connections whose store changed. */
    async reload(): Promise<void> {
        const next = liveTenantMap(await this.getRegistry().list());
        for (const [host, connection] of this.connections) {
            if (next[host]?.mongoUri === this.tenantMap?.[host]?.mongoUri) continue;
            this.connections.delete(host);
            setTimeout(() => void connection.close(), CONNECTION_DRAIN_MS).unref();
        }
        this.tenantMap = next;
    }

    /** Whether this instance holds an open connection to the host's database. */
    isConnected(host: string): boolean {
        return this.connections.get(host)?.readyState === 1;
    }

    private loadTenantMap(): Record<string, TenantConfig> {
        if (this.tenantMap) return this.tenantMap;
        const map = this.loadStaticMap();
        if (Object.keys(map).length) this.tenantMap = map;
        return map;
    }

    /** TENANT_MAP, else src/config.json, else empty. */
    private loadStaticMap(): Record<string, TenantConfig> {
        // Prefer the env var so production connection strings (with credentials)
        // are never committed to source control. Fall back to the local file for
        // development only.
        const fromEnv = process.env.TENANT_MAP;
        if (fromEnv) {
            const map = JSON.parse(fromEnv);
            validateTenantMap(map);
            return map;
        }

        const configPath = join(process.cwd(), 'src', 'config.json');
        if (!existsSync(configPath)) {
            // No tenants configured yet (e.g. a fresh server before
            // `npm run add-tenant` has run). Don't crash the whole app at boot
            // or every request — return an empty map (so the app starts and CORS
            // builds) and let per-request lookups 404. Not cached, so it's picked
            // up automatically once the file is created.
            this.logger.warn(
                `No TENANT_MAP env var and no ${configPath} found. ` +
                'No tenants are configured yet.',
            );
            return {};
        }

        const map = JSON.parse(readFileSync(configPath, 'utf-8'));
        validateTenantMap(map);
        return map;
    }

    /** Returns the tenant config for a host, or throws 404 if unknown. */
    getTenantConfig(host: string): TenantConfig {
        const tenantMap = this.loadTenantMap();

        // `host` comes from the client-controlled Host header. Use an own-property
        // check so inherited keys ("constructor", "__proto__", "toString", ...)
        // can't resolve to something unexpected.
        if (!Object.prototype.hasOwnProperty.call(tenantMap, host)) {
            throw new NotFoundException('Unknown tenant');
        }

        return tenantMap[host];
    }

    /**
     * The store's plan; an alias answers with its primary host's. An unknown
     * host gets DEFAULT_PLAN — it has no database, so its request fails anyway.
     */
    getPlan(host: string): StorePlan {
        const tenantMap = this.loadTenantMap();
        const own = Object.prototype.hasOwnProperty.call(tenantMap, host) ? tenantMap[host] : undefined;
        const primary = own?.aliasOf !== undefined ? tenantMap[own.aliasOf] : own;
        return primary?.plan ?? DEFAULT_PLAN;
    }

    /** A store's own host: an alias answers with the primary it is a second name for. */
    primaryHost(host: string): string {
        const tenantMap = this.loadTenantMap();
        const own = Object.prototype.hasOwnProperty.call(tenantMap, host) ? tenantMap[host] : undefined;
        return own?.aliasOf ?? host;
    }

    /**
     * The languages the store's site is published in; an alias answers with
     * its primary host's. An unknown host gets the defaults.
     */
    getLanguages(host: string): StoreLanguages {
        const tenantMap = this.loadTenantMap();
        const own = Object.prototype.hasOwnProperty.call(tenantMap, host) ? tenantMap[host] : undefined;
        const primary = own?.aliasOf !== undefined ? tenantMap[own.aliasOf] : own;
        return resolveStoreLanguages(host, primary?.languages, primary?.defaultLanguage);
    }

    /** The store's search and sharing data; an alias answers with its primary host's. */
    getSeo(host: string): StoreSeo {
        const tenantMap = this.loadTenantMap();
        const own = Object.prototype.hasOwnProperty.call(tenantMap, host) ? tenantMap[host] : undefined;
        const primary = own?.aliasOf !== undefined ? tenantMap[own.aliasOf] : own;
        return primary?.seo ?? {};
    }

    /** The store's currency label; an alias answers with its primary host's. */
    getStoreInfo(host: string): StoreInfo {
        const tenantMap = this.loadTenantMap();
        const own = Object.prototype.hasOwnProperty.call(tenantMap, host) ? tenantMap[host] : undefined;
        const primary = own?.aliasOf !== undefined ? tenantMap[own.aliasOf] : own;
        const currency = primary?.siteInfo?.currency;
        return currency ? { currency } : {};
    }

    /** The logo and colour of the store's site and dashboard; an alias answers with its primary host's. */
    getBranding(host: string): { logo?: string; primaryColor: string } {
        const tenantMap = this.loadTenantMap();
        const own = Object.prototype.hasOwnProperty.call(tenantMap, host) ? tenantMap[host] : undefined;
        const primary = own?.aliasOf !== undefined ? tenantMap[own.aliasOf] : own;
        return { logo: primary?.seo?.logo, primaryColor: primary?.primaryColor ?? DEFAULT_PRIMARY_COLOR };
    }

    /** How many warehouses the store may keep; an alias answers with its primary host's. */
    getMaxWarehouses(host: string): number {
        const tenantMap = this.loadTenantMap();
        const own = Object.prototype.hasOwnProperty.call(tenantMap, host) ? tenantMap[host] : undefined;
        const primary = own?.aliasOf !== undefined ? tenantMap[own.aliasOf] : own;
        return primary?.maxWarehouses ?? DEFAULT_MAX_WAREHOUSES;
    }

    /** What the plan includes, plus the paid staff add-on when the platform has switched it on. */
    getModules(host: string): readonly StoreModule[] {
        const tenantMap = this.loadTenantMap();
        const own = Object.prototype.hasOwnProperty.call(tenantMap, host) ? tenantMap[host] : undefined;
        const primary = own?.aliasOf !== undefined ? tenantMap[own.aliasOf] : own;
        const planModules = PLAN_MODULES[this.getPlan(host)];
        const addOns = [
            ...(primary?.team ? [StoreModule.TEAM] : []),
            // Online payments settle orders, so a store without orders has nothing to charge for.
            ...(primary?.onlinePayments && planModules.includes(StoreModule.ORDERS) ? [StoreModule.ONLINE_PAYMENTS] : []),
        ];
        return addOns.length ? [...planModules, ...addOns] : planModules;
    }

    hasModule(host: string, module: StoreModule): boolean {
        return this.getModules(host).includes(module);
    }

    /** Resolves a host to its frontend origin, or undefined if unknown. */
    getFrontendUrl(host: string): string | undefined {
        const tenantMap = this.loadTenantMap();
        return Object.prototype.hasOwnProperty.call(tenantMap, host)
            ? tenantMap[host].frontendUrl
            : undefined;
    }

    /**
     * The store a storefront hostname belongs to, by its registered frontend
     * URLs. `canonicalHost` is set when the hostname is only the www. twin (or
     * the bare twin) of the store's main address.
     */
    findStorefront(hostname: string): { host: string; canonicalHost: string | null } | null {
        const stores = Object.entries(this.loadTenantMap());
        const hostOf = (url: string) => (URL.canParse(url) ? new URL(url).hostname : undefined);
        // A store's main address wins over another's extra one.
        const match =
            stores.find(([, cfg]) => cfg.aliasOf === undefined && hostOf(cfg.frontendUrl) === hostname) ??
            stores.find(([, cfg]) => [cfg.frontendUrl, ...(cfg.extraFrontendUrls ?? [])].some((u) => hostOf(u) === hostname));
        if (!match) return null;

        const host = match[1].aliasOf ?? match[0];
        const main = hostOf(this.getTenantConfig(host).frontendUrl);
        const twins = main !== undefined && (main === `www.${hostname}` || hostname === `www.${main}`);
        return { host, canonicalHost: twins ? main : null };
    }

    /** Every tenant's frontend origin — used to build the CORS allowlist. */
    getAllowedOrigins(): string[] {
        const tenantMap = this.loadTenantMap();
        return Object.values(tenantMap)
            .flatMap((cfg) => [cfg.frontendUrl, ...(cfg.extraFrontendUrls ?? [])])
            .map((url) => url?.replace(/\/+$/, ''))
            .filter((url): url is string => Boolean(url));
    }

    /** Every configured tenant host, aliases included. */
    getHosts(): string[] {
        return Object.keys(this.loadTenantMap());
    }

    /**
     * One host per store — aliases left out — for background jobs that visit
     * each store. Iterating every host would run a job twice for a store
     * reachable under two names.
     */
    getStoreHosts(): string[] {
        return Object.entries(this.loadTenantMap())
            .filter(([, cfg]) => cfg.aliasOf === undefined)
            .map(([host]) => host);
    }

    async getConnection(host: string): Promise<Connection> {
        if (this.connections.has(host)) {
            return this.connections.get(host)!;
        }

        const { mongoUri } = this.getTenantConfig(host);

        const connection = await mongoose
            .createConnection(mongoUri)
            .asPromise();

        // Register every model on this connection so cross-model
        // `.populate()` calls can always resolve referenced schemas.
        for (const { name, schema } of tenantSchemas) {
            connection.model(name, schema);
        }

        this.connections.set(host, connection);

        // Finance writes run as transactions and refuse a database that can't;
        // say so once, at connect, rather than at the first refused write.
        if (!(await supportsTransactions(connection))) {
            this.logger.warn(
                `${host}: database is not a replica set member, so transactions are unavailable. ` +
                    'See README → "MongoDB replica set".',
            );
        }

        return connection;
    }
}
