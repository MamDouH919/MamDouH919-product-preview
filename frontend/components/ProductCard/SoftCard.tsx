"use client"

import { Plus } from "lucide-react"
import WhatsAppButton from "@/components/WhatsAppButton"
import WishlistButton from "@/features/Wishlist/WishlistButton"
import QuickAddDialog from "@/features/Cart/QuickAddDialog"
import { CardImages, CardLink, CardProps, PriceText, StatusBadge, useProductCard, variantChips } from "./shared"

/** A card tinted with the store's colour, the photo inset like a tile, the price on a tag over it. */
export default function SoftCard({ product, lang }: CardProps) {
  const card = useProductCard(product, lang)
  const { t, name, sells, showPrices } = card
  const chips = variantChips(card, 2)

  return (
    <article
      style={card.cssVars}
      className="group relative isolate flex h-full flex-col rounded-[22px] bg-(--primary-soft) p-1.5 transition-[background-color,transform] duration-300 hover:-translate-y-0.5 sm:rounded-[28px] sm:p-2"
    >
      <CardLink card={card} className="rounded-[22px] sm:rounded-[28px]" />

      <div className="relative aspect-square w-full shrink-0 overflow-hidden rounded-2xl bg-white sm:rounded-[22px]">
        <CardImages card={card} />

        <div className="absolute inset-x-2 top-2 z-20 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <StatusBadge card={card} />
          </div>
          {sells && <WishlistButton productId={product._id} className="h-8! w-8! shrink-0 shadow-sm! sm:h-9! sm:w-9!" />}
        </div>

        {showPrices && card.displayPrice != null && (
          <div className="pointer-events-none absolute bottom-2 start-2 z-20 max-w-[calc(100%-1rem)] rounded-full bg-white/90 px-2.5 py-1 text-neutral-900 shadow-sm backdrop-blur-sm sm:px-3">
            <PriceText card={card} size="sm" className="flex-nowrap whitespace-nowrap" />
          </div>
        )}
      </div>

      <div className="pointer-events-none relative z-20 flex flex-1 flex-col gap-1 px-1.5 pb-1 pt-2.5 sm:px-2 sm:pt-3">
        {card.categoryName && (
          <span className="truncate text-[10px] font-semibold uppercase tracking-[0.12em] text-(--primary) sm:text-[11px]">
            {card.categoryName}
          </span>
        )}
        <h3 className="min-h-[2.5em] text-sm font-semibold leading-[1.25] text-neutral-900 line-clamp-2 sm:text-[15px]" title={name}>
          {name}
        </h3>

        <div className="mt-auto flex items-center justify-between gap-1.5 pt-1.5">
          <div className="flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden">
            {chips.shown.map((v) => (
              <span
                key={v._id}
                className="min-w-0 truncate whitespace-nowrap rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-neutral-600 sm:text-[11px]"
              >
                {v.label}
              </span>
            ))}
            {chips.more > 0 && <span className="shrink-0 text-[10px] font-semibold text-neutral-500 sm:text-[11px]">+{chips.more}</span>}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <span className="pointer-events-auto">
              <WhatsAppButton slug={product.slug} productName={name} className="h-8! w-8! sm:h-9! sm:w-9!" />
            </span>
            {card.canQuickAdd && (
              <button
                type="button"
                onClick={card.openQuickAdd}
                aria-label={t("addToCart")}
                title={t("addToCart")}
                className="pointer-events-auto flex h-8 w-8 items-center justify-center rounded-full bg-neutral-900 text-white transition-[background-color,transform] duration-200 hover:bg-(--primary) active:scale-95 sm:h-9 sm:w-9"
              >
                <Plus className="h-4 w-4" strokeWidth={2.25} />
              </button>
            )}
          </div>
        </div>
      </div>

      {sells && <QuickAddDialog product={product} open={card.quickAddOpen} onClose={card.closeQuickAdd} />}
    </article>
  )
}
