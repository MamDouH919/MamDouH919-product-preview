import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { OrderStatus, PaymentMethod } from '../enums/order-status.enum';

/**
 * A basket line as the client sends it: what and how many, never a price.
 * Prices are always read from the catalogue on the server.
 */
export class OrderItemInputDto {
  @ApiProperty()
  @IsMongoId()
  productId!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsMongoId()
  variantId?: string;

  @ApiProperty({ minimum: 1, maximum: 999 })
  @IsInt()
  @Min(1)
  @Max(999)
  quantity!: number;

  @ApiProperty({ required: false, description: 'The offer (box) this item was picked into' })
  @IsOptional()
  @IsMongoId()
  offerId?: string;

  @ApiProperty({
    required: false,
    description: 'Client-made id shared by the items of one box, so two of the same box stay apart',
  })
  @ValidateIf((o) => !!o.offerId)
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{6,64}$/)
  offerInstance?: string;

  @ApiProperty({ required: false, description: "Index of the box's slot the item fills" })
  @ValidateIf((o) => !!o.offerId)
  @IsInt()
  @Min(0)
  @Max(20)
  offerSlot?: number;
}

export class QuoteOrderDto {
  @ApiProperty({ type: [OrderItemInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => OrderItemInputDto)
  items!: OrderItemInputDto[];

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  couponCode?: string;

  @ApiProperty({ required: false, description: 'Prices delivery to this subzone; omitted until one is chosen' })
  @IsOptional()
  @IsMongoId()
  subZoneId?: string;
}

export class CreateOrderDto extends QuoteOrderDto {
  @ApiProperty({ description: "One of the customer's saved addresses" })
  @IsMongoId()
  addressId!: string;

  @ApiProperty({ required: false, enum: PaymentMethod })
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @ApiProperty({ required: false, enum: ['en', 'ar', 'es'], description: 'Language for order emails' })
  @IsOptional()
  @IsIn(['en', 'ar', 'es'])
  locale?: string;
}

/** The delivery address a guest types at checkout. */
export class GuestShippingAddressDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  fullName!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  phone!: string;

  @ApiProperty({ description: 'A subzone the store delivers to (see GET /delivery-areas)' })
  @IsMongoId()
  subZoneId!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  area?: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  street!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  building?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

/** Checkout without signing in: contact email and address instead of an address id. */
export class CreateGuestOrderDto extends QuoteOrderDto {
  @ApiProperty()
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ type: GuestShippingAddressDto })
  @ValidateNested()
  @Type(() => GuestShippingAddressDto)
  shippingAddress!: GuestShippingAddressDto;

  @ApiProperty({ required: false, enum: PaymentMethod })
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @ApiProperty({ required: false, enum: ['en', 'ar', 'es'], description: 'Language for order emails' })
  @IsOptional()
  @IsIn(['en', 'ar', 'es'])
  locale?: string;
}

/** Looking up an order without signing in. */
export class TrackOrderDto {
  @ApiProperty({ example: 1042 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  orderNumber!: number;

  @ApiProperty({ description: 'The email or phone number the order was placed with' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  contact!: string;
}

export class GuestOrderTokenDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  token!: string;
}

/** Turning a guest order into an account, from its confirmation page. */
export class GuestOrderAccountDto extends GuestOrderTokenDto {
  @ApiProperty({ required: false, minimum: 6, description: 'Needed when the account can be claimed directly' })
  @IsOptional()
  @IsString()
  @MinLength(6)
  password?: string;
}

export class UpdateOrderStatusDto {
  @ApiProperty({ enum: OrderStatus })
  @IsEnum(OrderStatus)
  status!: OrderStatus;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class CancelOrderDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class ExportOrdersDto {
  @ApiProperty({ required: false, enum: PaymentMethod })
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @ApiProperty({ required: false, enum: OrderStatus })
  @IsOptional()
  @IsEnum(OrderStatus)
  status?: OrderStatus;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiProperty({ required: false, description: 'ISO date, inclusive' })
  @IsOptional()
  @IsString()
  from?: string;

  @ApiProperty({ required: false, description: 'ISO date, inclusive' })
  @IsOptional()
  @IsString()
  to?: string;

  @ApiProperty({ required: false, enum: ['en', 'ar', 'es'], description: 'Language for product and area names' })
  @IsOptional()
  @IsIn(['en', 'ar', 'es'])
  lang?: 'en' | 'ar' | 'es';
}

export class QueryOrdersDto {
  @ApiProperty({ required: false, enum: PaymentMethod })
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @ApiProperty({ required: false, enum: OrderStatus })
  @IsOptional()
  @IsEnum(OrderStatus)
  status?: OrderStatus;

  @ApiProperty({
    required: false,
    description: 'Order number, or customer name / phone on the shipping address',
  })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiProperty({ required: false, description: 'ISO date, inclusive' })
  @IsOptional()
  @IsString()
  from?: string;

  @ApiProperty({ required: false, description: 'ISO date, inclusive' })
  @IsOptional()
  @IsString()
  to?: string;

  @ApiProperty({ required: false, default: 1 })
  @IsOptional()
  @Transform(({ value }) => parseInt(value, 10))
  @IsInt()
  @Min(1)
  page?: number;

  @ApiProperty({ required: false, default: 25 })
  @IsOptional()
  @Transform(({ value }) => parseInt(value, 10))
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

/** Swapping units of an order line for another item at the same price. */
export class ExchangeItemDto {
  @ApiProperty({ description: 'Index of the line in the order' })
  @IsInt()
  @Min(0)
  lineIndex!: number;

  @ApiProperty({ minimum: 1, description: 'Units of the line to swap; defaults to all of them' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(999)
  quantity?: number;

  @ApiProperty({ description: 'The replacement product' })
  @IsMongoId()
  productId!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsMongoId()
  variantId?: string;

  @ApiProperty({ description: 'Put the replaced units back on the shelf; false when they are faulty' })
  @IsBoolean()
  restock!: boolean;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
