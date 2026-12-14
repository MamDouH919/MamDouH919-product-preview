"use client";

import Image from "next/image";
import { useTranslation } from "react-i18next";
import { Container } from "@mui/material";
import { usePublicOffersQuery } from "@/backend-api/offers/hooks";
import { useSectionByNameQuery } from "@/backend-api/sections/hooks";
import { useStoreModules } from "@/Hooks/useStoreModules";
import CustomLink from "@/components/CustomLink";
import OfferCard from "@/features/Offer/OfferCard";
import { getBackendUri } from "@/utils/helperFunctions";
import { hasHtml, useHomeSection } from "./useHomeSection";

const SECTION = "home-offers";

/**
 * The offers marked for the home page. Hidden while there are none, or when
 * the store turns the "home-offers" section off. That section, when it
 * exists, also gives the block its title, a line under it and a banner.
 */
export default function OffersSection() {
  const { has } = useStoreModules();
  return has("orders") ? <OffersSectionInner /> : null;
}

function OffersSectionInner() {
  const { data } = usePublicOffersQuery(true);
  // Read directly as well: the hook below treats "off" and "not created" alike, and only "off" hides the block.
  const { data: raw, isLoading } = useSectionByNameQuery(SECTION);
  const { section, text, html, cssVars } = useHomeSection(SECTION);
  const { t } = useTranslation();
  if (isLoading || raw?.active === false || !data?.length) return null;

  const title = text(section?.title) || t("offers.homeTitle");
  const description = html(section?.description);

  return (
    <section className="py-6">
      <Container style={cssVars}>
        <div className="px-4 flex flex-col gap-5">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="w-1 h-6 rounded-full bg-(--primary)" />
              <h2 className="text-xl font-bold text-gray-800">{title}</h2>
            </div>
            <CustomLink href="/offers" className="shrink-0 text-sm font-medium text-(--primary) hover:underline underline-offset-4">
              {t("viewAll")}
            </CustomLink>
          </div>
          {hasHtml(description) && (
            <div className="-mt-2 text-sm leading-7 text-gray-600" dangerouslySetInnerHTML={{ __html: description }} />
          )}
          {section?.image && (
            <CustomLink href="/offers" className="block overflow-hidden rounded-2xl">
              {/* The banner keeps its own shape, up to a height: a tall image is cropped rather than pushing the boxes off screen. */}
              <Image
                src={getBackendUri(section.image)}
                alt={title}
                width={1600}
                height={500}
                sizes="(min-width: 1280px) 1200px, 100vw"
                className="h-auto max-h-[420px] w-full object-cover transition-transform duration-500 hover:scale-[1.02]"
              />
            </CustomLink>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4">
            {data.slice(0, 6).map((offer) => (
              <OfferCard key={offer._id} offer={offer} />
            ))}
          </div>
        </div>
      </Container>
    </section>
  );
}
