import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";
import { Prefetched } from "@/lib/prefetch";
import { faqLd, JsonLd, storeContext, storeLd } from "@/lib/jsonLd";
import { BANNERS_QUERY_KEY } from "@/backend-api/banners/hooks";
import { PRODUCTS_QUERY_KEY } from "@/backend-api/products/hooks";
import { SECTIONS_QUERY_KEY } from "@/backend-api/sections/hooks";
import BannerSlider from "@/sections/BannerSlider";
import CategoriesSlider from "@/sections/CategoriesSlider";
import CtaSection from "@/sections/CtaSection";
import FaqSection from "@/sections/FaqSection";
import GallerySection from "@/sections/GallerySection";
import ProductsGrid from "@/sections/ProductsGrid";
import OffersSection from "@/sections/OffersSection";
import OfferBanners from "@/sections/OfferBanners";
import { OFFER_BANNERS_QUERY_KEY } from "@/backend-api/offers/hooks";
import RecentlyViewedSection from "@/sections/RecentlyViewedSection";
import StatsSection from "@/sections/StatsSection";
import StorySection from "@/sections/StorySection";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  // The store's own title and description, plus the canonical and hreflang the layout can't know.
  return pageMetadata({ locale, path: "" });
}

/** Each section's default name; a section that doesn't exist yet is simply skipped. */
const HOME_SECTIONS = ["home-story", "home-stats", "home-gallery", "home-cta", "home-faq", "home-offers"];

const HOME = [
  { key: [BANNERS_QUERY_KEY], path: "/banners" },
  // ProductsGrid: useProductsQuery() with no filters.
  { key: [PRODUCTS_QUERY_KEY, undefined], path: "/products" },
  // OfferBanners: the boxes' banners, for every place at once.
  { key: [OFFER_BANNERS_QUERY_KEY], path: "/offers/public/banners" },
  ...HOME_SECTIONS.map((name) => ({ key: [SECTIONS_QUERY_KEY, "name", name], path: `/sections/name/${name}` })),
];

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const [{ tenant }, ld, faq] = await Promise.all([storeContext(), storeLd(locale), faqLd("home-faq", locale)]);
  const seo = (locale === "ar" ? tenant.ar : locale === "es" ? tenant.es ?? tenant.en : tenant.en);

  // The layout already wraps every page in <main>; a second one confuses screen readers and crawlers.
  return (
    <Prefetched entries={HOME}>
      <JsonLd data={faq ? [...ld, faq] : ld} />
      {/* The page's subject for search engines and screen readers; the banner carries it visually. */}
      {/* Not the <title>: a heading that repeats it word for word adds nothing for search. */}
      <h1 className="sr-only">{seo.h1 ?? seo.title}</h1>
      <BannerSlider />
      <section className="py-6">
        <CategoriesSlider />
      </section>
      {/* Boxes' banners, each at the place picked for it (Offers → banner); a place with none renders nothing. */}
      <OfferBanners placement="after_categories" />
      {/* Boxes and bundles marked for the home page; hidden while there are none, or when "home-offers" is off. */}
      <OffersSection />
      <OfferBanners placement="after_offers" />
      <section className="py-6">
        <ProductsGrid title={seo.productsHeading} />
      </section>
      <OfferBanners placement="after_products" />
      {/* Content sections from the dashboard (Sections); each hides itself until it's created. */}
      <StorySection />
      <StatsSection />
      <GallerySection />
      <CtaSection />
      <OfferBanners placement="before_faq" />
      <FaqSection />
      <RecentlyViewedSection />
    </Prefetched>
  );
}
