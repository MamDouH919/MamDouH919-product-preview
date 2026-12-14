import { Schema } from 'mongoose';
import { User, UserSchema } from '../../auth/schemas/user.schema';
import { RefreshToken, RefreshTokenSchema } from '../../auth/schemas/refresh-schema.schema';
import { Otp, OtpSchema } from '../../auth/schemas/otp.schema';
import { ResetToken, ResetTokenSchema } from '../../auth/schemas/reset-token.schema';
import { Role, RoleSchema } from '../../roles/schemas/role.schema';
import { Category, CategorySchema } from '../../categories/schemas/category.schema';
import { SubCategory, SubCategorySchema } from '../../sub-categories/schemas/sub-category.schema';
import { Section, SectionSchema } from '../../sections/schemas/section.schema';
import { Banner, BannerSchema } from '../../banners/schemas/banner.schema';
import { Subscribe, SubscribeSchema } from '../../subscribe/schemas/subscribe.schema';
import { Setting, SettingSchema } from '../../settings/schemas/setting.schema';
import { Product, ProductSchema } from '../../products/schemas/product.schema';
import { DeletedProduct, DeletedProductSchema } from '../../products/schemas/deleted-product.schema';
import { StockMovement, StockMovementSchema } from '../../inventory/schemas/stock-movement.schema';
import { Warehouse, WarehouseSchema } from '../../inventory/schemas/warehouse.schema';
import { StockTransfer, StockTransferSchema } from '../../inventory/schemas/stock-transfer.schema';
import { Customer, CustomerSchema } from '../../customers/schemas/customer.schema';
import { Order, OrderSchema } from '../../orders/schemas/order.schema';
import { Counter, CounterSchema } from '../../orders/schemas/counter.schema';
import { Coupon, CouponSchema } from '../../coupons/schemas/coupon.schema';
import { CouponUsage, CouponUsageSchema } from '../../coupons/schemas/coupon-usage.schema';
import { Offer, OfferSchema } from '../../offers/schemas/offer.schema';
import { JournalEntry, JournalEntrySchema } from '../../finance/schemas/journal-entry.schema';
import { Payment, PaymentSchema } from '../../finance/schemas/payment.schema';
import { LedgerAccount, LedgerAccountSchema } from '../../finance/schemas/ledger-account.schema';
import { Refund, RefundSchema } from '../../refunds/schemas/refund.schema';
import { Supplier, SupplierSchema } from '../../purchasing/schemas/supplier.schema';
import { Purchase, PurchaseSchema } from '../../purchasing/schemas/purchase.schema';
import { PurchaseReturn, PurchaseReturnSchema } from '../../purchasing/schemas/purchase-return.schema';
import { SupplierPayment, SupplierPaymentSchema } from '../../purchasing/schemas/supplier-payment.schema';
import { Courier, CourierSchema } from '../../couriers/schemas/courier.schema';
import { CourierSettlement, CourierSettlementSchema } from '../../couriers/schemas/courier-settlement.schema';
import { Expense, ExpenseSchema } from '../../expenses/schemas/expense.schema';
import { MoneyAccount, MoneyAccountSchema } from '../../money-accounts/schemas/money-account.schema';
import { MoneyTransfer, MoneyTransferSchema } from '../../money-accounts/schemas/money-transfer.schema';
import { Page, PageSchema } from '../../pages/schemas/page.schema';
import { Zone, ZoneSchema, SubZone, SubZoneSchema } from '../../price-list/schemas/zone.schema';
import { DeliveryPrice, DeliveryPriceSchema } from '../../price-list/schemas/delivery-price.schema';
import { ReturnRequest, ReturnRequestSchema } from '../../returns/schemas/return-request.schema';
import { ActivityLog, ActivityLogSchema } from '../../activity-log/schemas/activity-log.schema';
import { Review, ReviewSchema } from '../../reviews/schemas/review.schema';
import { MailSetting, MailSettingSchema } from '../../mail/schemas/mail-setting.schema';
import { PaymentGatewaySetting, PaymentGatewaySettingSchema } from '../../online-payments/schemas/payment-gateway-setting.schema';
import { PaymentAttempt, PaymentAttemptSchema } from '../../online-payments/schemas/payment-attempt.schema';
import { GatewayPayout, GatewayPayoutSchema } from '../../online-payments/schemas/gateway-payout.schema';
import {
  CustomerRefreshToken,
  CustomerRefreshTokenSchema,
  CustomerResetToken,
  CustomerResetTokenSchema,
} from '../../customer-auth/schemas/customer-token.schema';

