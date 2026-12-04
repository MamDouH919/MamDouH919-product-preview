import type { LocaleSeo, TenantSeo } from "./tenants/types";
import localhost from "./tenants/localhost";
import appLocalhost from "./tenants/appLocalhost";
import ranosh from "./tenants/ranosh";
import gravity from "./tenants/gravity";
import demo from "./tenants/demo";
import mk from "./tenants/mk";
import nuxi from "./tenants/nuxi";
import ayotk from "./tenants/ayotk";

export type { TenantSeo, LocaleSeo } from "./tenants/types";

/**
 * Per-host SEO + icons, from before they were set on the platform dashboard.
 * Keys are the hostname WITHOUT port (e.g. "app.localhost", not
 * "app.localhost:3000"). A new store needs no file here: fill in its SEO on
 * the platform dashboard.
 */
export const TENANT_SEO: Record<string, TenantSeo> = {
  localhost,
  "app.localhost": appLocalhost,
  "ranosh.localhost": ranosh,
  "ranosh.novaslash.com": ranosh,
  "gravity.novaslash.com": gravity,
  "demo.localhost": demo,
  "demo.novaslash.com": demo,
  "test-shop.novaslash.com": demo,
  "mk.localhost": mk,
  "mk.novaslash.com": mk,
  "nuxi.localhost": nuxi,
  "nuxi-eg.com": nuxi,
  "www.nuxi-eg.com": nuxi,
  "ayotk.com": ayotk,
  "www.ayotk.com": ayotk,
};

/**
 * A host's own SEO file, if it has one. Pages want `getTenantSeo` (lib/seo.ts)
 * instead: what the platform dashboard says comes first, and this fills gaps.
 */
export function tenantSeoFile(hostname: string): TenantSeo | undefined {
  return Object.hasOwn(TENANT_SEO, hostname) ? TENANT_SEO[hostname] : undefined;
}

/** What the API's /settings/seo answers: the store's data as set on the platform dashboard. */
export type PlatformSeo = {
  siteName?: string;
  locales?: Partial<Record<"ar" | "en" | "es", Omit<LocaleSeo, "titleTemplate"> & { titleTemplate?: string }>>;
  googleVerification?: string;
  gaId?: string;
  fbPixelId?: string;
  icon?: string;
  logo?: string;
  shareImage?: string;
};

/** Short and stable per upload, so a new icon isn't hidden by a cached one. */
export const imageVersion = (url: string) => encodeURIComponent(url.split("/").pop() ?? "");

/**
 * The platform's data over the store's file, field by field: a store that has
 * only some of it set keeps the rest of its file, and one with no file at all
 * runs on the platform's data alone.
 */
export function mergeTenantSeo(
  platform: PlatformSeo | null,
  file: TenantSeo | undefined,
  { hostname, origin, imageUrl }: { hostname: string; origin: string; imageUrl: (path: string) => string },
): TenantSeo {
  const siteName = platform?.siteName || file?.siteName || hostname;

  const own = (lang: "ar" | "en" | "es"): LocaleSeo | undefined => {
    const seo = platform?.locales?.[lang];
    if (!seo) return file?.[lang];
    const base = file?.[lang];
    return {
      title: seo.title,
      description: seo.description,
      titleTemplate: seo.titleTemplate || `%s | ${siteName}`,
      h1: seo.h1 || base?.h1,
      productsHeading: seo.productsHeading || base?.productsHeading,
    };
  };
  const [ar, en, es] = [own("ar"), own("en"), own("es")];
  const any = en ?? ar ?? es ?? { title: siteName, titleTemplate: `%s | ${siteName}`, description: siteName };

  const icon = platform?.icon;
  const v = icon ? `?v=${imageVersion(icon)}` : "";
  return {
    siteName,
    siteUrl: file?.siteUrl ?? origin,
    ar: ar ?? any,
    en: en ?? any,
    es,
    // app/brand makes every size from the one uploaded icon.
    icons: icon
      ? {
          shortcut: `/brand/favicon.ico${v}`,
          icon: [
            { url: `/brand/icon-96.png${v}`, type: "image/png", sizes: "96x96" },
            { url: `/brand/icon-192.png${v}`, type: "image/png", sizes: "192x192" },
          ],
          apple: [{ url: `/brand/apple-icon.png${v}`, sizes: "180x180" }],
        }
      : file?.icons,
    manifest: icon ? `/brand/manifest.json${v}` : file?.manifest,
    ogImage: file?.ogImage,
    iconUrl: icon && imageUrl(icon),
    logoUrl: platform?.logo && imageUrl(platform.logo),
    shareImageUrl: platform?.shareImage && imageUrl(platform.shareImage),
    contentSiteVerify: platform?.googleVerification || file?.contentSiteVerify,
    gaId: platform?.gaId || file?.gaId,
    fbPixelId: platform?.fbPixelId || file?.fbPixelId,
  };
}
