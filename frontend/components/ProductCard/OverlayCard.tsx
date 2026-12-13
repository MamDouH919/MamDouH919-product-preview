"use client"

import { Plus } from "lucide-react"
import WhatsAppButton from "@/components/WhatsAppButton"
import WishlistButton from "@/features/Wishlist/WishlistButton"
import QuickAddDialog from "@/features/Cart/QuickAddDialog"
import { CardImages, CardLink, CardProps, PriceText, StatusBadge, useProductCard } from "./shared"

/** A tall photo with the name and price written over a dark fade at its foot. Suits strong photography. */
export default function OverlayCard({ product, lang }: CardProps) {
  const card = useProductCard(product, lang)
  const { t, name, sells, showPrices } = card
  const sizes = card.variants.length > 1 ? t("productCardSizes", { count: card.variants.length }) : ""

  return (
    <article
      style={card.cssVars}
      className="group relative isolate aspect-[3/4] w-full overflow-hidden rounded-2xl bg-neutral-900 shadow-[0_10px_30px_-18px_rgba(0,0,0,0.5)] transition-shadow duration-300 hover:shadow-[0_26px_50px_-24px_var(--primary-glow)] sm:rounded-3xl"
    >
      <CardLink card={card} className="rounded-2xl sm:rounded-3xl" />
      <CardImages card={card} />

      {/* Fade only under the text, so the top of the photo stays clean */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[11] h-[62%] bg-gradient-to-t from-black/85 via-black/45 to-transparent" />

      <div className="absolute inset-x-2 top-2 z-20 flex items-start justify-between gap-2 sm:inset-x-3 sm:top-3">
        <div className="min-w-0">
          <StatusBadge card={card} tone="light" />
        </div>
        <div className="flex shrink-0 flex-col gap-1.5">
          {sells && <WishlistButton productId={product._id} className="h-8! w-8! shadow-sm! sm:h-9! sm:w-9!" />}
          <WhatsAppButton slug={product.slug} productName={name} className="h-8! w-8! shadow-sm sm:h-9! sm:w-9!" />
        </div>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col gap-1 p-3 text-white sm:p-4">
        {(card.categoryName || sizes) && (
          <p className="truncate text-[10px] font-medium uppercase tracking-[0.14em] text-white/70 sm:text-[11px]">
            {[card.categoryName, sizes].filter(Boolean).join(" · ")}
          </p>
        )}
        <h3 className="text-sm font-semibold leading-tight line-clamp-2 sm:text-base" title={name}>
          {name}
        </h3>
        {(showPrices || card.canQuickAdd) && (
          <div className="mt-1 flex items-center justify-between gap-2">
            {showPrices ? <PriceText card={card} size="md" className="min-w-0 text-white" /> : <span />}
            {card.canQuickAdd && (
              <button
                type="button"
                onClick={card.openQuickAdd}
                aria-label={t("addToCart")}
                title={t("addToCart")}
                className="pointer-events-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-neutral-900 transition-[background-color,color,transform] duration-200 hover:bg-(--primary) hover:text-white active:scale-95 sm:h-10 sm:w-10"
              >
                <Plus className="h-[18px] w-[18px]" strokeWidth={2.25} />
              </button>
            )}
          </div>
        )}
      </div>

      {sells && <QuickAddDialog product={product} open={card.quickAddOpen} onClose={card.closeQuickAdd} />}
    </article>
  )
}
