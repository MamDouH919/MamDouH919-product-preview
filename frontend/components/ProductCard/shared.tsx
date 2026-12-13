"use client"

import { useState } from "react"
import { useTranslation } from "react-i18next"
import Image from "next/image"
import { ShoppingBag } from "lucide-react"
import { useTheme, alpha } from "@mui/material/styles"
import { Product } from "@/backend-api/products/types"
import { getBackendUri } from "@/utils/helperFunctions"
import { useCurrency } from "@/Hooks/useCurrency"
import { useStoreModules } from "@/Hooks/useStoreModules"
import { preorderUnits } from "@/lib/preorder"
import { saleFrom } from "@/lib/productOffer"
import CustomLink from "@/components/CustomLink"

export type CardProps = { product: Product; lang: string }

export function localizedField(field: Record<string, string | undefined> | undefined, lang: string) {
  if (!field) return ""
  return field[lang] || field["ar"] || field["en"] || field["es"] || ""
}

export const CARD_IMAGE_SIZES = "(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw"

/** Everything a card style shows, worked out once so every style prices and stocks a product alike. */
export function useProductCard(product: Product, lang: string) {
  const { t } = useTranslation()
  const theme = useTheme()
  const currency = useCurrency()
  const [quickAddOpen, setQuickAddOpen] = useState(false)
  // A catalog store takes no orders, so it has no cart, wishlist or stock to show.
  const { has, showPrices, preorders } = useStoreModules()
  const sells = has("orders")

  const name = localizedField(product.name, lang)
  const categoryName = localizedField(product.category?.name, lang)
  const shortDescription = localizedField(product.shortDescription, lang)

  const variants = product.variants ?? []
  // A variant without its own price sells at the product's, as at checkout.
  const variantPrices = variants.map((v) => v.price ?? product.price).filter((p): p is number => p != null)
  const minVariantPrice = variantPrices.length ? Math.min(...variantPrices) : null
  const displayPrice = variants.length > 0 ? minVariantPrice : product.price
  // "From" only when the variants really cost different amounts.
  const priceRange = new Set(variantPrices).size > 1
  // A "from" price spans variants, so only a single-price product shows a "was" price.
  const wasPrice = !variants.length && displayPrice != null ? saleFrom(displayPrice, product.compareAtPrice) : undefined
  const onSale = wasPrice != null

  const limited = has("inventory") && product.trackStock && !product.allowBackorder
  const stock = product.totalStock ?? (variants.length ? variants.reduce((s, v) => s + (v.stock ?? 0), 0) : product.stock)
  // Out here but held in another warehouse: still for sale, as a pre-order.
  const preorderable = limited && preorders ? (variants.length ? variants.reduce((s, v) => s + preorderUnits(v), 0) : preorderUnits(product)) : 0
  const soldOut = limited && (stock ?? 0) <= 0 && preorderable <= 0
  const preorderOnly = limited && (stock ?? 0) <= 0 && preorderable > 0
  const canQuickAdd = sells && !soldOut && displayPrice != null

  const cssVars = {
    "--primary": theme.palette.primary.main,
    "--primary-dark": theme.palette.primary.dark,
    "--primary-glow": alpha(theme.palette.primary.main, 0.45),
    "--primary-soft": alpha(theme.palette.primary.main, 0.07),
    "--primary-line": alpha(theme.palette.primary.main, 0.18),
  } as React.CSSProperties

  const salePercent = onSale && wasPrice ? Math.round((1 - displayPrice! / wasPrice) * 100) : 0

  return {
    t,
    lang,
    product,
    name,
    categoryName,
    shortDescription,
    image: product.images?.[0],
    hoverImage: product.images?.[1],
    variants,
    displayPrice,
    priceRange,
    wasPrice,
    onSale,
    salePercent,
    currency,
    sells,
    showPrices,
    soldOut,
    preorderOnly,
    canQuickAdd,
    cssVars,
    quickAddOpen,
    openQuickAdd: () => setQuickAddOpen(true),
    closeQuickAdd: () => setQuickAddOpen(false),
  }
}

export type CardData = ReturnType<typeof useProductCard>

/** The first `max` variant labels and how many more there are. */
export function variantChips(card: CardData, max: number) {
  return { shown: card.variants.slice(0, max), more: Math.max(0, card.variants.length - max) }
}

