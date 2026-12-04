/**
 * Placeholders a page's texts may hold: filled in as the page is shown, so
 * renaming the store in its settings renames it on every page at once.
 */
export const STORE_NAME_PLACEHOLDER = "{{storeName}}"
export const STORE_DESCRIPTION_PLACEHOLDER = "{{storeDescription}}"

type Localized = Record<string, string | undefined>
export type StoreTexts = { siteTitle?: Localized | null; siteDescription?: Localized | null }

const OUR_STORE: Record<string, string> = { ar: "متجرنا", en: "our store", es: "nuestra tienda" }
/** Block fields rendered as HTML; everything else is plain text. */
const HTML_FIELDS = new Set(["content", "answer"])

const pick = (field: Localized | null | undefined, lang: string) =>
  field?.[lang] || field?.ar || field?.en || field?.es || ""

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

export function fillStoreText(text: string, store: StoreTexts | null | undefined, lang: string, html = false): string {
  if (!text.includes("{{")) return text
  const safe = (value: string) => (html ? escapeHtml(value) : value)
  return text
    .replace(/\{\{\s*storeName\s*\}\}/gi, () => safe(pick(store?.siteTitle, lang) || OUR_STORE[lang] || OUR_STORE.en))
    .replace(/\{\{\s*storeDescription\s*\}\}/gi, () => safe(pick(store?.siteDescription, lang)))
}

/** `fillStoreText` on every string inside `value` (a page's blocks). */
export function fillStoreTexts<T>(value: T, store: StoreTexts | null | undefined, lang: string, html = false): T {
  if (typeof value === "string") return fillStoreText(value, store, lang, html) as T
  if (Array.isArray(value)) return value.map((v) => fillStoreTexts(v, store, lang, html)) as T
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, fillStoreTexts(v, store, lang, html || HTML_FIELDS.has(k))]),
    ) as T
  }
  return value
}
