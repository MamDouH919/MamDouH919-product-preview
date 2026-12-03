"use client"

import { use, useEffect, useState } from "react"
import { useSearchParams } from "next/navigation"
import { useProductBySlugQuery, useRelatedProductsQuery } from "@/backend-api/products/hooks"
import { incrementProductView } from "@/backend-api/products/mutations"
import { getBackendUri } from "@/utils/helperFunctions"
import { useTranslation } from "react-i18next"
import { ChevronRight, ShoppingBag, Tag, Package, ArrowLeft } from "lucide-react"
import CustomLink from "@/components/CustomLink"
import ProductCard from "@/components/ProductCard"
import Image from "next/image"
import { useCurrency } from "@/Hooks/useCurrency"
import WhatsAppButton from "@/components/WhatsAppButton"
import AddToCart from "@/features/Cart/AddToCart"
import WishlistButton from "@/features/Wishlist/WishlistButton"
import PolicyLinks from "@/components/PolicyLinks"
import { useTheme, alpha } from "@mui/material/styles"
import ProductReviews from "@/features/Review/ProductReviews"
import Stars from "@/features/Review/Stars"
import RecentlyViewed from "@/features/Product/RecentlyViewed"
import { recordRecentlyViewed } from "@/features/Product/recentlyViewedStore"
import { useStoreModules } from "@/Hooks/useStoreModules"
import { linkedVariantIndex, saleFrom } from "@/lib/productOffer"

function localized(field: Record<string, string | undefined> | undefined, lang: string) {
  if (!field) return ""
  return field[lang] || field["ar"] || field["en"] || field["es"] || ""
}

function DetailSkeleton() {
  return (
    <div className="max-w-6xl mx-auto px-4 py-10">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-10">
        <div className="flex flex-col gap-4">
          <div className="aspect-square bg-gray-200 rounded-2xl animate-pulse" />
          <div className="flex gap-2">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="w-16 h-16 bg-gray-200 rounded-xl animate-pulse" />
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-5">
          <div className="h-5 w-1/3 bg-gray-200 rounded-lg animate-pulse" />
          <div className="h-9 w-4/5 bg-gray-200 rounded-lg animate-pulse" />
          <div className="h-10 w-1/3 bg-gray-200 rounded-lg animate-pulse" />
          <div className="h-20 w-full bg-gray-200 rounded-lg animate-pulse" />
          <div className="h-px w-full bg-gray-200" />
          <div className="h-5 w-2/5 bg-gray-200 rounded-lg animate-pulse" />
          <div className="h-5 w-3/5 bg-gray-200 rounded-lg animate-pulse" />
        </div>
      </div>
    </div>
  )
}

interface Props {
  params: Promise<{ slug: string }>
}

