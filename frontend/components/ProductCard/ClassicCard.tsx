"use client"

import { Plus, Star } from "lucide-react"
import WhatsAppButton from "@/components/WhatsAppButton"
import WishlistButton from "@/features/Wishlist/WishlistButton"
import QuickAddDialog from "@/features/Cart/QuickAddDialog"
import { CardImages, CardLink, CardProps, PriceText, StatusBadge, useProductCard, variantChips } from "./shared"

/** White card, size chips, price with a round add button. */
export default function ClassicCard({ product, lang }: CardProps) {
  const card = useProductCard(product, lang)
  const { t, name, categoryName, sells, showPrices } = card
  // One row of chips at most, so prices line up across the grid.
  const chips = variantChips(card, 2)

  return (
    <article
      style={card.cssVars}
      className="group relative isolate flex h-full flex-col overflow-hidden rounded-2xl bg-white ring-1 ring-inset ring-[#ECECE8] transition-[box-shadow,transform] duration-300 hover:-translate-y-0.5 hover:shadow-[0_24px_44px_-22px_var(--primary-glow)] sm:rounded-[20px]"
    >
      <CardLink card={card} className="rounded-2xl sm:rounded-[20px]" />

      <div className="relative aspect-square w-full shrink-0 overflow-hidden bg-[#F6F6F3]">
        <CardImages card={card} />

        <div className="absolute inset-x-2 top-2 z-20 flex items-start justify-between gap-2 sm:inset-x-3 sm:top-3">
          <div className="min-w-0">
            <StatusBadge card={card} />
          </div>
          {sells && <WishlistButton productId={product._id} className="h-8! w-8! shrink-0 shadow-sm! sm:h-9! sm:w-9!" />}
        </div>

        <div className="absolute bottom-2 end-2 z-20 sm:bottom-3 sm:end-3">
          <WhatsAppButton slug={product.slug} productName={name} className="h-8! w-8! shadow-sm sm:h-9! sm:w-9!" />
        </div>
      </div>

      <div className="pointer-events-none relative z-20 flex flex-1 flex-col gap-1.5 p-3 sm:gap-2 sm:p-4">
        {(categoryName || !!product.ratingCount) && (
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-[11px] font-semibold uppercase tracking-wider text-(--primary)">{categoryName}</span>
            {!!product.ratingCount && (
              <span
                className="flex shrink-0 items-center gap-1 text-xs text-neutral-500"
                aria-label={t("ratingOutOfFive", { rating: (product.ratingAverage ?? 0).toFixed(1) })}
              >
                <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" aria-hidden />
                <span className="font-semibold text-neutral-900 tabular-nums">{(product.ratingAverage ?? 0).toFixed(1)}</span>
                <span className="tabular-nums">({product.ratingCount})</span>
              </span>
            )}
          </div>
        )}

        {/* Two lines are always reserved so chips and prices align across a row */}
        <h3 className="min-h-[2.5em] text-sm font-semibold leading-[1.25] text-neutral-900 line-clamp-2 sm:text-[15px]" title={name}>
          {name}
        </h3>

        {chips.shown.length > 0 && (
          <div className="flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden">
            {chips.shown.map((v) => (
              <span
                key={v._id}
                className="min-w-0 truncate whitespace-nowrap rounded-md bg-[#F6F6F3] px-1.5 py-0.5 text-[10px] font-medium text-neutral-600 ring-1 ring-inset ring-[#ECECE8] sm:px-2 sm:text-[11px]"
              >
                {v.label}
              </span>
            ))}
            {chips.more > 0 && <span className="shrink-0 px-0.5 text-[10px] font-semibold text-neutral-400 sm:text-[11px]">+{chips.more}</span>}
          </div>
        )}

        {(showPrices || sells) && (
          <div className="mt-auto flex items-end justify-between gap-2 pt-2 sm:pt-3">
            {showPrices ? (
              <div className="flex min-w-0 flex-col leading-none text-neutral-900">
                {card.priceRange && (
                  <span className="mb-0.5 text-[10px] font-medium uppercase tracking-[0.08em] text-neutral-400">{t("from")}</span>
                )}
                <PriceText card={card} size="lg" withFrom={false} />
              </div>
            ) : (
              <span />
            )}

            {/* A sold-out card drops the dead button instead of showing it disabled */}
            {card.canQuickAdd && (
              <button
                type="button"
                onClick={card.openQuickAdd}
                aria-label={t("addToCart")}
                title={t("addToCart")}
                className="pointer-events-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-(--primary) text-white shadow-[0_6px_14px_-6px_var(--primary-glow)] transition-[background-color,transform] duration-200 hover:scale-105 hover:bg-(--primary-dark) active:scale-95 sm:h-10 sm:w-10"
              >
                <Plus className="h-[18px] w-[18px] transition-transform duration-300 group-hover:rotate-90" strokeWidth={2.25} />
              </button>
            )}
          </div>
        )}
      </div>

      {sells && <QuickAddDialog product={product} open={card.quickAddOpen} onClose={card.closeQuickAdd} />}
    </article>
  )
}
