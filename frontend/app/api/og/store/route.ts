import { readFile } from "node:fs/promises"
import { join } from "node:path"
import sharp from "sharp"
import { fetchBackend, getTenantSeo } from "@/lib/seo"

const WIDTH = 1200
const HEIGHT = 630
const LOGO_BOX = 420
const BAND = 14

async function download(url?: string): Promise<Buffer | undefined> {
  if (!url) return undefined
  try {
    const res = await fetch(url, { next: { revalidate: 3600 } })
    return res.ok ? Buffer.from(await res.arrayBuffer()) : undefined
  } catch {
    return undefined
  }
}

const jpegResponse = (data: Buffer) =>
  new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "public, max-age=86400, s-maxage=86400",
    },
  })

/**
 * The store's share image, 1200×630 JPEG: the one uploaded on the platform
 * dashboard, else its logo centred on white, over a
 * thin band in the store's colour. For every page without its own image (home,
 * categories, products with no photo). The logo itself is square and WebP,
 * which WhatsApp, Facebook and LinkedIn crop badly or skip.
 */
export async function GET() {
  const [tenant, settings] = await Promise.all([
    getTenantSeo(),
    fetchBackend<{ primaryColor?: string }>("/settings", 60),
  ])

  try {
    // Already the right size and format. Unreachable: the logo card instead.
    const ready = await download(tenant.shareImageUrl)
    if (ready) return jpegResponse(ready)

    // The logo uploaded on the platform, else the one shipped with the store's file.
    let logo = await download(tenant.logoUrl)
    if (!logo && tenant.ogImage) logo = await readFile(join(process.cwd(), "public", tenant.ogImage))
    if (!logo) return new Response("Not found", { status: 404 })

    const mark = await sharp(logo)
      .rotate()
      .resize(LOGO_BOX * 2, LOGO_BOX, { fit: "inside", withoutEnlargement: false })
      .png()
      .toBuffer()
    const { width = LOGO_BOX, height = LOGO_BOX } = await sharp(mark).metadata()

    const color = /^#[0-9a-f]{6}$/i.test(settings?.primaryColor ?? "") ? settings!.primaryColor! : "#111111"
    const band = await sharp({ create: { width: WIDTH, height: BAND, channels: 3, background: color } }).png().toBuffer()

    const jpeg = await sharp({ create: { width: WIDTH, height: HEIGHT, channels: 3, background: "#ffffff" } })
      .composite([
        { input: mark, left: Math.round((WIDTH - width) / 2), top: Math.round((HEIGHT - BAND - height) / 2) },
        { input: band, left: 0, top: HEIGHT - BAND },
      ])
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer()

    return jpegResponse(jpeg)
  } catch {
    return new Response("Not found", { status: 404 })
  }
}
