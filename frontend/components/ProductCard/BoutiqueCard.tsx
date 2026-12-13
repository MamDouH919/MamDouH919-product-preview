"use client"

import { ShoppingBag } from "lucide-react"
import WhatsAppButton from "@/components/WhatsAppButton"
import WishlistButton from "@/features/Wishlist/WishlistButton"
import QuickAddDialog from "@/features/Cart/QuickAddDialog"
import { CardImages, CardLink, CardProps, PriceText, StatusBadge, useProductCard, variantChips } from "./shared"

/**
 * Centred, framed and calm, with the action spelled out: a full-width
 * "Add to cart" button, which shoppers find faster than an icon.
 */
export default function BoutiqueCard({ product, lang }: CardProps) {
  const card = useProductCard(product, lang)
  const { t, name, sells, showPrices } = card
  const chips = variantChips(card, 3)

  return (
    <article
      style={card.cssVars}
      className="group relative isolate flex h-full flex-col rounded-2xl bg-white p-1.5 ring-1 ring-inset ring-[#ECECE8] transition-shadow duration-300 hover:shadow-[0_22px_40px_-24px_var(--primary-glow)] hover:ring-(--primary-line) sm:rounded-3xl sm:p-2"
    >
      <CardLink card={card} className="rounded-2xl sm:rounded-3xl" />

      <div className="relative aspect-square w-full shrink-0 overflow-hidden rounded-xl bg-[#F6F6F3] sm:rounded-2xl">
        <CardImages card={card} />
        <div className="absolute inset-x-2 top-2 z-20 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <StatusBadge card={card} />
          </div>
          {sells && <WishlistButton productId={product._id} className="h-8! w-8! shrink-0 shadow-sm! sm:h-9! sm:w-9!" />}
        </div>
        <div className="absolute bottom-2 end-2 z-20">
          <WhatsAppButton slug={product.slug} productName={name} className="h-8! w-8! shadow-sm sm:h-9! sm:w-9!" />
        </div>
      </div>

      <div className="pointer-events-none relative z-20 flex flex-1 flex-col items-center gap-1 px-1.5 pb-1.5 pt-3 text-center sm:px-2 sm:pb-2 sm:pt-4">
        {card.categoryName && (
          <span className="max-w-full truncate text-[10px] font-semibold uppercase tracking-[0.16em] text-(--primary) sm:text-[11px]">
            {card.categoryName}
          </span>
        )}
        <h3 className="min-h-[2.5em] text-sm font-semibold leading-[1.25] text-neutral-900 line-clamp-2 sm:text-[15px]" title={name}>
          {name}
        </h3>
        {chips.shown.length > 0 && (
          <p className="max-w-full truncate text-[11px] text-neutral-400 sm:text-xs">
            {chips.shown.map((v) => v.label).join(" · ")}
            {chips.more > 0 && ` +${chips.more}`}
          </p>
        )}
        {showPrices && (
          <PriceText card={card} size="md" className="mt-auto justify-center pt-1.5 text-neutral-900" />
        )}

        {sells && (
          <div className="mt-2 w-full sm:mt-3">
            {card.canQuickAdd ? (
              <button
                type="button"
                onClick={card.openQuickAdd}
                className="pointer-events-auto flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-(--primary) px-2 text-xs font-semibold text-(--primary) transition-colors duration-200 hover:bg-(--primary) hover:text-white active:scale-[0.98] sm:h-10 sm:text-[13px]"
              >
                <ShoppingBag className="h-4 w-4 shrink-0" strokeWidth={2} />
                <span className="truncate">{t("addToCart")}</span>
              </button>
            ) : (
              // Holds the button's place so sold-out cards keep the row's height.
              <span className="flex h-9 w-full items-center justify-center rounded-xl bg-[#F6F6F3] text-xs font-medium text-neutral-400 sm:h-10">
                {card.soldOut ? t("outOfStock") : "—"}
              </span>
            )}
          </div>
        )}
      </div>

      {sells && <QuickAddDialog product={product} open={card.quickAddOpen} onClose={card.closeQuickAdd} />}
    </article>
  )
}
