"use client"

import { useTranslation } from "react-i18next"
import { useTheme } from "@mui/material/styles"
import { useSectionByNameQuery } from "@/backend-api/sections/hooks"
import { LocalizedField } from "@/backend-api/globalTypes"
import { localizeMentions } from "@/lib/mentions"

/**
 * Loads a home-page section by its `sectionName` and hands back what every
 * section renders with: the text picker for the current language and the
 * theme colours as CSS variables.
 */
export function useHomeSection(sectionName: string) {
  const { data, isLoading } = useSectionByNameQuery(sectionName)
  // Sections created before `active` existed have no value and stay visible.
  const section = data?.active === false ? undefined : data
  const { i18n } = useTranslation()
  const theme = useTheme()

  const text = (field?: LocalizedField) =>
    field?.[i18n.language] || field?.ar || field?.en || field?.es || ""

  /** Rich text in the current language, its product/category mentions linked in that language too. */
  const html = (field?: LocalizedField) => localizeMentions(text(field), i18n.language)

  const cssVars = {
    "--primary": theme.palette.primary.main,
    "--primary-dark": theme.palette.primary.dark,
    "--on-primary": theme.palette.primary.contrastText,
  } as React.CSSProperties

  return { section, isLoading, text, html, cssVars, isRtl: i18n.dir() === "rtl" }
}

/** True when rich-text HTML has something visible, not just an empty `<p></p>`. */
export const hasHtml = (html: string) => html.replace(/<[^>]*>/g, "").trim().length > 0
