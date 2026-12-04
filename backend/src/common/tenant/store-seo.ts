import type { StoreLanguage } from './store-languages';

/** One language's texts for search results and the home page. */
export interface StoreLocaleSeo {
  title: string;
  /** "%s | Store"; left out, the storefront builds it from the site name. */
  titleTemplate?: string;
  description: string;
  /** The home page's H1. */
  h1?: string;
  /** The home page's products heading (an H2). */
  productsHeading?: string;
}

/** The colour of a store that hasn't been given its own. */
export const DEFAULT_PRIMARY_COLOR = '#1976d2';

export const SEO_IMAGES = ['icon', 'logo', 'shareImage'] as const;
export type SeoImage = (typeof SEO_IMAGES)[number];

/**
 * A store's search and sharing data, set on the platform dashboard. Anything
 * left out falls back to the storefront's own file for that store, if any.
 */
export interface StoreSeo extends Partial<Record<SeoImage, string>> {
  siteName?: string;
  locales?: Partial<Record<StoreLanguage, StoreLocaleSeo>>;
  /** The content of Google Search Console's verification tag. */
  googleVerification?: string;
  gaId?: string;
  fbPixelId?: string;
}

/** The fields the dashboard's form saves; images are saved one by one. */
export type StoreSeoTexts = Omit<StoreSeo, SeoImage>;
export const SEO_TEXT_FIELDS = ['siteName', 'locales', 'googleVerification', 'gaId', 'fbPixelId'] as const;
