import { Module } from '@nestjs/common';
import { OrdersService } from './orders.service';
import {
  CustomerOrdersController,
  GuestOrdersController,
  OrderQuoteController,
  OrderTrackingController,
  OrdersController,
} from './orders.controller';
import { Order, OrderSchema } from './schemas/order.schema';
import { Counter, CounterSchema } from './schemas/counter.schema';
import { Product, ProductSchema } from '../products/schemas/product.schema';
import { Setting, SettingSchema } from '../settings/schemas/setting.schema';
import { AuthModule } from '../auth/auth.module';
import { InventoryModule } from '../inventory/inventory.module';
import { CustomersModule } from '../customers/customers.module';
import { CouponsModule } from '../coupons/coupons.module';
import { OffersModule } from '../offers/offers.module';
import { CustomerAuthModule } from '../customer-auth/customer-auth.module';
import { MailModule } from '../mail/mail.module';
import { OrderNotificationsService } from './order-notifications.service';
import { OrderExchangeService } from './order-exchange.service';
import { ReturnRequest, ReturnRequestSchema } from '../returns/schemas/return-request.schema';
import { Refund, RefundSchema } from '../refunds/schemas/refund.schema';
import { CustomerAuthGuard } from '../guards/customer-auth.guard';
import { PriceListModule } from '../price-list/price-list.module';
import { tenantModelProvider } from '../common/tenant/tenant-model.provider';
import { FinanceModule } from '../finance/finance.module';
import { OnlinePaymentsModule } from '../online-payments/online-payments.module';
import { OnlineOrderExpiryWorker } from './online-order-expiry.worker';
import { OnlineOrderExpiryScheduler } from './online-order-expiry.scheduler';

@Module({
  imports: [
    AuthModule,
    InventoryModule,
    CustomersModule,
    CustomerAuthModule,
    CouponsModule,
    OffersModule,
    PriceListModule,
    MailModule,
    FinanceModule,
    OnlinePaymentsModule,
  ],
  // Order matters: `/orders/quote`, `/orders/guest` and `/orders/me` must
  // register before `GET /orders/:id`, or "me" would be read as an order id.
  controllers: [
    OrderQuoteController,
    OrderTrackingController,
    GuestOrdersController,
    CustomerOrdersController,
    OrdersController,
  ],
  providers: [
    OrdersService,
    OrderExchangeService,
    OrderNotificationsService,
    CustomerAuthGuard,
    OnlineOrderExpiryWorker,
    OnlineOrderExpiryScheduler,
    tenantModelProvider(Order.name, OrderSchema),
    tenantModelProvider(Counter.name, CounterSchema),
    tenantModelProvider(Product.name, ProductSchema),
    tenantModelProvider(Setting.name, SettingSchema),
    // Read-only here: an exchange refuses lines being returned or refunded.
    tenantModelProvider(ReturnRequest.name, ReturnRequestSchema),
    tenantModelProvider(Refund.name, RefundSchema),
  ],
})
export class OrdersModule {}
