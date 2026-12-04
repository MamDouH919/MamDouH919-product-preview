import sharp from "sharp"
import { getTenantSeo } from "@/lib/seo"

/**
 * The store's browser and app icons, each made from the one icon uploaded on
 * the platform dashboard, and the web manifest that lists them. On the store's
 * own domain: search engines and installed apps expect them there.
 */

const PNG: Record<string, { size: number; background?: string; padding?: number }> = {
  "icon-96.png": { size: 96 },
  "icon-192.png": { size: 192 },
  "icon-512.png": { size: 512 },
  // iOS paints transparency black.
  "apple-icon.png": { size: 180, background: "#ffffff" },
  // Android crops to a circle; the padding keeps the mark inside it.
  "maskable-512.png": { size: 512, background: "#ffffff", padding: 52 },
}
const CACHE = "public, max-age=86400, s-maxage=86400"

/** A one-image .ico, which may hold a PNG as it is. */
function ico(png: Buffer, size: number): Buffer {
  const header = Buffer.alloc(22)
  header.writeUInt16LE(1, 2) // an icon
  header.writeUInt16LE(1, 4) // holding one image
  header.writeUInt8(size, 6)
  header.writeUInt8(size, 7)
  header.writeUInt16LE(1, 10)
  header.writeUInt16LE(32, 12)
  header.writeUInt32LE(png.length, 14)
  header.writeUInt32LE(header.length, 18)
  return Buffer.concat([header, png])
}

async function renderPng(source: Buffer, { size, background, padding = 0 }: (typeof PNG)[string]): Promise<Buffer> {
  let image = sharp(source).resize(size - padding * 2, size - padding * 2)
  if (padding) image = image.extend({ top: padding, bottom: padding, left: padding, right: padding, background: background ?? "#ffffff00" })
  if (background) image = image.flatten({ background })
  return image.png().toBuffer()
}

export async function GET(req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params
  const notFound = () => new Response("Not found", { status: 404 })
  const known = file === "manifest.json" || file === "favicon.ico" || Object.hasOwn(PNG, file)
  if (!known) return notFound()

  const tenant = await getTenantSeo()
  if (!tenant.iconUrl) return notFound()

  if (file === "manifest.json") {
    const v = new URL(req.url).search
    const icon = (name: string, size: number, purpose: string) => ({
      src: `/brand/${name}${v}`,
      sizes: `${size}x${size}`,
      type: "image/png",
      purpose,
    })
    return Response.json(
      {
        name: tenant.siteName,
        short_name: tenant.siteName,
        start_url: "/",
        icons: [icon("icon-192.png", 192, "any"), icon("icon-512.png", 512, "any"), icon("maskable-512.png", 512, "maskable")],
        theme_color: "#ffffff",
        background_color: "#ffffff",
        display: "standalone",
      },
      { headers: { "Content-Type": "application/manifest+json", "Cache-Control": CACHE } },
    )
  }

  try {
    const res = await fetch(tenant.iconUrl, { next: { revalidate: 3600 } })
    if (!res.ok) return notFound()
    const source = Buffer.from(await res.arrayBuffer())
    const isIco = file === "favicon.ico"
    const png = await renderPng(source, isIco ? { size: 48 } : PNG[file])
    return new Response(new Uint8Array(isIco ? ico(png, 48) : png), {
      headers: { "Content-Type": isIco ? "image/x-icon" : "image/png", "Cache-Control": CACHE },
    })
  } catch {
    return notFound()
  }
}
