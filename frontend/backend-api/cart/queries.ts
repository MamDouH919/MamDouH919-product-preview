import customerApi from "@/lib/customerApi";
import { CartBox, CartItem } from "@/Store/slices/cart";

/** The signed-in customer's saved basket, ready to drop into the cart slice. */
export const fetchSavedCart = async (): Promise<{ items: CartItem[]; boxes?: CartBox[] }> => {
  const response = await customerApi.get("/customers/me/cart");
  return response.data;
};

/** Mirrors the basket to the account — what and how many only; prices always come from the server. */
export const saveCart = async (items: CartItem[], boxes: CartBox[], locale: string): Promise<void> => {
  await customerApi.put("/customers/me/cart", {
    items: items.map(({ productId, variantId, quantity }) => ({ productId, variantId, quantity })),
    boxes: boxes.map((box) => ({
      offerId: box.offerId,
      instance: box.instance,
      items: box.items.map(({ productId, variantId, quantity, slot }) => ({ productId, variantId, quantity, slot })),
    })),
    locale,
  });
};

/** The "stop cart reminders" link from a reminder email. */
export const optOutOfCartReminders = async (token: string): Promise<void> => {
  await customerApi.post("/cart-reminders/opt-out", { token }, { skipAuthRedirect: true });
};
