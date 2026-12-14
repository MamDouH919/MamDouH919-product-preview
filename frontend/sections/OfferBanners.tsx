"use client"

import Image from "next/image"
import { Container } from "@mui/material"
import { ArrowRight } from "lucide-react"
import { useTranslation } from "react-i18next"
import { useTheme } from "@mui/material/styles"
import { AnimateIn, fadeUp } from "@/components/Animate"
import { useOfferBannersQuery } from "@/backend-api/offers/hooks"
import type { OfferBannerPlacement, PublicOfferBanner } from "@/backend-api/offers/types"
import { useStoreModules } from "@/Hooks/useStoreModules"
import { getBackendUri } from "@/utils/helperFunctions"
import SectionLink from "./SectionLink"

/**
 * The boxes' banners the store put at this place of the home page: a
 * picture on one side, the title, description and a button on the other.
 * Several at one place alternate sides. Nothing renders while there are none.
 */
export default function OfferBanners({ placement }: { placement: OfferBannerPlacement }) {
  const { has } = useStoreModules()
  const { data } = useOfferBannersQuery(has("orders"))
  const banners = (data ?? []).filter((b) => b.placement === placement)
  if (!banners.length) return null
  return (
    <>
      {banners.map((banner, i) => (
        <OfferBanner key={banner._id} banner={banner} flip={i % 2 === 1} />
      ))}
    </>
  )
}

function OfferBanner({ banner, flip }: { banner: PublicOfferBanner; flip: boolean }) {
  const { t, i18n } = useTranslation()
  const theme = useTheme()
  const text = (field?: PublicOfferBanner["title"]) => field?.[i18n.language] || field?.ar || field?.en || field?.es || ""
  const cssVars = {
    "--primary": theme.palette.primary.main,
    "--on-primary": theme.palette.primary.contrastText,
  } as React.CSSProperties
  const title = text(banner.title)
  const description = text(banner.description)
  const button = text(banner.buttonLabel) || t("offers.buildYourBox")
  // Wide screens: text at the start of the reading direction (the right in Arabic), picture at the end;
  // a flipped banner swaps them. Phones: the picture on top.
  const textFirst = !flip

  return (
    <section className="overflow-hidden py-10 md:py-16" style={cssVars}>
      <Container>
        <div className="grid items-center gap-10 px-4 lg:grid-cols-2 lg:gap-16">
          <AnimateIn variants={fadeUp} className={`order-last ${textFirst ? "lg:order-first" : ""}`}>
            {title && (
              <h2 className="text-3xl font-extrabold leading-tight tracking-tight text-gray-900 md:text-5xl md:leading-[1.2]">
                {title}
              </h2>
            )}
            {description && (
              <p className="mt-5 whitespace-pre-line text-base leading-8 text-gray-600 md:text-lg md:leading-9">{description}</p>
            )}
            <SectionLink
              url={banner.link}
              className="group mt-8 inline-flex items-center gap-2 rounded-2xl bg-(--primary) px-8 py-3.5 text-base font-bold text-(--on-primary) shadow-[0_15px_30px_-12px_var(--primary)] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_20px_35px_-12px_var(--primary)] md:text-lg"
            >
              {button}
              <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1 rtl:rotate-180 rtl:group-hover:-translate-x-1" />
            </SectionLink>
          </AnimateIn>

          {banner.image && (
            <AnimateIn variants={fadeUp} className={`order-first ${textFirst ? "lg:order-last" : ""}`}>
              <SectionLink url={banner.link} className="group relative block aspect-video overflow-hidden rounded-3xl bg-gray-100 shadow-[0_30px_60px_-30px_rgba(0,0,0,0.45)]">
                <Image
                  src={getBackendUri(banner.image)}
                  alt={title}
                  fill
                  sizes="(min-width: 1024px) 50vw, 90vw"
                  className="object-cover transition-transform duration-700 ease-out group-hover:scale-105"
                />
              </SectionLink>
            </AnimateIn>
          )}
        </div>
      </Container>
    </section>
  )
}
