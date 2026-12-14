import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class SavedCartItemDto {
  @ApiProperty()
  @IsMongoId()
  productId!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsMongoId()
  variantId?: string;

  @ApiProperty({ minimum: 1, maximum: 999 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(999)
  quantity!: number;
}

export class SavedBoxItemDto extends SavedCartItemDto {
  @ApiProperty({ minimum: 0 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(20)
  slot!: number;
}

export class SavedBoxDto {
  @ApiProperty()
  @IsMongoId()
  offerId!: string;

  @ApiProperty()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{6,64}$/)
  instance!: string;

  @ApiProperty({ type: [SavedBoxItemDto] })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SavedBoxItemDto)
  items!: SavedBoxItemDto[];
}

export class SaveCartDto {
  @ApiProperty({ type: [SavedCartItemDto] })
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => SavedCartItemDto)
  items!: SavedCartItemDto[];

  @ApiProperty({ required: false, type: [SavedBoxDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => SavedBoxDto)
  boxes?: SavedBoxDto[];

  @ApiProperty({ required: false, enum: ['en', 'ar', 'es'] })
  @IsOptional()
  @IsIn(['en', 'ar', 'es'])
  locale?: string;
}

export class CartRemindersOptOutDto {
  @ApiProperty()
  @IsString()
  token!: string;
}
