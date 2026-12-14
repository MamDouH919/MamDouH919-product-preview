import { Suspense } from "react";
import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";
import BoxBuilder from "@/features/Offer/BoxBuilder";

export async function generateMetadata({ params }: { params: Promise<{ locale: string; slug: string }> }): Promise<Metadata> {
  const { locale, slug } = await params;
  const title = locale === "ar" ? "كوّن البوكس بتاعك" : locale === "es" ? "Arma tu caja" : "Build your box";
  return pageMetadata({ locale, path: `/offers/${slug}`, title });
}

export default async function OfferPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  // The builder reads `?edit=` for a box already in the cart.
  return (
    <Suspense>
      <BoxBuilder slug={decodeURIComponent(slug)} />
    </Suspense>
  );
}
