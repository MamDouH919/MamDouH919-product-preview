/**
 * Copies each store's SEO file (frontend/lib/tenants) and images
 * (frontend/public) into the platform registry, to be edited from the dashboard.
 *
 *   npm run import:tenant-seo              # only show what would be copied
 *   npm run import:tenant-seo -- --apply   # copy it
 *
 * Safe to run again: whatever is already set on the platform is left alone.
 */
import 'dotenv/config';
import { existsSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { TenantConnectionService } from '../src/common/helpers/dynamic-connection';
import { resolveStoreLanguages } from '../src/common/tenant/store-languages';
import type { StoreLocaleSeo } from '../src/common/tenant/store-seo';
import { PlatformSeoService } from '../src/platform/platform-seo.service';

interface SeoFile {
  siteName: string;
  ar: StoreLocaleSeo;
  en: StoreLocaleSeo;
  es?: StoreLocaleSeo;
  manifest?: string;
  ogImage?: string;
  contentSiteVerify?: string;
  gaId?: string;
  fbPixelId?: string;
}

const FRONTEND = join(__dirname, '..', '..', 'frontend');

async function main() {
  const apply = process.argv.includes('--apply');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const files = require(join(FRONTEND, 'lib', 'tenantSeo.ts')).TENANT_SEO as Record<string, SeoFile>;

  const tenants = new TenantConnectionService();
  await tenants.onModuleInit();
  const service = new PlatformSeoService(tenants);
  try {
    for (const record of await tenants.getRegistry().list()) {
      if (record.aliasOf) continue;
      const file = files[new URL(record.frontendUrl).hostname];
      if (!file) {
        console.log(`${record.host}: no SEO file for ${record.frontendUrl}, skipped`);
        continue;
      }

      const todo: string[] = [];
      if (!record.seo?.siteName) {
        // Only the languages the store is published in: some files repeat another language to fill a gap.
        const { languages } = resolveStoreLanguages(record.host, record.languages, record.defaultLanguage);
        const locales = Object.fromEntries(languages.flatMap((l) => (file[l] ? [[l, file[l]]] : [])));
        todo.push(`texts (${Object.keys(locales).join(', ')})`);
        if (apply) {
          await service.saveTexts(record.host, {
            siteName: file.siteName,
            locales,
            googleVerification: file.contentSiteVerify,
            gaId: file.gaId,
            fbPixelId: file.fbPixelId,
          });
        }
      }

      const images = {
        icon: file.manifest && join(dirname(file.manifest), 'web-app-manifest-512x512.png'),
        logo: file.ogImage,
      };
      for (const [kind, path] of Object.entries(images)) {
        if (!path || record.seo?.[kind as keyof typeof images]) continue;
        const full = join(FRONTEND, 'public', path);
        if (!existsSync(full)) continue;
        todo.push(kind);
        if (apply) await service.saveImage(record.host, kind, readFileSync(full));
      }
      console.log(`${record.host}: ${todo.length ? `${apply ? 'copied' : 'would copy'} ${todo.join(', ')}` : 'nothing to copy'}`);
    }
    if (!apply) console.log('\nNothing was changed. Run again with -- --apply to copy.');
  } finally {
    await tenants.onModuleDestroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
