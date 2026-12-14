import { createSlice } from "@reduxjs/toolkit";
import type { PayloadAction } from "@reduxjs/toolkit";
import { RootState } from "../store";
import { LocalizedField } from "@/backend-api/globalTypes";

/**
 * A basket line. Name, image and price are a display snapshot from when it was
 * added — the cart page re-prices everything through `/orders/quote`, and the
 * server never takes a price from the client.
 */
export type CartItem = {
  productId: string;
  variantId?: string;
  quantity: number;
  name: LocalizedField;
  variantLabel?: string;
  image?: string;
  slug: string;
  price?: number;
};

/** An item picked into a box, and the slot of the box it fills. */
export type CartBoxItem = Omit<CartItem, "quantity"> & { quantity: number; slot: number };

/**
 * A box: an offer and what was picked into it. It is bought, edited and
 * removed as one; its price comes from the server like everything else.
 */
export type CartBox = {
  /** Made here when the box is filled, so two of the same box stay apart. */
  instance: string;
  offerId: string;
  name: LocalizedField;
  slug: string;
  image?: string;
  items: CartBoxItem[];
};

/** A fresh id for a box, in the shape the server accepts. */
export const newBoxInstance = () =>
  `box-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Every line the server prices: loose items, then each box's items tagged with their box. */
export const cartInputs = (items: CartItem[], boxes: CartBox[]) => [
  ...items.map(({ productId, variantId, quantity }) => ({ productId, variantId, quantity })),
  ...boxes.flatMap((box) =>
    box.items.map(({ productId, variantId, quantity, slot }) => ({
      productId,
      variantId,
      quantity,
      offerId: box.offerId,
      offerInstance: box.instance,
      offerSlot: slot,
    }))
  ),
];

export interface CartState {
  items: CartItem[];
  boxes: CartBox[];
  /** Applied at checkout; the server decides whether it's still valid. */
  couponCode?: string;
  /** False until the saved cart has been read, so it isn't overwritten with []. */
  hydrated: boolean;
}

const initialState: CartState = { items: [], boxes: [], hydrated: false };

const sameLine = (a: { productId: string; variantId?: string }, b: { productId: string; variantId?: string }) =>
  a.productId === b.productId && (a.variantId ?? "") === (b.variantId ?? "");

export const cartSlice = createSlice({
  name: "cart",
  initialState,
  reducers: {
    hydrateCart: (state, action: PayloadAction<{ items: CartItem[]; boxes?: CartBox[]; couponCode?: string }>) => {
      state.items = action.payload.items;
      state.boxes = action.payload.boxes ?? [];
      state.couponCode = action.payload.couponCode;
      state.hydrated = true;
    },
    setCouponCode: (state, action: PayloadAction<string | undefined>) => {
      state.couponCode = action.payload?.trim().toUpperCase() || undefined;
    },
    addToCart: (state, action: PayloadAction<CartItem>) => {
      const existing = state.items.find((i) => sameLine(i, action.payload));
      if (existing) {
        existing.quantity += action.payload.quantity;
        // Refresh the display snapshot with whatever the shopper just saw.
        Object.assign(existing, { ...action.payload, quantity: existing.quantity });
      } else {
        state.items.push(action.payload);
      }
    },
    setCartQuantity: (
      state,
      action: PayloadAction<{ productId: string; variantId?: string; quantity: number }>
    ) => {
      const item = state.items.find((i) => sameLine(i, action.payload));
      if (!item) return;
      if (action.payload.quantity <= 0) {
        state.items = state.items.filter((i) => !sameLine(i, action.payload));
      } else {
        item.quantity = action.payload.quantity;
      }
    },
    removeFromCart: (state, action: PayloadAction<{ productId: string; variantId?: string }>) => {
      state.items = state.items.filter((i) => !sameLine(i, action.payload));
    },
    /** Adds a box, or replaces the one with the same instance (an edit). */
    putBox: (state, action: PayloadAction<CartBox>) => {
      const at = state.boxes.findIndex((b) => b.instance === action.payload.instance);
      if (at >= 0) state.boxes[at] = action.payload;
      else state.boxes.push(action.payload);
    },
    removeBox: (state, action: PayloadAction<string>) => {
      state.boxes = state.boxes.filter((b) => b.instance !== action.payload);
    },
    clearCart: (state) => {
      state.items = [];
      state.boxes = [];
      state.couponCode = undefined;
    },
  },
});

export const { hydrateCart, addToCart, setCartQuantity, removeFromCart, clearCart, setCouponCode, putBox, removeBox } =
  cartSlice.actions;

/** Loose units, plus one per box. */
export const selectCartCount = (state: RootState) =>
  state.cart.items.reduce((sum, i) => sum + i.quantity, 0) + state.cart.boxes.length;

export default cartSlice.reducer;
