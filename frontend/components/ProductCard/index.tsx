"use client"

import { Product } from "@/backend-api/products/types"
import { ProductCardStyle } from "@/backend-api/settings/types"
import { useAppSelector } from "@/Store/store"
import ClassicCard from "./ClassicCard"
import MinimalCard from "./MinimalCard"
import OverlayCard from "./OverlayCard"
import BoutiqueCard from "./BoutiqueCard"
import SoftCard from "./SoftCard"

const CARDS: Record<ProductCardStyle, React.ComponentType<{ product: Product; lang: string }>> = {
  classic: ClassicCard,
  minimal: MinimalCard,
  overlay: OverlayCard,
  boutique: BoutiqueCard,
  soft: SoftCard,
}

/** The style picked on the dashboard's "Product card" page; classic until one is. */
export function useProductCardStyle(override?: ProductCardStyle): ProductCardStyle {
  const saved = useAppSelector((s) => s.settings.productCardStyle)
  const style = override ?? saved ?? "classic"
  return style in CARDS ? style : "classic"
}

/** A product in any storefront grid, drawn in the store's card style. `variant` forces one, as the dashboard preview does. */
export default function ProductCard({
  product,
  lang,
  variant,
}: {
  product: Product
  lang: string
  variant?: ProductCardStyle
}) {
  const Card = CARDS[useProductCardStyle(variant)]
  return <Card product={product} lang={lang} />
}

/** A loading placeholder shaped like the store's card, so nothing jumps when products arrive. */
export function ProductCardSkeleton({ variant }: { variant?: ProductCardStyle }) {
  const style = useProductCardStyle(variant)

  if (style === "overlay") {
    return <div className="aspect-[3/4] w-full animate-pulse rounded-2xl bg-neutral-200 sm:rounded-3xl" />
  }

  const frame = {
    classic: "rounded-2xl bg-white ring-1 ring-inset ring-[#ECECE8] sm:rounded-[20px] overflow-hidden",
    minimal: "",
    boutique: "rounded-2xl bg-white p-1.5 ring-1 ring-inset ring-[#ECECE8] sm:rounded-3xl sm:p-2",
    soft: "rounded-[22px] bg-neutral-100 p-1.5 sm:rounded-[28px] sm:p-2",
  }[style]
  const photo = {
    classic: "",
    minimal: "rounded-md",
    boutique: "rounded-xl sm:rounded-2xl",
    soft: "rounded-2xl sm:rounded-[22px]",
  }[style]
  const centred = style === "boutique" ? "items-center" : ""
  const padded = style === "classic" ? "p-3 sm:p-4" : "px-1 pt-3"

  return (
    <div className={`flex h-full animate-pulse flex-col ${frame}`}>
      <div className={`aspect-square w-full bg-neutral-200 ${photo}`} />
      <div className={`flex flex-col gap-2 ${padded} ${centred}`}>
        <div className="h-3 w-1/4 rounded bg-neutral-200" />
        <div className="h-4 w-4/5 rounded-lg bg-neutral-200" />
        <div className="h-4 w-3/5 rounded-lg bg-neutral-200" />
        {style === "boutique" ? (
          <div className="mt-2 h-9 w-full rounded-xl bg-neutral-200" />
        ) : (
          <div className="mt-2 flex items-end justify-between">
            <div className="h-5 w-1/3 rounded-lg bg-neutral-200" />
            {style !== "minimal" && <div className="h-9 w-9 rounded-full bg-neutral-200" />}
          </div>
        )}
      </div>
    </div>
  )
}