export default function ProductDetailClient({ params }: Props) {
  const { slug: rawSlug } = use(params)
  const slug = decodeURIComponent(rawSlug)
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const [activeImage, setActiveImage] = useState(0)
  const [selectedVariant, setSelectedVariant] = useState<number | null>(null)
  const currency = useCurrency()
  const theme = useTheme()
  const { has, showPrices } = useStoreModules()
  const sells = has("orders")

  const cssVars = {
    "--primary": theme.palette.primary.main,
    "--primary-dark": theme.palette.primary.dark,
    "--primary-10": alpha(theme.palette.primary.main, 0.1),
    "--primary-50": alpha(theme.palette.primary.main, 0.5),
  } as React.CSSProperties

  const { data: product, isLoading, isError } = useProductBySlugQuery(slug)

  // `?size=30ml` or `?variant=<id>` (from shopping feeds and structured data)
  // opens on that variant, so the price shown is the one that was advertised.
  const searchParams = useSearchParams()
  const linkedVariant = linkedVariantIndex(product?.variants, {
    size: searchParams.get("size"),
    variant: searchParams.get("variant"),
  })
  const activeVariant = selectedVariant ?? (linkedVariant >= 0 ? linkedVariant : product?.variants?.length ? 0 : null)
  const { data: related } = useRelatedProductsQuery(product?._id, 4)
  const relatedProducts = related ?? []

  // The strip below leaves this product out itself, so recording it right away is fine.
  useEffect(() => {
    if (product?._id && product.isActive) recordRecentlyViewed(product._id)
  }, [product?._id, product?.isActive])

  useEffect(() => {
    if (!product?.slug) return
    const today = new Date().toISOString().slice(0, 10)
    const storageKey = `product_view_${product.slug}`
    try {
      if (localStorage.getItem(storageKey) === today) return
      localStorage.setItem(storageKey, today)
    } catch {
      // localStorage unavailable (private mode, etc.) — skip dedup, don't block the view
    }
    incrementProductView(product.slug).catch(() => {})
  }, [product?.slug])

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50">
        <div className="bg-white border-b border-gray-100 h-12 animate-pulse" />
        <DetailSkeleton />
      </div>
    )
  }

  if (isError || !product) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center px-4">
          <div className="w-24 h-24 rounded-full bg-gray-100 flex items-center justify-center mx-auto mb-5">
            <ShoppingBag className="w-12 h-12 text-gray-300" />
          </div>
          <p className="text-gray-500 text-lg font-medium mb-4">{t("noData")}</p>
          <CustomLink
            href="/products"
            className="inline-flex items-center gap-2 text-sm text-(--primary) underline underline-offset-4"
          >
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
            {t("backToProducts")}
          </CustomLink>
        </div>
      </div>
    )
  }

  const images = product.images ?? []
  const name = localized(product.name, lang)
  const description = localized(product.description, lang)
  const shortDescription = localized(product.shortDescription, lang)
  const categoryName = localized(product.category?.name, lang)
  const subCategoryName = localized(product.subCategory?.name, lang)

  return (
    <div className="min-h-screen bg-gray-50" style={cssVars}>
      {/* Breadcrumb */}
      <div className="bg-white border-b border-gray-100">
        <div className="max-w-6xl mx-auto px-4 py-3">
          <div className="flex items-center gap-2 text-sm text-gray-500 flex-wrap">
            <CustomLink href="/" className="hover:text-(--primary) transition-colors">
              {t("home")}
            </CustomLink>
            <ChevronRight className="w-4 h-4 shrink-0 rtl:rotate-180" />
            <CustomLink href="/products" className="hover:text-(--primary) transition-colors">
              {t("products")}
            </CustomLink>
            <ChevronRight className="w-4 h-4 shrink-0 rtl:rotate-180" />
            <span className="text-gray-800 font-medium line-clamp-1">{name}</span>
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 py-10">
        {/* Product main section */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 mb-16">
          {/* Image gallery */}
          <div className="flex flex-col gap-4">
            <div className="relative bg-white rounded-2xl overflow-hidden border border-gray-100 shadow-sm aspect-square">
              {images[activeImage] ? (
                <Image
                  src={getBackendUri(images[activeImage])}
                  alt={name}
                  fill
                  // Half of the 72rem (1152px) container on desktop, full width below.
                  sizes="(min-width: 1152px) 556px, (min-width: 1024px) 50vw, 100vw"
                  className="object-cover"
                  priority
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-gray-100">
                  <ShoppingBag className="w-20 h-20 text-gray-300" />
                </div>
              )}
              {images.length > 1 && (
                <span className="absolute bottom-3 inset-e-3 text-xs bg-black/50 text-white px-2.5 py-1 rounded-full backdrop-blur-sm">
                  {activeImage + 1} / {images.length}
                </span>
              )}
            </div>

            {images.length > 1 && (
              <div className="flex gap-2.5 overflow-x-auto pb-1">
                {images.map((img, idx) => (
                  <button
                    key={idx}
                    onClick={() => setActiveImage(idx)}
                    className={`shrink-0 w-16 h-16 rounded-xl overflow-hidden border-2 transition-colors duration-200 ${
                      activeImage === idx
                        ? "border-(--primary) shadow-md"
                        : "border-gray-200 opacity-70 hover:opacity-100 hover:border-gray-300"
                    }`}
                  >
                    <div className="relative w-full h-full">
                      <Image
                        src={getBackendUri(img)}
                        alt={`${name} ${idx + 1}`}
                        fill
                        sizes="64px"
                        className="object-cover"
                      />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Product info */}
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap gap-2">
              {categoryName && (
                <span className="text-xs font-semibold uppercase tracking-wide bg-(--primary-10) text-(--primary) px-3 py-1 rounded-full">
                  {categoryName}
                </span>
              )}
              {subCategoryName && (
                <span className="text-xs font-semibold uppercase tracking-wide bg-gray-100 text-gray-600 px-3 py-1 rounded-full">
                  {subCategoryName}
                </span>
              )}
            </div>

            <h1 className="text-3xl font-bold text-gray-900 leading-tight">{name}</h1>

            {!!product.ratingCount && (
              <a href="#reviews" className="inline-flex items-center gap-2 text-sm text-gray-600 hover:text-(--primary) w-fit">
                <Stars value={product.ratingAverage ?? 0} />
                <span className="font-semibold text-gray-800 tabular-nums">{(product.ratingAverage ?? 0).toFixed(1)}</span>
                <span className="underline underline-offset-4">{t("reviewsCount", { count: product.ratingCount })}</span>
              </a>
            )}

            {(() => {
              // As checkout prices it: a variant without its own price sells at
              // the product's, "was" price included. Same rules as the feed.
              const variant = activeVariant !== null ? product.variants?.[activeVariant] : undefined
              const displayPrice = variant?.price ?? product.price
              const wasPrice = displayPrice != null
                ? saleFrom(displayPrice, variant?.price != null ? variant.compareAtPrice : product.compareAtPrice)
                : undefined
              return showPrices && displayPrice != null ? (
                <div className="flex items-baseline gap-3 flex-wrap">
                  <span className="text-4xl font-bold text-(--primary)">
                    {displayPrice.toLocaleString()} {currency}
                  </span>
                  {wasPrice != null && (
                    <>
                      <span className="text-xl text-gray-400 line-through">
                        {wasPrice.toLocaleString()} {currency}
                      </span>
                      <span className="text-sm font-semibold text-red-600 bg-red-50 rounded-full px-2.5 py-0.5">
                        -{Math.round((1 - displayPrice / wasPrice) * 100)}%
                      </span>
                    </>
                  )}
                </div>
              ) : null
            })()}

            {product.variants?.length > 0 && (
              <div className="flex flex-col gap-2">
                <span className="text-sm font-medium text-gray-500">{t("variants")}</span>
                <div className="flex flex-wrap gap-2">
                  {product.variants.map((variant, i) => (
                    <button
                      key={i}
                      onClick={() => setSelectedVariant(i === activeVariant ? null : i)}
                      className={`flex flex-col items-center px-4 py-2.5 rounded-xl border transition-all duration-200 ${
                        activeVariant === i
                          ? "bg-(--primary) text-white border-(--primary)"
                          : "bg-white text-gray-700 border-gray-200 hover:border-(--primary-50)"
                      }`}
                    >
                      <span className="text-sm font-semibold">{variant.label}</span>
                      {showPrices && variant.price != null && (
                        <span className={`text-xs mt-0.5 ${activeVariant === i ? "text-white/80" : "text-(--primary)"}`}>
                          {variant.price.toLocaleString()} {currency}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {shortDescription && (
              <p className="text-gray-600 leading-relaxed">{shortDescription}</p>
            )}

            <div className="border-t border-gray-100" />

            <div className="flex flex-col gap-3">
              {product.sku && (
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-1.5 text-gray-400 w-20 shrink-0">
                    <Package className="w-4 h-4" />
                    <span className="text-sm">{t("sku")}</span>
                  </div>
                  <span className="text-sm font-medium text-gray-700 bg-gray-50 px-3 py-1 rounded-lg">
                    {product.sku}
                  </span>
                </div>
              )}

              {product.tags && product.tags.length > 0 && (
                <div className="flex items-start gap-3">
                  <div className="flex items-center gap-1.5 text-gray-400 w-20 shrink-0 pt-0.5">
                    <Tag className="w-4 h-4" />
                    <span className="text-sm">{t("tags")}</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {product.tags.map((tag) => (
                      <span
                        key={tag}
                        className="text-xs bg-gray-100 text-gray-600 px-2.5 py-1 rounded-full hover:bg-(--primary-10) hover:text-(--primary) transition-colors"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="mt-auto pt-4 flex flex-col gap-3">
              {sells && (
                <>
                  <AddToCart product={product} variantIndex={activeVariant} />
                  <WishlistButton productId={product._id} variant="full" />
                </>
              )}
              <WhatsAppButton
                slug={product.slug}
                productName={name}
                variant="full"
              />
              {/* Delivery and returns, answered before the shopper has to ask. */}
              <PolicyLinks />
              <CustomLink
                href="/products"
                className="inline-flex items-center gap-2 text-sm text-gray-400 hover:text-(--primary) transition-colors"
              >
                <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
                {t("backToProducts")}
              </CustomLink>
            </div>
          </div>
        </div>

        {description && (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-8 mb-16">
            <div className="flex items-center gap-3 mb-5">
              <span className="w-1 h-6 rounded-full bg-(--primary)" />
              <h2 className="text-xl font-bold text-gray-800">{t("description")}</h2>
            </div>
            <div className="text-gray-600 leading-relaxed whitespace-pre-line">{description}</div>
          </div>
        )}

        <ProductReviews productId={product._id} />

        {relatedProducts.length > 0 && (
          <div>
            <div className="flex items-center gap-3 mb-6">
              <span className="w-1 h-6 rounded-full bg-(--primary)" />
              <h2 className="text-xl font-bold text-gray-800">{t("relatedProducts")}</h2>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-4">
              {relatedProducts.map((related) => (
                <ProductCard key={related._id} product={related} lang={lang} />
              ))}
            </div>
          </div>
        )}

        <RecentlyViewed excludeId={product._id} className="mt-16" />
      </div>
    </div>
  )
}
