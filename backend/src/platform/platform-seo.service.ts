import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { mkdir, writeFile } from 'fs/promises';
import sharp from 'sharp';
import { TenantConnectionService } from '../common/helpers/dynamic-connection';
import { deleteFile, storeFile, toPublicPath } from '../common/helpers/compress-image';
import { SEO_IMAGES, SEO_TEXT_FIELDS, SeoImage, StoreSeo, StoreSeoTexts } from '../common/tenant/store-seo';

/** Raster only, as for every other upload. */
const FORMATS = new Set(['png', 'jpeg', 'webp', 'heif']);
/** Storefronts may show the replaced image until their caches refresh. */
const OLD_IMAGE_GRACE_MS = 10 * 60_000;

/** A store's search and sharing data: the texts, and the images browsers and social apps show. */
@Injectable()
export class PlatformSeoService {
  constructor(private readonly tenants: TenantConnectionService) {}

  async get(host: string): Promise<StoreSeo> {
    return (await this.find(host)).seo ?? {};
  }

  async saveTexts(host: string, texts: StoreSeoTexts): Promise<StoreSeo> {
    await this.find(host);
    // Plain data only: empty fields would be stored as null.
    const plain = JSON.parse(JSON.stringify(texts)) as StoreSeoTexts;
    return this.write(host, Object.fromEntries(SEO_TEXT_FIELDS.map((f) => [f, plain[f]])));
  }

  async saveImage(host: string, kind: string, input: Buffer | undefined): Promise<StoreSeo> {
    const image = this.kind(kind);
    if (!input?.length) throw new BadRequestException('Choose an image to upload');
    const previous = (await this.find(host)).seo?.[image];

    const { data, ext } = await render(image, input);
    const dir = `./uploads/${host}/brand`;
    await mkdir(dir, { recursive: true });
    const path = `${dir}/${image}-${randomUUID()}${ext}`;
    await writeFile(path, data);
    const stored = toPublicPath(await storeFile(path));

    try {
      const seo = await this.write(host, { [image]: stored });
      this.retire(previous);
      return seo;
    } catch (error) {
      await deleteFile(stored);
      throw error;
    }
  }

  async removeImage(host: string, kind: string): Promise<StoreSeo> {
    const image = this.kind(kind);
    const previous = (await this.find(host)).seo?.[image];
    const seo = await this.write(host, { [image]: undefined });
    this.retire(previous);
    return seo;
  }

  private kind(kind: string): SeoImage {
    if (!(SEO_IMAGES as readonly string[]).includes(kind)) throw new NotFoundException('Unknown image');
    return kind as SeoImage;
  }

  private async find(host: string) {
    const record = (await this.tenants.getRegistry().list()).find((r) => r.host === host);
    if (!record) throw new NotFoundException(`${host} is not registered`);
    if (record.aliasOf) throw new BadRequestException(`${host} is an alias; edit ${record.aliasOf} instead`);
    return record;
  }

  private async write(host: string, fields: Partial<StoreSeo>): Promise<StoreSeo> {
    await this.tenants.getRegistry().setSeo(host, fields);
    await this.tenants.reload();
    return this.get(host);
  }

  private retire(path: string | undefined): void {
    if (path) setTimeout(() => void deleteFile(path), OLD_IMAGE_GRACE_MS).unref();
  }
}

/** Checks an upload suits its use and brings it to the one size that is kept. */
async function render(kind: SeoImage, input: Buffer): Promise<{ data: Buffer; ext: string }> {
  let width: number;
  let height: number;
  try {
    const meta = await sharp(input).metadata();
    if (!FORMATS.has(meta.format)) throw new Error(meta.format);
    // As it will be shown: a phone photo may be stored on its side.
    ({ width, height } = meta.autoOrient);
  } catch {
    throw new BadRequestException('Upload a PNG, JPG, WebP or AVIF image');
  }
  const size = `this one is ${width}×${height}`;
  const image = sharp(input).autoOrient();

  try {
    if (kind === 'icon') {
      if (Math.min(width, height) < 512 || Math.abs(width / height - 1) > 0.02) {
        throw new BadRequestException(`The icon must be square and at least 512×512; ${size}`);
      }
      // Every favicon and app-icon size is made from this one by the storefront.
      return { data: await image.resize(512, 512, { fit: 'cover' }).png().toBuffer(), ext: '.png' };
    }
    if (kind === 'shareImage') {
      const ratio = width / height;
      if (width < 1200 || ratio < 1.8 || ratio > 2) {
        throw new BadRequestException(`The share image must be 1200×630 (or larger, in that shape); ${size}`);
      }
      const data = await image
        .resize(1200, 630, { fit: 'cover' })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 88, mozjpeg: true })
        .toBuffer();
      return { data, ext: '.jpg' };
    }
    if (Math.max(width, height) < 112) throw new BadRequestException(`The logo must be at least 112px; ${size}`);
    const data = await image.resize(1200, 1200, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 90 }).toBuffer();
    return { data, ext: '.webp' };
  } catch (error) {
    if (error instanceof BadRequestException) throw error;
    throw new BadRequestException('The image could not be read; it may be damaged');
  }
}
