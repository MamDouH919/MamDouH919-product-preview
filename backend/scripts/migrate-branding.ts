/**
 * Copies each store's logo, colour and currency label from its own settings into the platform
 * registry, where they are read from now.
 *
 *   npm run migrate:branding              # only show what would be copied
 *   npm run migrate:branding -- --apply   # copy them
 *
 * Run it on the server that holds the images, before deploying the version that
 * reads them from the registry, and before import:tenant-seo: whatever is
 * already set on the platform is left alone. Safe to run again. The old values
 * stay in the store's database, unused.
 */
import 'dotenv/config';
import { readFile } from 'fs/promises';
import { TenantConnectionService } from '../src/common/helpers/dynamic-connection';
import { PlatformSeoService } from '../src/platform/platform-seo.service';
import { PlatformTenantsService } from '../src/platform/platform-tenants.service';

async function read(path: string): Promise<Buffer> {
  if (!/^https?:\/\//i.test(path)) return readFile(`.${path}`);
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path} answered ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function main() {
  const apply = process.argv.includes('--apply');
  const tenants = new TenantConnectionService();
  await tenants.onModuleInit();
  const seo = new PlatformSeoService(tenants);
  const stores = new PlatformTenantsService(tenants);
  let failed = false;
  try {
    for (const record of await tenants.getRegistry().list()) {
      // A disabled store serves nothing and can't be connected to; enable it first to copy its branding.
      if (record.aliasOf) continue;
      if (record.disabled) {
        console.log(`${record.host}: disabled, skipped`);
        continue;
      }
      const notes: string[] = [];
      try {
        const db = await tenants.getConnection(record.host);
        // The raw document: the schema no longer has these fields.
        const old = await db.collection('settings').findOne({});

        const color = typeof old?.primaryColor === 'string' ? old.primaryColor.trim().toLowerCase() : '';
        if (color && record.primaryColor) notes.push(`colour already set to ${record.primaryColor}`);
        else if (color && !/^#[0-9a-f]{6}$/.test(color)) notes.push(`colour "${color}" is not #rrggbb: set it by hand`);
        else if (color) {
          if (apply) await stores.update(record.host, { primaryColor: color });
          notes.push(`${apply ? 'copied' : 'would copy'} colour ${color}`);
        }

        const label = Object.fromEntries(
          (['ar', 'en', 'es'] as const).flatMap((l) => {
            const text = old?.currency?.[l];
            return typeof text === 'string' && text.trim() ? [[l, text.trim()]] : [];
          }),
        );
        if (Object.keys(label).length) {
          if (Object.keys(record.siteInfo?.currency ?? {}).length) notes.push('currency label already set on the platform, kept');
          else {
            if (apply) await stores.update(record.host, { siteInfo: { currency: label } });
            notes.push(`${apply ? 'copied' : 'would copy'} currency label`);
          }
        }

        if (old?.logo && record.seo?.logo) notes.push('logo already set on the platform, kept');
        else if (old?.logo) {
          const file = await read(old.logo);
          if (apply) await seo.saveImage(record.host, 'logo', file);
          notes.push(`${apply ? 'copied' : 'would copy'} logo ${old.logo}`);
        }
      } catch (error) {
        failed = true;
        notes.push(`FAILED: ${error instanceof Error ? error.message : String(error)}`);
      }
      console.log(`${record.host}: ${notes.join('; ') || 'nothing to copy'}`);
    }
    if (!apply) console.log('\nNothing was changed. Run again with -- --apply to copy.');
  } finally {
    await tenants.onModuleDestroy();
  }
  process.exit(failed ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
