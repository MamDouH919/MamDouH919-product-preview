"use client"

import { ShoppingBag } from "lucide-react"
import WhatsAppButton from "@/components/WhatsAppButton"
import WishlistButton from "@/features/Wishlist/WishlistButton"
import QuickAddDialog from "@/features/Cart/QuickAddDialog"
import { CardImages, CardLink, CardProps, formatPrice, useProductCard } from "./shared"

/**
 * No frame, like a fashion catalogue: the photo, the name in capitals, one
 * quiet line under it and the price. The actions stay out of the way until
 * hovered on desktop; on a phone they sit small in the photo's corner.
 */
export default function MinimalCard({ product, lang }: CardProps) {
  const card = useProductCard(product, lang)
  const { t, name, sells, showPrices } = card
  const subtitle = card.shortDescription || card.categoryName
  const status = card.soldOut ? t("outOfStock") : card.preorderOnly ? t("preorder") : null

  return (
    <article style={card.cssVars} className="group relative isolate flex h-full flex-col">
      <CardLink card={card} className="rounded-md" />

      <div className="relative aspect-square w-full shrink-0 overflow-hidden rounded-md bg-[#F4F3F0]">
        <CardImages card={card} />

        {status && (
          <span className="pointer-events-none absolute start-0 top-3 z-20 max-w-[70%] truncate bg-white px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.14em] text-neutral-900 sm:text-[11px]">
            {status}
          </span>
        )}
        {!status && card.salePercent > 0 && (
          <span className="pointer-events-none absolute start-0 top-3 z-20 bg-neutral-900 px-2.5 py-1 text-[10px] font-medium tracking-[0.14em] text-white tabular-nums sm:text-[11px]">
            -{card.salePercent}%
          </span>
        )}

        {sells && (
          <div className="absolute end-2 top-2 z-20 transition-opacity duration-300 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100 [&:has([aria-pressed=true])]:opacity-100">
            <WishlistButton productId={product._id} className="h-8! w-8! shadow-none! sm:h-9! sm:w-9!" />
          </div>
        )}

        {/* Phone: two small buttons in the corner */}
        <div className="absolute bottom-2 end-2 z-20 flex gap-1.5 md:hidden">
          <WhatsAppButton slug={product.slug} productName={name} className="h-8! w-8!" />
          {card.canQuickAdd && (
            <button
              type="button"
              onClick={card.openQuickAdd}
              aria-label={t("addToCart")}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-neutral-900 shadow-sm active:scale-95"
            >
              <ShoppingBag className="h-4 w-4" strokeWidth={1.75} />
            </button>
          )}
        </div>

        {/* Desktop: a bar slides up from the photo's foot on hover or keyboard focus */}
        <div className="absolute inset-x-3 bottom-3 z-20 hidden translate-y-[calc(100%+12px)] gap-2 transition-transform duration-300 ease-out group-hover:translate-y-0 focus-within:translate-y-0 md:flex">
          {card.canQuickAdd && (
            <button
              type="button"
              onClick={card.openQuickAdd}
              className="flex h-10 min-w-0 flex-1 items-center justify-center gap-2 bg-white/95 px-3 text-xs font-medium uppercase tracking-[0.14em] text-neutral-900 backdrop-blur-sm transition-colors hover:bg-neutral-900 hover:text-white"
            >
              <ShoppingBag className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              <span className="truncate">{t("addToCart")}</span>
            </button>
          )}
          <WhatsAppButton slug={product.slug} productName={name} className="h-10! w-10! rounded-none!" />
        </div>
      </div>

      <div className="pointer-events-none relative z-20 flex flex-1 flex-col gap-1 px-0.5 pt-3 sm:pt-4">
        <h3
          className="text-[13px] font-normal uppercase leading-snug tracking-[0.08em] text-neutral-900 line-clamp-2 sm:text-[15px]"
          title={name}
        >
          {name}
        </h3>
        {subtitle && (
          <p className="truncate text-[11px] uppercase tracking-[0.06em] text-neutral-400 sm:text-xs">{subtitle}</p>
        )}
        {showPrices && card.displayPrice != null && (
          <p className="mt-auto flex flex-wrap items-baseline gap-x-1.5 pt-1.5 text-sm text-neutral-900 sm:pt-2 sm:text-base">
            {card.priceRange && <span>{t("from")}</span>}
            <span className={`tabular-nums ${card.soldOut ? "text-neutral-400" : ""}`}>
              {formatPrice(card.displayPrice)} {card.currency}
            </span>
            {card.wasPrice != null && (
              <span className="text-xs tabular-nums text-neutral-400 line-through sm:text-sm">{formatPrice(card.wasPrice)}</span>
            )}
          </p>
        )}
      </div>

      {sells && <QuickAddDialog product={product} open={card.quickAddOpen} onClose={card.closeQuickAdd} />}
    </article>
  )
}
