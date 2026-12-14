import { Module } from '@nestjs/common';
import { OffersService } from './offers.service';
import { OffersController } from './offers.controller';
import { Offer, OfferSchema } from './schemas/offer.schema';
import { Product, ProductSchema } from '../products/schemas/product.schema';
import { AuthModule } from '../auth/auth.module';
import { tenantModelProvider } from '../common/tenant/tenant-model.provider';

@Module({
  imports: [AuthModule],
  controllers: [OffersController],
  providers: [
    OffersService,
    tenantModelProvider(Offer.name, OfferSchema),
    // Read-only here: the items a box can hold.
    tenantModelProvider(Product.name, ProductSchema),
  ],
  exports: [OffersService],
})
export class OffersModule {}
