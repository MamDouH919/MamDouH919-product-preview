import { OrderPaymentStatus } from "../finance/types";
import { LocalizedField } from "../globalTypes";
import { CouponErrorCode, CouponType } from "../coupons/types";
import { OfferIssue } from "../offers/types";

export type AppliedCoupon = { code: string; type: CouponType; value: number };

export type OrderStatus = "pending" | "confirmed" | "shipped" | "delivered" | "cancelled";

export const ORDER_STATUSES: OrderStatus[] = [
  "pending",
  "confirmed",
  "shipped",
  "delivered",
  "cancelled",
];

/** Mirrors ORDER_TRANSITIONS on the server — which buttons an admin is offered. */
export const NEXT_STATUSES: Record<OrderStatus, OrderStatus[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["shipped", "cancelled"],
  shipped: ["delivered", "cancelled"],
  delivered: [],
  cancelled: [],
};

export type PaymentMethod = "cash_on_delivery" | "online";

export type OrderItemInput = {
  productId: string;
  variantId?: string;
  quantity: number;
  /** Set on the items of a box. */
  offerId?: string;
  offerInstance?: string;
  offerSlot?: number;
};

export type QuoteIssue = "unavailable" | "no_price" | "insufficient_stock";

export type QuoteLine = {
  productId: string;
  variantId?: string;
  name?: LocalizedField;
  variantLabel?: string;
  sku?: string;
  image?: string;
  slug?: string;
  unitPrice?: number;
  quantity: number;
  lineTotal: number;
  available: number | null;
  /** Units that can be pre-ordered on top of `available`, when the store takes pre-orders. */
  preorderAvailable?: number;
  /** Of `quantity`, how many would be pre-ordered. */
  preorderQuantity?: number;
  issue?: QuoteIssue;
  offerId?: string;
  offerInstance?: string;
  offerSlot?: number;
};

/** A box in the basket, priced by the server. */
export type QuoteBox = {
  instance: string;
  offerId: string;
  name?: LocalizedField;
  slug?: string;
  /** The items at their own prices, the extra for pricier items, and what the box comes to. */
  base: number;
  surcharge: number;
  price: number;
  discount: number;
  allowCoupons: boolean;
  issue?: OfferIssue;
};

export type Quote = {
  items: QuoteLine[];
  boxes: QuoteBox[];
  subtotal: number;
  /** Everything taken off: boxes and coupon. */
  discount: number;
  offerDiscount: number;
  couponDiscount: number;
  coupon?: AppliedCoupon;
  /** Why the requested coupon doesn't apply; the rest of the quote still stands. */
  couponError?: { code: CouponErrorCode; minSubtotal?: number };
  /** `pending` until an area is chosen; `shippingFee` is 0 unless `available`. */
  delivery: "pending" | "available" | "unavailable";
  shippingFee: number;
  total: number;
  currency?: LocalizedField;
  valid: boolean;
};

export type OrderItem = {
  product: string;
  variantId?: string;
  name: LocalizedField;
  variantLabel?: string;
  sku?: string;
  image?: string;
  slug?: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  /** Units sold ahead of stock — they arrive by a transfer from another warehouse. */
  preorderQuantity?: number;
  /** Set when the line is part of a box. */
  offer?: { id: string; instance: string; slot: number; name: LocalizedField };
  /** Units of the line refunded so far. */
  refundedQty?: number;
};

/** One side of an exchange: the item as it was named then. */
export type ExchangedItem = { product: string; variantId?: string; name: LocalizedField; variantLabel?: string; sku?: string };

/** Units of a line swapped for another item at the same price. */
export type OrderExchange = {
  _id: string;
  lineIndex: number;
  newLineIndex: number;
  quantity: number;
  from: ExchangedItem;
  to: ExchangedItem;
  /** Whether the replaced units went back on the shelf (false: faulty, written off). Staff only. */
  restocked?: boolean;
  /** Staff only. */
  note?: string;
  at: string;
};

export type ExchangePayload = {
  lineIndex: number;
  quantity?: number;
  productId: string;
  variantId?: string;
  restock: boolean;
  note?: string;
};