export const formatPrice = (value: number) => value.toLocaleString()

/**
 * The whole card is one link; every control sits above it (z-20), so nothing
 * interactive nests inside the anchor.
 */
export function CardLink({ card, className = "" }: { card: CardData; className?: string }) {
  return (
    <CustomLink
      href={`/products/${card.product.slug}`}
      ariaLabel={card.name}
      className={`absolute inset-0 z-10 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-(--primary) ${className}`}
    />
  )
}

/** The product photo, the second photo on desktop hover, or a branded placeholder. */
export function CardImages({ card, zoom = true }: { card: CardData; zoom?: boolean }) {
  if (!card.image) {
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-[radial-gradient(120%_90%_at_30%_10%,var(--primary)_0%,var(--primary-dark)_55%,#0a0a0a_100%)]">
        <ShoppingBag className="h-12 w-12 text-white/30" strokeWidth={1.25} />
      </div>
    )
  }
  // Both photos zoom together in one layer. Tailwind v4's scale-* sets the CSS `scale`
  // property, not `transform`, so that is the property to transition.
  const zoomLayer = zoom
    ? "transition-[scale] duration-[900ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[scale] group-hover:scale-[1.06] motion-reduce:transition-none"
    : ""
  return (
    <div className={`absolute inset-0 ${zoomLayer} ${card.soldOut ? "grayscale opacity-60" : ""}`}>
      <Image src={getBackendUri(card.image)} alt={card.name} fill sizes={CARD_IMAGE_SIZES} className="object-cover" />
      {card.hoverImage && (
        // The second photo fades in over the first, which stays opaque, so the crossfade
        // never dips through to the background. Not lazy, so it is ready before the hover.
        <Image
          src={getBackendUri(card.hoverImage)}
          alt=""
          fill
          loading="eager"
          sizes={CARD_IMAGE_SIZES}
          className="hidden object-cover opacity-0 transition-opacity duration-500 ease-in-out group-hover:opacity-100 motion-reduce:transition-none md:block"
        />
      )}
    </div>
  )
}

/** Sold out, pre-order or sale: the one status that matters most, on one line. */
export function StatusBadge({ card, tone = "dark" }: { card: CardData; tone?: "dark" | "light" }) {
  const base =
    "pointer-events-none inline-block max-w-full truncate whitespace-nowrap rounded-full px-2 py-1 text-[10px] font-semibold uppercase leading-none tracking-wider backdrop-blur-sm sm:px-2.5 sm:text-[11px]"
  if (card.soldOut)
    return (
      <span className={`${base} ${tone === "dark" ? "bg-neutral-900/85 text-white" : "bg-white/90 text-neutral-900"}`}>
        {card.t("outOfStock")}
      </span>
    )
  if (card.preorderOnly) return <span className={`${base} bg-amber-100/95 text-amber-800`}>{card.t("preorder")}</span>
  if (card.salePercent > 0)
    return <span className={`${base} bg-rose-600 text-white tabular-nums`}>-{card.salePercent}%</span>
  return null
}

/** Price, currency and the crossed-out price, sized by the style that uses it. */
export function PriceText({
  card,
  size = "md",
  withFrom = true,
  className = "",
}: {
  card: CardData
  size?: "sm" | "md" | "lg"
  withFrom?: boolean
  className?: string
}) {
  if (card.displayPrice == null) return <span className="text-sm text-neutral-300">—</span>
  const amount = {
    sm: "text-sm font-semibold",
    md: "text-base font-bold sm:text-lg",
    lg: "text-lg font-bold leading-7 sm:text-[22px] sm:leading-[30px]",
  }[size]
  return (
    <span className={`flex flex-wrap items-baseline gap-x-1 ${className}`}>
      {withFrom && card.priceRange && (
        <span className="text-[11px] font-medium text-current opacity-60">{card.t("from")}</span>
      )}
      <span className={`${amount} tabular-nums tracking-tight ${card.soldOut ? "opacity-50" : ""}`}>
        {formatPrice(card.displayPrice)}
      </span>
      <span className="text-[10px] font-medium opacity-70 sm:text-[11px]">{card.currency}</span>
      {card.wasPrice != null && (
        <span className="text-[11px] tabular-nums opacity-50 line-through sm:text-xs">{formatPrice(card.wasPrice)}</span>
      )}
    </span>
  )
}
