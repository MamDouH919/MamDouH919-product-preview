"use client";

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Alert,
  Autocomplete,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Stack,
  Switch,
  TextField,
} from "@mui/material";
import { ORDERS_QUERY_KEY } from "@/backend-api/orders/hooks";
import { exchangeOrderItem } from "@/backend-api/orders/mutations";
import { Order } from "@/backend-api/orders/types";
import { useProductsQuery } from "@/backend-api/products/hooks";
import { useOffersQuery } from "@/backend-api/offers/hooks";
import { OfferSlot } from "@/backend-api/offers/types";
import { ORDER_FINANCE_QUERY_KEY } from "@/backend-api/finance/hooks";
import { localized } from "./format";

type Choice = { productId: string; variantId?: string; label: string; categoryId?: string; subCategoryId?: string };

/** The server's slot rule, to offer only what a box allows in that place. */
const fitsSlot = (slot: OfferSlot, c: Choice) => {
  const listed = slot.variants.filter((v) => v.product === c.productId);
  if (listed.length) return !!c.variantId && listed.some((v) => v.variantId === c.variantId);
  return (
    slot.products.includes(c.productId) ||
    (!!c.categoryId && slot.categories.includes(c.categoryId)) ||
    (!!c.subCategoryId && slot.subCategories.includes(c.subCategoryId))
  );
};

/**
 * Replacing units of a line with another item at the same price: the
 * customer pays nothing more. The replaced units go back on the shelf, or are
 * written off when faulty.
 */
const ExchangeDialog = ({ order, onClose }: { order: Order; onClose: () => void }) => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const queryClient = useQueryClient();
  const { data: products } = useProductsQuery();
  const { data: offers } = useOffersQuery();
  const delivered = order.status === "delivered";

  // Lines that can still be swapped: nothing refunded, nothing pre-ordered.
  const lines = order.items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => !item.refundedQty && !item.preorderQuantity);
  const [lineIndex, setLineIndex] = useState<number>(lines[0]?.index ?? 0);
  const line = order.items[lineIndex];
  const [quantity, setQuantity] = useState(String(line?.quantity ?? 1));
  const [choice, setChoice] = useState<Choice | null>(null);
  // Before delivery the unit never left; after it, what comes back is usually the faulty one.
  const [restock, setRestock] = useState(!delivered);
  const [note, setNote] = useState("");

  const slot = line?.offer ? offers?.find((o) => o._id === line.offer!.id)?.slots[line.offer.slot] : undefined;
  const choices = useMemo<Choice[]>(() => {
    const all = (products ?? []).flatMap((p) => {
      const name = localized(p.name, lang);
      const base = {
        productId: p._id,
        categoryId: typeof p.category === "string" ? p.category : p.category?._id,
        subCategoryId: typeof p.subCategory === "string" ? p.subCategory : p.subCategory?._id,
      };
      return p.variants?.length
        ? p.variants.map((v) => ({ ...base, variantId: v._id, label: `${name} — ${v.label}` }))
        : [{ ...base, variantId: undefined as string | undefined, label: name }];
    });
    return all
      .filter((c) => !(c.productId === line?.product && (c.variantId ?? "") === (line?.variantId ?? "")))
      .filter((c) => !slot || fitsSlot(slot, c));
  }, [products, lang, line, slot]);

  const mutation = useMutation({
    mutationFn: exchangeOrderItem,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [ORDERS_QUERY_KEY] });
      queryClient.invalidateQueries({ queryKey: [ORDER_FINANCE_QUERY_KEY] });
      toast.success(t("exchange.done"));
      onClose();
    },
    onError: (error: any) => {
      const message = error?.response?.data?.message;
      toast.error((Array.isArray(message) ? message[0] : message) ?? t("somethingWentWrong"));
    },
  });

  const qty = Number(quantity);
  const validQty = Number.isInteger(qty) && qty >= 1 && qty <= (line?.quantity ?? 1);

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{t("exchange.title")}</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} pt={1}>
          <Alert severity="info">{t("exchange.hint")}</Alert>
          <TextField
            select
            size="small"
            label={t("exchange.line")}
            value={lineIndex}
            onChange={(e) => {
              const index = Number(e.target.value);
              setLineIndex(index);
              setQuantity(String(order.items[index].quantity));
              setChoice(null);
            }}
          >
            {lines.map(({ item, index }) => (
              <MenuItem key={index} value={index}>
                {item.quantity}× {localized(item.name, lang)}
                {item.variantLabel ? ` · ${item.variantLabel}` : ""}
                {item.offer ? ` — ${localized(item.offer.name, lang)}` : ""}
              </MenuItem>
            ))}
          </TextField>
          {(line?.quantity ?? 1) > 1 && (
            <TextField
              size="small"
              type="number"
              label={t("exchange.quantity")}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              error={!validQty}
              helperText={t("exchange.quantityHint", { count: line.quantity })}
              slotProps={{ htmlInput: { min: 1, max: line.quantity } }}
            />
          )}
          <Autocomplete
            size="small"
            options={choices}
            value={choice}
            onChange={(_, value) => setChoice(value)}
            getOptionLabel={(c) => c.label}
            getOptionKey={(c) => `${c.productId}:${c.variantId ?? ""}`}
            isOptionEqualToValue={(a, b) => a.productId === b.productId && (a.variantId ?? "") === (b.variantId ?? "")}
            renderInput={(params) => (
              <TextField {...params} label={t("exchange.replacement")} helperText={slot ? t("exchange.boxOnly") : undefined} />
            )}
          />
          <FormControlLabel
            control={<Switch checked={restock} onChange={(e) => setRestock(e.target.checked)} />}
            label={restock ? t("exchange.restock") : t("exchange.writeOff")}
          />
          <TextField
            size="small"
            label={t("noteOptional")}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            multiline
            minRows={2}
            slotProps={{ htmlInput: { maxLength: 500 } }}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t("cancel")}</Button>
        <Button
          variant="contained"
          disabled={!choice || !validQty || mutation.isPending}
          onClick={() =>
            choice &&
            mutation.mutate({
              id: order._id,
              data: {
                lineIndex,
                quantity: qty,
                productId: choice.productId,
                variantId: choice.variantId,
                restock,
                note: note.trim() || undefined,
              },
            })
          }
        >
          {t("exchange.confirm")}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default ExchangeDialog;