/** A box as it was sold. */
export type OrderOffer = {
  id: string;
  instance: string;
  name: LocalizedField;
  slug?: string;
  priceMinor: number;
  baseMinor: number;
  discountMinor: number;
};

export type ShippingAddress = {
  fullName: string;
  phone: string;
  zoneName?: LocalizedField;
  subZoneName?: LocalizedField;
  /** Only on orders placed before the price list existed. */
  city?: string;
  area?: string;
  street: string;
  building?: string;
  notes?: string;
};

export type OrderStatusChange = {
  status: OrderStatus;
  note?: string;
  by?: { _id: string; name: string; email: string } | string;
  at: string;
};

export type Order = {
  _id: string;
  orderNumber: number;
  customer: { _id: string; name: string; email: string; phone?: string } | string;
  items: OrderItem[];
  shippingAddress: ShippingAddress;
  subtotal: number;
  discount?: number;
  coupon?: AppliedCoupon;
  /** Boxes in the order, and what of `discount` they took off. */
  offers?: OrderOffer[];
  offerDiscount?: number;
  /** Units swapped for other items, oldest first. */
  exchanges?: OrderExchange[];
  shippingFee: number;
  total: number;
  /** Given back through refunded returns. */
  refundedTotal?: number;
  currency?: LocalizedField;
  paymentMethod: PaymentMethod;
  /** Only on the answer to placing an order paid online: where to send the customer to pay. */
  paymentUrl?: string;
  /** The order was placed but the payment page could not be opened; it can be paid from the order page. */
  paymentFailed?: boolean;
  /** What has been paid — separate from `status`: delivered is not paid. */
  paymentStatus?: OrderPaymentStatus;
  /** Exact amount in minor units (piastres); absent on orders placed before the books. */
  totalMinor?: number;
  deliveredAt?: string;
  /** When the sale was posted to the books. */
  bookedAt?: string;
  status: OrderStatus;
  statusHistory?: OrderStatusChange[];
  /** Some units were pre-ordered: it can't ship until they're transferred to the main warehouse. */
  preorder?: boolean;
  notes?: string;
  createdAt: string;
};

export type OrdersResponse = {
  data: Order[];
  total: number;
  page: number;
  limit: number;
};

export type OrderFilters = {
  status?: OrderStatus;
  search?: string;
  paymentMethod?: "online" | "cash_on_delivery";
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
};

/** See GuestAccountStatus on the server. */
export type GuestAccountStatus = "claimable" | "guest" | "registered";

export type GuestOrder = Order & { account: GuestAccountStatus };

export type CreateGuestOrderPayload = {
  items: OrderItemInput[];
  email: string;
  shippingAddress: {
    fullName: string;
    phone: string;
    subZoneId: string;
    area?: string;
    street: string;
    building?: string;
    notes?: string;
  };
  paymentMethod?: PaymentMethod;
  notes?: string;
  couponCode?: string;
  locale?: string;
};

export type GuestOrderResponse = {
  order: Order;
  /** The secret that opens the order's confirmation page without signing in. */
  token: string;
  account: GuestAccountStatus;
};

export type CreateOrderPayload = {
  items: OrderItemInput[];
  addressId: string;
  paymentMethod?: PaymentMethod;
  notes?: string;
  couponCode?: string;
  /** Language the order emails are written in. */
  locale?: string;
};

/** What the public tracking form returns — no street, phone or guest token. */
export type TrackedOrder = {
  _id: string;
  orderNumber: number;
  status: OrderStatus;
  createdAt: string;
  statusHistory: OrderStatusChange[];
  items: Pick<OrderItem, "name" | "variantLabel" | "image" | "slug" | "quantity" | "unitPrice" | "lineTotal">[];
  subtotal: number;
  discount?: number;
  shippingFee: number;
  total: number;
  currency?: LocalizedField;
  paymentMethod: PaymentMethod;
  delivery: { zoneName?: LocalizedField; subZoneName?: LocalizedField; city?: string };
  /** First name only. */
  recipient: string;
};
