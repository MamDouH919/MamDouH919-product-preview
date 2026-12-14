import { ApiProperty, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsMongoId,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { LocalizedFieldDto } from '../../common/dto/localized-field.dto';
import { IsSlug } from '../../common/helpers/slug';
import { OfferBannerPlacement, OfferHomeStyle, OfferPricingType } from '../schemas/offer.schema';

export class OfferVariantRefDto {
  @ApiProperty()
  @IsMongoId()
  product!: string;

  @ApiProperty()
  @IsMongoId()
  variantId!: string;
}

export class OfferSlotDto {
  @ApiProperty({ required: false, type: LocalizedFieldDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => LocalizedFieldDto)
  title?: LocalizedFieldDto;

  @ApiProperty({ minimum: 1, maximum: 50 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  quantity!: number;

  @ApiProperty({ required: false, default: true })
  @IsOptional()
  @IsBoolean()
  allowDuplicates?: boolean;

  @ApiProperty({ required: false, type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsMongoId({ each: true })
  products?: string[];

  @ApiProperty({ required: false, type: [OfferVariantRefDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => OfferVariantRefDto)
  variants?: OfferVariantRefDto[];

  @ApiProperty({ required: false, type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsMongoId({ each: true })
  categories?: string[];

  @ApiProperty({ required: false, type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsMongoId({ each: true })
  subCategories?: string[];
}

export class OfferSurchargeDto {
  @ApiProperty()
  @IsMongoId()
  product!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsMongoId()
  variantId?: string;

  @ApiProperty()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  amount!: number;
}

export class CreateOfferDto {
  @ApiProperty({ type: LocalizedFieldDto })
  @ValidateNested()
  @Type(() => LocalizedFieldDto)
  name!: LocalizedFieldDto;

  @ApiProperty({ required: false, type: LocalizedFieldDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => LocalizedFieldDto)
  description?: LocalizedFieldDto;

  @ApiProperty({ required: false, description: 'Made from the name when empty' })
  @IsOptional()
  @IsSlug()
  slug?: string;

  @ApiProperty({ type: [OfferSlotDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => OfferSlotDto)
  slots!: OfferSlotDto[];

  @ApiProperty({ enum: OfferPricingType })
  @IsEnum(OfferPricingType)
  pricingType!: OfferPricingType;

  @ApiProperty({ description: 'Box price, percent off (1–100) or amount off' })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @ValidateIf((o) => o.pricingType === OfferPricingType.PERCENTAGE)
  @Max(100)
  value!: number;

  @ApiProperty({ required: false, type: [OfferSurchargeDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => OfferSurchargeDto)
  surcharges?: OfferSurchargeDto[];

  @ApiProperty({ required: false, default: false })
  @IsOptional()
  @IsBoolean()
  allowCoupons?: boolean;

  @ApiProperty({ required: false, nullable: true })
  @IsOptional()
  @IsDateString()
  startsAt?: string | null;

  @ApiProperty({ required: false, nullable: true })
  @IsOptional()
  @IsDateString()
  expiresAt?: string | null;

  @ApiProperty({ required: false, nullable: true })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  usageLimit?: number | null;

  @ApiProperty({ required: false, default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiProperty({ required: false, default: true })
  @IsOptional()
  @IsBoolean()
  showOnHome?: boolean;

  /** On the home page, a card in "Box deals" or the box's banner; the banner's content is set apart. */
  @ApiProperty({ enum: OfferHomeStyle, required: false })
  @IsOptional()
  @IsEnum(OfferHomeStyle)
  homeStyle?: OfferHomeStyle;

  @ApiProperty({ required: false, default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  order?: number;
}

export class UpdateOfferDto extends PartialType(CreateOfferDto) {}

/** A box's home page banner. Empty texts and link fall back to the box's own. */
export class OfferBannerDto {
  /** Show the box as this banner on the home page instead of a card. */
  @ApiProperty()
  @IsBoolean()
  enabled!: boolean;

  @ApiProperty({ enum: OfferBannerPlacement })
  @IsEnum(OfferBannerPlacement)
  placement!: OfferBannerPlacement;

  @ApiProperty({ required: false })
  @IsOptional()
  @ValidateNested()
  @Type(() => LocalizedFieldDto)
  title?: LocalizedFieldDto;

  @ApiProperty({ required: false })
  @IsOptional()
  @ValidateNested()
  @Type(() => LocalizedFieldDto)
  description?: LocalizedFieldDto;

  @ApiProperty({ required: false })
  @IsOptional()
  @ValidateNested()
  @Type(() => LocalizedFieldDto)
  buttonLabel?: LocalizedFieldDto;

  /** A path in the store ("/offers/summer-box") or an http(s) URL; empty for the box's page. */
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Matches(/^$|^\/(?!\/)|^https?:\/\//i, { message: 'link must be a path starting with / or an http(s) URL' })
  link?: string;
}
