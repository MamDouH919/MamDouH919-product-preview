import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsOptional, IsString, Matches, MaxLength, MinLength, ValidateNested } from 'class-validator';

const clean = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : value);
/** An empty optional field means "not set". */
const cleanOptional = (args: { value: unknown }) => clean(args) || undefined;
/** Accepts the whole <meta> tag Google gives, or just its content. */
const verification = (args: { value: unknown }) => {
  const value = cleanOptional(args);
  return typeof value === 'string' ? (/content=["']([^"']+)["']/i.exec(value)?.[1] ?? value) : value;
};

export class LocaleSeoDto {
  @ApiProperty()
  @Transform(clean)
  @IsString()
  @MinLength(1, { message: 'title is required' })
  @MaxLength(120)
  title!: string;

  @ApiPropertyOptional({ example: '%s | Nuxi' })
  @IsOptional()
  @Transform(cleanOptional)
  @IsString()
  @MaxLength(80)
  @Matches(/%s/, { message: 'titleTemplate must contain %s, where the page name goes' })
  titleTemplate?: string;

  @ApiProperty()
  @Transform(clean)
  @IsString()
  @MinLength(1, { message: 'description is required' })
  @MaxLength(400)
  description!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(cleanOptional)
  @IsString()
  @MaxLength(150)
  h1?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(cleanOptional)
  @IsString()
  @MaxLength(150)
  productsHeading?: string;
}

/** One entry per language in SUPPORTED_LANGUAGES. */
export class SeoLocalesDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => LocaleSeoDto)
  en?: LocaleSeoDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => LocaleSeoDto)
  ar?: LocaleSeoDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => LocaleSeoDto)
  es?: LocaleSeoDto;
}

/** Replaces all the store's SEO texts; a field left out is cleared. */
export class SaveSeoDto {
  @ApiProperty()
  @Transform(clean)
  @IsString()
  @MinLength(1, { message: 'siteName is required' })
  @MaxLength(60)
  siteName!: string;

  @ApiProperty({ type: SeoLocalesDto })
  @ValidateNested()
  @Type(() => SeoLocalesDto)
  locales: SeoLocalesDto = new SeoLocalesDto();

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(verification)
  @Matches(/^[\w-]{10,100}$/, { message: 'googleVerification must be the code (or the whole tag) from Search Console' })
  googleVerification?: string;

  @ApiPropertyOptional({ example: 'G-XXXXXXXXXX' })
  @IsOptional()
  @Transform(cleanOptional)
  @Matches(/^G-[A-Z0-9]+$/, { message: 'gaId must look like G-XXXXXXXXXX' })
  gaId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(cleanOptional)
  @Matches(/^\d+$/, { message: 'fbPixelId must be digits only' })
  fbPixelId?: string;
}
