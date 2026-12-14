"use client"

import CustomLink from "@/components/CustomLink"

/** Links inside the store go through the locale-aware link; anything else opens in a new tab. */
export default function SectionLink({ url, className, children }: { url: string; className?: string; children: React.ReactNode }) {
  if (url.startsWith("/")) {
    return <CustomLink href={url} className={className}>{children}</CustomLink>
  }
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  )
}
