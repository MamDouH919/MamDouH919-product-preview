import type { TFunction } from "i18next";
import { PublicOffer } from "@/backend-api/offers/types";
import { formatMoney } from "@/features/Order/format";

/** "5 items for 1000", "20% off 5 items", "Save 150 on 5 items". */
export const offerDeal = (offer: Pick<PublicOffer, "pricingType" | "value" | "size">, t: TFunction, currency: string) => {
  switch (offer.pricingType) {
    case "fixed_price":
      return t("offers.deal.fixed_price", { count: offer.size, price: formatMoney(offer.value, currency) });
    case "percentage":
      return t("offers.deal.percentage", { count: offer.size, value: offer.value });
    case "fixed_amount":
      return t("offers.deal.fixed_amount", { count: offer.size, amount: formatMoney(offer.value, currency) });
  }
};

/**
 * What a box should come to, worked out here only to show while picking —
 * the server prices it again in the cart and at checkout.
 */
export const estimateBox = (
  offer: Pick<PublicOffer, "pricingType" | "value">,
  picks: { price: number; surcharge: number; quantity: number }[]
) => {
  const cents = (n: number) => Math.round(n * 100);
  const base = picks.reduce((s, p) => s + cents(p.price) * p.quantity, 0);
  let price = base;
  if (offer.pricingType === "fixed_price") {
    const surcharge = picks.reduce((s, p) => s + cents(p.surcharge) * p.quantity, 0);
    price = Math.min(base, cents(offer.value) + surcharge);
  } else if (offer.pricingType === "percentage") {
    price = base - Math.round((base * Math.min(offer.value, 100)) / 100);
  } else {
    price = Math.max(0, base - cents(offer.value));
  }
  return { base: base / 100, price: price / 100, saved: (base - price) / 100 };
};