/**
 * Every model the app uses. All of these are registered on a tenant
 * connection the moment it is opened, so cross-model `.populate()` calls
 * always find the referenced schema on the same connection.
 */
export const tenantSchemas: { name: string; schema: Schema }[] = [
  { name: User.name, schema: UserSchema },
  { name: RefreshToken.name, schema: RefreshTokenSchema },
  { name: Otp.name, schema: OtpSchema },
  { name: ResetToken.name, schema: ResetTokenSchema },
  { name: Role.name, schema: RoleSchema },
  { name: Category.name, schema: CategorySchema },
  { name: SubCategory.name, schema: SubCategorySchema },
  { name: Section.name, schema: SectionSchema },
  { name: Banner.name, schema: BannerSchema },
  { name: Subscribe.name, schema: SubscribeSchema },
  { name: Setting.name, schema: SettingSchema },
  { name: Product.name, schema: ProductSchema },
  { name: DeletedProduct.name, schema: DeletedProductSchema },
  { name: StockMovement.name, schema: StockMovementSchema },
  { name: Warehouse.name, schema: WarehouseSchema },
  { name: StockTransfer.name, schema: StockTransferSchema },
  { name: Customer.name, schema: CustomerSchema },
  { name: CustomerRefreshToken.name, schema: CustomerRefreshTokenSchema },
  { name: CustomerResetToken.name, schema: CustomerResetTokenSchema },
  { name: Order.name, schema: OrderSchema },
  { name: Counter.name, schema: CounterSchema },
  { name: Coupon.name, schema: CouponSchema },
  { name: CouponUsage.name, schema: CouponUsageSchema },
  { name: Offer.name, schema: OfferSchema },
  { name: JournalEntry.name, schema: JournalEntrySchema },
  { name: Payment.name, schema: PaymentSchema },
  { name: LedgerAccount.name, schema: LedgerAccountSchema },
  { name: Refund.name, schema: RefundSchema },
  { name: Supplier.name, schema: SupplierSchema },
  { name: Purchase.name, schema: PurchaseSchema },
  { name: PurchaseReturn.name, schema: PurchaseReturnSchema },
  { name: SupplierPayment.name, schema: SupplierPaymentSchema },
  { name: Courier.name, schema: CourierSchema },
  { name: CourierSettlement.name, schema: CourierSettlementSchema },
  { name: Expense.name, schema: ExpenseSchema },
  { name: MoneyAccount.name, schema: MoneyAccountSchema },
  { name: MoneyTransfer.name, schema: MoneyTransferSchema },
  { name: Page.name, schema: PageSchema },
  { name: MailSetting.name, schema: MailSettingSchema },
  { name: PaymentGatewaySetting.name, schema: PaymentGatewaySettingSchema },
  { name: PaymentAttempt.name, schema: PaymentAttemptSchema },
  { name: GatewayPayout.name, schema: GatewayPayoutSchema },
  { name: Zone.name, schema: ZoneSchema },
  { name: SubZone.name, schema: SubZoneSchema },
  { name: DeliveryPrice.name, schema: DeliveryPriceSchema },
  { name: Review.name, schema: ReviewSchema },
  { name: ReturnRequest.name, schema: ReturnRequestSchema },
  { name: ActivityLog.name, schema: ActivityLogSchema },
];
