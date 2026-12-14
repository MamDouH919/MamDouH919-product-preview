import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";
import OffersList from "@/features/Offer/OffersList";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const title = locale === "ar" ? "العروض" : locale === "es" ? "Ofertas" : "Offers";
  return pageMetadata({ locale, path: "/offers", title });
}

export default function OffersPage() {
  return <OffersList />;
}
