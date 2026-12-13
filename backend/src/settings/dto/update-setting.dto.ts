import { Type } from 'class-transformer';
import { IsArray, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { LocalizedFieldDto } from '../../common/dto/localized-field.dto';
import { CURRENCIES } from '../../common/money/money';
import { SUPPORTED_COUNTRIES } from '../../price-list/data';
import { BannerStyle, ContentLanguages, ProductCardStyle } from '../schemas/setting.schema';

export class SocialMediaItemDto {
  @IsString()
  key!: string;

  @IsString()
  value!: string;
}

export class UpdateSettingDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => LocalizedFieldDto)
  siteTitle?: LocalizedFieldDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => LocalizedFieldDto)
  siteDescription?: LocalizedFieldDto;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  whatsapp?: string;

  @IsOptional()
  @IsString()
  landLine?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SocialMediaItemDto)
  socialMedia?: SocialMediaItemDto[];

  @IsOptional()
  @IsIn(SUPPORTED_COUNTRIES)
  country?: string;

  @IsOptional()
  @IsIn(Object.keys(CURRENCIES))
  currencyCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;

  // Arrives as a form-data string; validated as a number, stored by Mongoose's cast.
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(365)
  returnWindowDays?: number;

  @IsOptional()
  @IsIn(Object.values(BannerStyle))
  bannerStyle?: BannerStyle;

  @IsOptional()
  @IsIn(Object.values(ProductCardStyle))
  productCardStyle?: ProductCardStyle;

  // Arrives as the form-data string "true" or "false".
  @IsOptional()
  @IsIn([true, false, 'true', 'false'])
  showPrices?: boolean | 'true' | 'false';

  @IsOptional()
  @IsIn(Object.values(ContentLanguages))
  contentLanguages?: ContentLanguages;

  // Form-data strings "true" / "false"; super admin only.
  @IsOptional()
  @IsIn([true, false, 'true', 'false'])
  costPlus5Percent?: boolean | 'true' | 'false';

  @IsOptional()
  @IsIn([true, false, 'true', 'false'])
  costPlus15Percent?: boolean | 'true' | 'false';

  // Form-data strings "true" / "false".
  @IsOptional()
  @IsIn([true, false, 'true', 'false'])
  preorderEnabled?: boolean | 'true' | 'false';
}
