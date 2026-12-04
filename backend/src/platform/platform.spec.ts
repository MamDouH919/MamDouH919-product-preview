import { BadRequestException, ConflictException, ExecutionContext, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import * as bcrypt from 'bcrypt';
import { startReplSet } from '../../test/helpers/replset';
import { TenantConnectionService } from '../common/helpers/dynamic-connection';
import { AuthenticationGuard } from '../guards/authentication.guard';
import { PlatformAuthGuard } from '../guards/platform-auth.guard';
import { PlatformAuthService } from './platform-auth.service';
import sharp from 'sharp';
import { rm } from 'fs/promises';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PlatformSeoService } from './platform-seo.service';
import { SaveSeoDto } from './dto/seo.dto';
import { PlatformTenantsService } from './platform-tenants.service';
import { StoreModule, StorePlan } from '../common/tenant/store-plan';

jest.setTimeout(120_000);

const env = { ...process.env };
afterAll(() => {
  process.env = env;
});

const httpContext = (request: object) =>
  ({ switchToHttp: () => ({ getRequest: () => request }) }) as unknown as ExecutionContext;
const bearer = (token: string) => ({ headers: { authorization: `Bearer ${token}` }, hostname: 'shop.example' });

describe('Platform auth', () => {
  const jwt = new JwtService({ secret: 'test-secret' });
  const auth = new PlatformAuthService(jwt);
  const guard = new PlatformAuthGuard(jwt);

  beforeAll(async () => {
    process.env.PLATFORM_ADMIN_EMAIL = 'Owner@Platform.test';
    process.env.PLATFORM_ADMIN_PASSWORD_HASH = await bcrypt.hash('correct horse', 4);
  });

  it('logs the configured admin in, case-insensitively by email', async () => {
    const { accessToken } = await auth.login({ email: 'owner@platform.test', password: 'correct horse' });
    expect(guard.canActivate(httpContext(bearer(accessToken)))).toBe(true);
  });

  it('refuses a wrong email or password', async () => {
    await expect(auth.login({ email: 'owner@platform.test', password: 'nope' })).rejects.toThrow(UnauthorizedException);
    await expect(auth.login({ email: 'other@platform.test', password: 'correct horse' })).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('turns away store tokens, and store guards turn away platform tokens', async () => {
    const storeToken = jwt.sign({ userId: 'u1', tenant: 'shop.example' });
    expect(() => guard.canActivate(httpContext(bearer(storeToken)))).toThrow(UnauthorizedException);

    const { accessToken } = await auth.login({ email: 'owner@platform.test', password: 'correct horse' });
    const storeGuard = new AuthenticationGuard(jwt, {} as TenantConnectionService);
    await expect(storeGuard.canActivate(httpContext(bearer(accessToken)))).rejects.toThrow(UnauthorizedException);
  });

  it('ends platform sessions when the admin email changes', async () => {
    const { accessToken } = await auth.login({ email: 'owner@platform.test', password: 'correct horse' });
    process.env.PLATFORM_ADMIN_EMAIL = 'new-owner@platform.test';
    expect(() => guard.canActivate(httpContext(bearer(accessToken)))).toThrow(UnauthorizedException);
    process.env.PLATFORM_ADMIN_EMAIL = 'owner@platform.test';
  });
});

describe('Tenant registry', () => {
  let replSet: MongoMemoryReplSet;
  let tenants: TenantConnectionService;
  let service: PlatformTenantsService;
  const store = (db: string) => replSet.getUri(db);

  beforeAll(async () => {
    replSet = await startReplSet();
    process.env.ENCRYPTION_KEY = 'test-key';
    process.env.PLATFORM_MONGO_URL = store('platform');
    process.env.TENANT_MAP = JSON.stringify({ 'legacy.test': { mongoUri: store('legacy'), frontendUrl: 'http://legacy.test' } });

    tenants = new TenantConnectionService();
    await tenants.onModuleInit();
    service = new PlatformTenantsService(tenants);
  });

  afterAll(async () => {
    await tenants?.onModuleDestroy();
    await replSet?.stop();
  });

  it('imports TENANT_MAP into an empty registry once, and serves it', async () => {
    expect(tenants.getHosts()).toEqual(['legacy.test']);
    expect(tenants.getTenantConfig('legacy.test').mongoUri).toBe(store('legacy'));
  });

  it('adds a store that resolves and is allowed by CORS without a restart', async () => {
    const view = await service.create({ host: 'shop.test', mongoUri: store('shop'), frontendUrl: 'http://shop.test/' });
    expect(view.frontendUrl).toBe('http://shop.test');
    expect(tenants.getTenantConfig('shop.test').mongoUri).toBe(store('shop'));
    expect(tenants.getAllowedOrigins()).toContain('http://shop.test');
  });

  it('keeps connection strings encrypted at rest', async () => {
    const raw = await mongoose.createConnection(store('platform')).asPromise();
    const doc = await raw.db!.collection('tenants').findOne({ host: 'shop.test' });
    await raw.close();
    expect(doc!.mongoUri).toMatch(/^v1:/);
    expect(doc!.mongoUri).not.toContain('shop');
  });

  it('refuses a second store on the same database, or on the registry database', async () => {
    await expect(
      service.create({ host: 'copy.test', mongoUri: store('shop'), frontendUrl: 'http://copy.test' }),
    ).rejects.toThrow(/same database/);
    await expect(
      service.create({ host: 'sneaky.test', mongoUri: store('platform'), frontendUrl: 'http://sneaky.test' }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.create({ host: 'shop.test', mongoUri: store('other'), frontendUrl: 'http://shop.test' }),
    ).rejects.toThrow(ConflictException);
  });

  it('hides a disabled store and its aliases, and brings them back', async () => {
    await service.create({ host: 'www.shop.test', mongoUri: store('shop'), frontendUrl: 'http://www.shop.test', aliasOf: 'shop.test' });
    await service.update('shop.test', { disabled: true });
    expect(() => tenants.getTenantConfig('shop.test')).toThrow(NotFoundException);
    expect(() => tenants.getTenantConfig('www.shop.test')).toThrow(NotFoundException);

    await service.update('shop.test', { disabled: false });
    expect(tenants.getStoreHosts()).toContain('shop.test');
    expect(tenants.getHosts()).toContain('www.shop.test');
  });

  it('gives a new store every module, and changes its plan in place for it and its aliases', async () => {
    expect(tenants.getPlan('legacy.test')).toBe(StorePlan.FULL);
    expect((await service.list()).find((t) => t.host === 'shop.test')!.plan).toBe(StorePlan.FULL);

    const view = await service.update('shop.test', { plan: StorePlan.CATALOG });
    expect(view.plan).toBe(StorePlan.CATALOG);
    expect(tenants.hasModule('shop.test', StoreModule.ORDERS)).toBe(false);
    expect(tenants.hasModule('www.shop.test', StoreModule.ORDERS)).toBe(false);

    await service.update('shop.test', { mongoUri: store('shop') });
    expect(tenants.getPlan('shop.test')).toBe(StorePlan.CATALOG);
    await service.update('shop.test', { plan: StorePlan.FULL });
    expect(tenants.hasModule('shop.test', StoreModule.ORDERS)).toBe(true);
  });

  it('keeps online payments off until the platform switches them on, for the store and its aliases', async () => {
    expect(tenants.hasModule('shop.test', StoreModule.ONLINE_PAYMENTS)).toBe(false);
    expect((await service.list()).find((t) => t.host === 'shop.test')!.onlinePayments).toBe(false);

    const view = await service.update('shop.test', { onlinePayments: true });
    expect(view.onlinePayments).toBe(true);
    expect(tenants.hasModule('shop.test', StoreModule.ONLINE_PAYMENTS)).toBe(true);
    expect(tenants.hasModule('www.shop.test', StoreModule.ONLINE_PAYMENTS)).toBe(true);

    // Editing something else must not switch it off.
    await service.update('shop.test', { frontendUrl: 'http://shop.test' });
    expect(tenants.hasModule('shop.test', StoreModule.ONLINE_PAYMENTS)).toBe(true);

    // A store that sells nothing online has nothing to charge for, whatever the flag says.
    await service.update('shop.test', { plan: StorePlan.CATALOG });
    expect(tenants.hasModule('shop.test', StoreModule.ONLINE_PAYMENTS)).toBe(false);
    await service.update('shop.test', { plan: StorePlan.FULL, onlinePayments: false });
    expect(tenants.hasModule('shop.test', StoreModule.ONLINE_PAYMENTS)).toBe(false);
  });

  it('publishes a store in English and Arabic until told otherwise, and changes it for it and its aliases', async () => {
    expect(tenants.getLanguages('legacy.test')).toEqual({ languages: ['en', 'ar'], defaultLanguage: 'ar' });

    const view = await service.update('shop.test', { languages: ['en'], defaultLanguage: 'en' });
    expect(view).toMatchObject({ languages: ['en'], defaultLanguage: 'en' });
    expect(tenants.getLanguages('shop.test')).toEqual({ languages: ['en'], defaultLanguage: 'en' });
    expect(tenants.getLanguages('www.shop.test')).toEqual({ languages: ['en'], defaultLanguage: 'en' });

    // Other edits leave the languages alone.
    await service.update('shop.test', { mongoUri: store('shop') });
    expect(tenants.getLanguages('shop.test').languages).toEqual(['en']);

    await service.update('shop.test', { languages: ['ar', 'en'], defaultLanguage: 'ar' });
    expect(tenants.getLanguages('shop.test')).toEqual({ languages: ['ar', 'en'], defaultLanguage: 'ar' });
  });

  it('refuses a default language the store is not published in', async () => {
    await expect(service.update('shop.test', { languages: ['en'] })).rejects.toThrow(/default language ar/);
    await expect(
      service.create({ host: 'us.test', mongoUri: store('us'), frontendUrl: 'http://us.test', languages: ['en'], defaultLanguage: 'ar' }),
    ).rejects.toThrow(BadRequestException);
    expect(tenants.getLanguages('shop.test').languages).toEqual(['ar', 'en']);

    // Left out, the default is the store's first language.
    const us = await service.create({ host: 'us.test', mongoUri: store('us'), frontendUrl: 'http://us.test', languages: ['en'] });
    expect(us.defaultLanguage).toBe('en');
    await service.remove('us.test');
  });

  it('keeps the currency label on the tenant, for it and its aliases, through other edits', async () => {
    expect(tenants.getStoreInfo('shop.test')).toEqual({});
    const siteInfo = { currency: { en: 'EGP', ar: undefined } };
    await service.update('shop.test', { siteInfo });
    await service.update('shop.test', { frontendUrl: 'http://shop.test' });
    expect(tenants.getStoreInfo('www.shop.test')).toStrictEqual({ currency: { en: 'EGP' } });
  });

  it('keeps the logo and colour on the tenant, for it and its aliases, through other edits', async () => {
    expect(tenants.getBranding('shop.test')).toEqual({ logo: undefined, primaryColor: '#1976d2' });
    expect((await service.update('shop.test', { primaryColor: '#ff0000' })).primaryColor).toBe('#ff0000');
    await tenants.getRegistry().setSeo('shop.test', { logo: '/uploads/x.webp' });
    await service.update('shop.test', { frontendUrl: 'http://shop.test' });
    expect(tenants.getBranding('www.shop.test')).toEqual({ logo: '/uploads/x.webp', primaryColor: '#ff0000' });
    await tenants.getRegistry().setSeo('shop.test', { logo: undefined });
    await tenants.reload();
  });

  it('keeps a store\'s SEO texts, for it and its aliases, through other edits', async () => {
    const seo = new PlatformSeoService(tenants);
    expect(tenants.getSeo('shop.test')).toEqual({});
    const en = { title: 'Shop | Things', description: 'All the things' };
    await seo.saveTexts('shop.test', { siteName: 'Shop', locales: { en }, gaId: 'G-ABC' });
    expect(tenants.getSeo('www.shop.test')).toEqual({ siteName: 'Shop', locales: { en }, gaId: 'G-ABC' });

    await service.update('shop.test', { mongoUri: store('shop') });
    expect(tenants.getSeo('shop.test').siteName).toBe('Shop');

    await seo.saveTexts('shop.test', { siteName: 'Shop 2', locales: { en } });
    expect(tenants.getSeo('shop.test')).toEqual({ siteName: 'Shop 2', locales: { en } });
    await expect(seo.saveTexts('www.shop.test', { siteName: 'x' })).rejects.toThrow(/alias/);
    await expect(seo.get('nobody.test')).rejects.toThrow(NotFoundException);
  });

  it('accepts suitable SEO images only, and keeps them apart from the texts', async () => {
    for (const key of ['R2_ACCOUNT_ID', 'R2_BUCKET']) delete process.env[key];
    const seo = new PlatformSeoService(tenants);
    const png = (width: number, height: number) =>
      sharp({ create: { width, height, channels: 4, background: '#f00' } }).png().toBuffer();
    try {
      await expect(seo.saveImage('shop.test', 'icon', await png(200, 200))).rejects.toThrow(/512×512/);
      await expect(seo.saveImage('shop.test', 'icon', await png(1024, 600))).rejects.toThrow(/square/);
      await expect(seo.saveImage('shop.test', 'shareImage', await png(1200, 1200))).rejects.toThrow(/1200×630/);
      await expect(seo.saveImage('shop.test', 'logo', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).rejects.toThrow(BadRequestException);
      await expect(seo.saveImage('shop.test', '__proto__', await png(600, 600))).rejects.toThrow(NotFoundException);

      await seo.saveImage('shop.test', 'icon', await png(1024, 1024));
      await seo.saveImage('shop.test', 'shareImage', await png(2400, 1260));
      const saved = await seo.saveTexts('shop.test', { siteName: 'Shop 3' });
      expect(saved.icon).toMatch(/^\/uploads\/shop\.test\/brand\/icon-.*\.png$/);
      expect(await sharp(`.${saved.shareImage}`).metadata()).toMatchObject({ width: 1200, height: 630, format: 'jpeg' });

      await seo.removeImage('shop.test', 'icon');
      expect(tenants.getSeo('shop.test').icon).toBeUndefined();
      expect(tenants.getSeo('shop.test').siteName).toBe('Shop 3');
    } finally {
      await rm('./uploads/shop.test', { recursive: true, force: true });
    }
  });

  it('checks SEO texts, and reads the code out of a pasted verification tag', async () => {
    const dto = plainToInstance(SaveSeoDto, {
      siteName: ' Shop ',
      locales: { en: { title: 'T', description: 'D', h1: '' } },
      googleVerification: '<meta name="google-site-verification" content="abc-DEF_1234567" />',
      gaId: '',
    });
    expect(await validate(dto)).toEqual([]);
    expect(dto).toMatchObject({ siteName: 'Shop', googleVerification: 'abc-DEF_1234567', gaId: undefined });

    const bad = plainToInstance(SaveSeoDto, { siteName: 'S', locales: { en: { title: 'T', description: 'D', titleTemplate: 'x' } }, gaId: "G-1');alert(1)" });
    expect((await validate(bad)).map((e) => e.property).sort()).toEqual(['gaId', 'locales']);
  });

  it('never moves an orders-only store to the full shop', async () => {
    await service.update('shop.test', { plan: StorePlan.ORDERS });
    await expect(service.update('shop.test', { plan: StorePlan.FULL })).rejects.toThrow(/without books/);
    expect(tenants.getPlan('shop.test')).toBe(StorePlan.ORDERS);
  });

  it('never moves an orders-with-stock store to the full shop', async () => {
    await service.update('shop.test', { plan: StorePlan.STOCK });
    await expect(service.update('shop.test', { plan: StorePlan.FULL })).rejects.toThrow(/without books/);
    expect(tenants.getPlan('shop.test')).toBe(StorePlan.STOCK);
  });

  it('finds a store by its website domain, and names the main address of a www. twin', async () => {
    await service.create({
      host: 'api.brand.test',
      mongoUri: store('brand'),
      frontendUrl: 'https://brand.test',
      extraFrontendUrls: ['https://www.brand.test', 'https://other.test'],
    });
    expect(tenants.findStorefront('brand.test')).toEqual({ host: 'api.brand.test', canonicalHost: null });
    expect(tenants.findStorefront('www.brand.test')).toEqual({ host: 'api.brand.test', canonicalHost: 'brand.test' });
    expect(tenants.findStorefront('other.test')).toEqual({ host: 'api.brand.test', canonicalHost: null });
    expect(tenants.findStorefront('unknown.test')).toBeNull();

    await expect(
      service.create({ host: 'api.copy.test', mongoUri: store('copy2'), frontendUrl: 'https://www.brand.test' }),
    ).rejects.toThrow(/already the website of api.brand.test/);
    // Its own addresses are no conflict when it is edited.
    await service.update('api.brand.test', { frontendUrl: 'https://brand.test', extraFrontendUrls: ['https://www.brand.test'] });
    expect(tenants.findStorefront('other.test')).toBeNull();

    await service.update('api.brand.test', { disabled: true });
    expect(tenants.findStorefront('brand.test')).toBeNull();
    await service.remove('api.brand.test');
  });

  it('refuses to delete a store that still has aliases', async () => {
    await expect(service.remove('shop.test')).rejects.toThrow(/aliases first/);
    await service.remove('www.shop.test');
    await service.remove('shop.test');
    expect(tenants.getHosts()).toEqual(['legacy.test']);
  });

  it('never returns credentials', async () => {
    await service.create({
      host: 'secret.test',
      mongoUri: store('secret').replace('mongodb://', 'mongodb://user:hunter2@'),
      frontendUrl: 'http://secret.test',
    });
    const views = await service.list();
    expect(JSON.stringify(views)).not.toContain('hunter2');
    expect(views.find((v) => v.host === 'secret.test')!.database).toMatch(/^mongodb:\/\/\*\*\*@/);
    await service.remove('secret.test');
  });

  it('checks and seeds a store database', async () => {
    const seeded = await service.seed('legacy.test', {
      admin: { name: 'Admin', email: 'admin@legacy.test', password: 'password1' },
      superAdmin: { name: 'Super', email: 'super@legacy.test', password: 'password2' },
    });
    expect(seeded.log).toContain('Admin user created (admin@legacy.test)');

    const again = await service.seed('legacy.test', {
      admin: { name: 'Admin', email: 'admin@legacy.test', password: 'password1' },
    });
    expect(again.log).toContain('Admin user already exists (admin@legacy.test)');

    const check = await service.check('legacy.test');
    expect(check).toMatchObject({ ok: true, transactions: true, users: 2 });
  });
});
