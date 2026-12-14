"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Container,
  IconButton,
  LinearProgress,
  MenuItem,
  Paper,
  Select,
  Stack,
  Typography,
} from "@mui/material";
import Add from "@mui/icons-material/Add";
import Remove from "@mui/icons-material/Remove";
import CheckCircle from "@mui/icons-material/CheckCircle";
import ShoppingBagOutlined from "@mui/icons-material/ShoppingBagOutlined";
import { usePublicOfferQuery } from "@/backend-api/offers/hooks";
import { OfferChoice, PublicOfferDetail } from "@/backend-api/offers/types";
import { useAppDispatch, useAppSelector } from "@/Store/store";
import { CartBox, newBoxInstance, putBox } from "@/Store/slices/cart";
import { getBackendUri } from "@/utils/helperFunctions";
import { useCurrency } from "@/Hooks/useCurrency";
import { formatMoney, localized } from "@/features/Order/format";
import { estimateBox, offerDeal } from "./offerText";

/** One picked item: which product/variant, in which slot, how many. */
type Pick = { slot: number; productId: string; variantId?: string; quantity: number };

const pickKey = (p: { slot: number; productId: string; variantId?: string }) => `${p.slot}:${p.productId}:${p.variantId ?? ""}`;

/**
 * The page a shopper fills a box on: every slot with the items it takes, a
 * running count, and the box's price as it stands. `?edit=<instance>` opens a
 * box already in the cart to change it.
 */
const BoxBuilder = ({ slug }: { slug: string }) => {
  const { t } = useTranslation();
  const { data: offer, isLoading, isError } = usePublicOfferQuery(slug);

  if (isLoading) {
    return (
      <Stack alignItems="center" justifyContent="center" minHeight="50vh">
        <CircularProgress />
      </Stack>
    );
  }
  if (isError || !offer) {
    return (
      <Container maxWidth="sm" sx={{ py: 10, textAlign: "center" }}>
        <Typography variant="h6" fontWeight={700}>
          {t("offers.notFound")}
        </Typography>
      </Container>
    );
  }
  return <Builder offer={offer} />;
};

const Builder = ({ offer }: { offer: PublicOfferDetail }) => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const router = useRouter();
  const dispatch = useAppDispatch();
  const currency = useCurrency();
  const searchParams = useSearchParams();
  const editing = searchParams.get("edit");
  const existing = useAppSelector((state) => state.cart.boxes.find((b) => b.instance === editing && b.offerId === offer._id));

  const [picks, setPicks] = useState<Pick[]>(() =>
    existing ? existing.items.map(({ slot, productId, variantId, quantity }) => ({ slot, productId, variantId, quantity })) : []
  );

  const choiceOf = (slot: number, productId: string) => offer.slots[slot]?.choices.find((c) => c.productId === productId);
  const variantOf = (choice: OfferChoice | undefined, variantId?: string) =>
    variantId ? choice?.variants.find((v) => v._id === variantId) : undefined;

  const countIn = (slot: number) => picks.filter((p) => p.slot === slot).reduce((s, p) => s + p.quantity, 0);
  const qtyOf = (key: string) => picks.find((p) => pickKey(p) === key)?.quantity ?? 0;
  /** Units of a product/variant already picked across every slot — they share the shelf. */
  const usedStock = (productId: string, variantId?: string) =>
    picks.filter((p) => p.productId === productId && (p.variantId ?? "") === (variantId ?? "")).reduce((s, p) => s + p.quantity, 0);

  const change = (slot: number, productId: string, variantId: string | undefined, delta: number) => {
    const key = pickKey({ slot, productId, variantId });
    setPicks((prev) => {
      const at = prev.findIndex((p) => pickKey(p) === key);
      const next = [...prev];
      if (at < 0) {
        if (delta > 0) next.push({ slot, productId, variantId, quantity: delta });
        return next;
      }
      const quantity = next[at].quantity + delta;
      if (quantity <= 0) next.splice(at, 1);
      else next[at] = { ...next[at], quantity };
      return next;
    });
  };

  const priced = useMemo(
    () =>
      picks.map((p) => {
        const choice = choiceOf(p.slot, p.productId);
        const variant = variantOf(choice, p.variantId);
        return {
          ...p,
          choice,
          variant,
          price: variant?.price ?? choice?.price ?? 0,
          surcharge: variant?.surcharge ?? choice?.surcharge ?? 0,
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [picks, offer]
  );
  const estimate = estimateBox(offer, priced);
  const complete = offer.slots.every((s) => countIn(s.index) === s.quantity);
  const picked = picks.reduce((s, p) => s + p.quantity, 0);

  const addToCart = () => {
    if (!complete) return;
    const box: CartBox = {
      instance: existing?.instance ?? newBoxInstance(),
      offerId: offer._id,
      name: offer.name,
      slug: offer.slug,
      image: offer.image,
      items: priced
        .filter((p) => p.choice)
        .map((p) => ({
          productId: p.productId,
          variantId: p.variantId,
          quantity: p.quantity,
          slot: p.slot,
          name: p.choice!.name,
          variantLabel: p.variant?.label,
          image: p.choice!.image,
          slug: p.choice!.slug,
          price: p.price,
        })),
    };
    dispatch(putBox(box));
    toast.success(existing ? t("offers.boxUpdated") : t("offers.boxAdded"));
    router.push(`/${lang}/cart`);
  };

  if (offer.availability !== "active") {
    return (
      <Container maxWidth="sm" sx={{ py: 10, textAlign: "center" }}>
        <Typography variant="h6" fontWeight={700} mb={1}>
          {localized(offer.name, lang)}
        </Typography>
        <Alert severity="info">{t(`offers.availability.${offer.availability}`)}</Alert>
      </Container>
    );
  }

  return (
    <Container maxWidth="lg" sx={{ py: { xs: 3, md: 5 } }}>
      <Stack spacing={1} mb={3}>
        <Typography variant="h5" fontWeight={700}>
          {localized(offer.name, lang)}
        </Typography>
        <Typography color="primary" fontWeight={700}>
          {offerDeal(offer, t, currency)}
        </Typography>
        {localized(offer.description, lang) && (
          <Typography color="text.secondary" whiteSpace="pre-line">
            {localized(offer.description, lang)}
          </Typography>
        )}
      </Stack>

      <Stack direction={{ xs: "column", md: "row" }} spacing={3} alignItems="flex-start">
        <Stack spacing={4} flex={1} width="100%">
          {offer.slots.map((slot) => {
            const count = countIn(slot.index);
            const full = count >= slot.quantity;
            return (
              <Box key={slot.index}>
                <Stack direction="row" justifyContent="space-between" alignItems="center" mb={1}>
                  <Typography variant="subtitle1" fontWeight={700}>
                    {localized(slot.title, lang) ||
                      (offer.slots.length > 1 ? t("offers.slotN", { n: slot.index + 1 }) : t("offers.pickItems"))}
                  </Typography>
                  <Stack direction="row" spacing={0.5} alignItems="center" color={full ? "success.main" : "text.secondary"}>
                    {full && <CheckCircle fontSize="small" />}
                    <Typography variant="body2" fontWeight={600}>
                      {t("offers.pickedOf", { count, total: slot.quantity })}
                    </Typography>
                  </Stack>
                </Stack>
                <LinearProgress
                  variant="determinate"
                  value={Math.min(100, (count / slot.quantity) * 100)}
                  color={full ? "success" : "primary"}
                  sx={{ height: 6, borderRadius: 3, mb: 2 }}
                />
                {slot.choices.length === 0 ? (
                  <Alert severity="info">{t("offers.noChoices")}</Alert>
                ) : (
                  <Box display="grid" gridTemplateColumns={{ xs: "repeat(2, 1fr)", sm: "repeat(3, 1fr)" }} gap={1.5}>
                    {slot.choices.map((choice) => (
                      <ChoiceCard
                        key={choice.productId}
                        choice={choice}
                        slot={slot.index}
                        allowDuplicates={slot.allowDuplicates}
                        slotFull={full}
                        currency={currency}
                        showSurcharge={offer.pricingType === "fixed_price"}
                        qtyOf={qtyOf}
                        usedStock={usedStock}
                        onChange={change}
                      />
                    ))}
                  </Box>
                )}
              </Box>
            );
          })}
        </Stack>

        <Paper
          variant="outlined"
          sx={{ p: 3, borderRadius: 3, width: { xs: "100%", md: 340 }, flexShrink: 0, position: { md: "sticky" }, top: { md: 96 } }}
        >
          <Typography variant="subtitle1" fontWeight={700} mb={1.5}>
            {t("offers.yourBox")}
          </Typography>
          {priced.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              {t("offers.emptyBox")}
            </Typography>
          ) : (
            <Stack spacing={1} mb={2}>
              {priced.map((p) => (
                <Stack key={pickKey(p)} direction="row" spacing={1} alignItems="center">
                  <Typography variant="body2" color="text.secondary" sx={{ fontVariantNumeric: "tabular-nums" }}>
                    {p.quantity}×
                  </Typography>
                  <Typography variant="body2" flex={1} minWidth={0} noWrap>
                    {localized(p.choice?.name, lang)}
                    {p.variant ? ` · ${p.variant.label}` : ""}
                  </Typography>
                  <IconButton size="small" onClick={() => change(p.slot, p.productId, p.variantId, -1)} aria-label={t("decrease")}>
                    <Remove fontSize="small" />
                  </IconButton>
                </Stack>
              ))}
            </Stack>
          )}

          <Stack spacing={0.75} pt={1.5} borderTop={1} borderColor="divider">
            <Row label={t("offers.itemsValue")} value={formatMoney(estimate.base, currency)} />
            {estimate.saved > 0 && <Row label={t("offers.youSave")} value={`− ${formatMoney(estimate.saved, currency)}`} accent />}
            <Row label={t("offers.boxPrice")} value={formatMoney(estimate.price, currency)} strong />
          </Stack>

          <Button
            variant="contained"
            size="large"
            fullWidth
            disabled={!complete}
            onClick={addToCart}
            sx={{ mt: 2, borderRadius: 2 }}
          >
            {complete
              ? existing
                ? t("offers.saveBox")
                : t("offers.addBoxToCart")
              : t("offers.pickMore", { count: offer.size - picked })}
          </Button>
        </Paper>
      </Stack>
    </Container>
  );
};

const ChoiceCard = ({
  choice,
  slot,
  allowDuplicates,
  slotFull,
  currency,
  showSurcharge,
  qtyOf,
  usedStock,
  onChange,
}: {
  choice: OfferChoice;
  slot: number;
  allowDuplicates: boolean;
  slotFull: boolean;
  currency: string;
  showSurcharge: boolean;
  qtyOf: (key: string) => number;
  usedStock: (productId: string, variantId?: string) => number;
  onChange: (slot: number, productId: string, variantId: string | undefined, delta: number) => void;
}) => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const hasVariants = choice.variants.length > 0;
  const firstInStock = choice.variants.find((v) => v.available === null || v.available > 0);
  const [variantId, setVariantId] = useState<string | undefined>(hasVariants ? (firstInStock ?? choice.variants[0])._id : undefined);
  const variant = hasVariants ? choice.variants.find((v) => v._id === variantId) : undefined;

  const available = hasVariants ? variant?.available ?? null : choice.available;
  const price = variant?.price ?? choice.price ?? 0;
  const surcharge = variant?.surcharge ?? choice.surcharge;
  const key = pickKey({ slot, productId: choice.productId, variantId });
  const qty = qtyOf(key);
  const outOfStock = available !== null && available <= 0;
  const stockLeft = available === null ? Infinity : available - usedStock(choice.productId, variantId);
  const canAdd = !slotFull && !outOfStock && stockLeft > 0 && (allowDuplicates || qty === 0);
  // Every variant of this product picked here, for the badge.
  const pickedHere = hasVariants
    ? choice.variants.reduce((s, v) => s + qtyOf(pickKey({ slot, productId: choice.productId, variantId: v._id })), 0)
    : qty;

  return (
    <Paper
      variant="outlined"
      sx={{
        borderRadius: 2,
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        borderColor: pickedHere ? "primary.main" : "divider",
        borderWidth: pickedHere ? 2 : 1,
        opacity: outOfStock && !hasVariants ? 0.55 : 1,
      }}
    >
      <Box sx={{ position: "relative", aspectRatio: "1", bgcolor: "grey.100", display: "flex", alignItems: "center", justifyContent: "center" }}>
        {choice.image ? (
          <Image src={getBackendUri(choice.image)} alt="" fill style={{ objectFit: "cover" }} unoptimized />
        ) : (
          <ShoppingBagOutlined color="disabled" />
        )}
        {pickedHere > 0 && (
          <Chip size="small" color="primary" label={`× ${pickedHere}`} sx={{ position: "absolute", top: 8, insetInlineStart: 8 }} />
        )}
        {showSurcharge && surcharge > 0 && (
          <Chip size="small" color="warning" label={`+ ${formatMoney(surcharge, currency)}`} sx={{ position: "absolute", top: 8, insetInlineEnd: 8 }} />
        )}
      </Box>
      <Stack spacing={1} p={1.25} flex={1}>
        <Typography variant="body2" fontWeight={600} sx={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
          {localized(choice.name, lang)}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {formatMoney(price, currency)}
        </Typography>
        {hasVariants && (
          <Select size="small" value={variantId ?? ""} onChange={(e) => setVariantId(e.target.value)} fullWidth>
            {choice.variants.map((v) => (
              <MenuItem key={v._id} value={v._id} disabled={v.available !== null && v.available <= 0}>
                {v.label}
                {v.available !== null && v.available <= 0 ? ` — ${t("outOfStock")}` : ""}
              </MenuItem>
            ))}
          </Select>
        )}
        <Box flex={1} />
        {outOfStock ? (
          <Typography variant="caption" color="error.main" textAlign="center">
            {t("outOfStock")}
          </Typography>
        ) : qty === 0 ? (
          <Button size="small" variant="outlined" disabled={!canAdd} onClick={() => onChange(slot, choice.productId, variantId, 1)} startIcon={<Add />}>
            {t("offers.addItem")}
          </Button>
        ) : (
          <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ border: 1, borderColor: "divider", borderRadius: 2 }}>
            <IconButton size="small" onClick={() => onChange(slot, choice.productId, variantId, -1)} aria-label={t("decrease")}>
              <Remove fontSize="small" />
            </IconButton>
            <Typography fontWeight={600} sx={{ fontVariantNumeric: "tabular-nums" }}>
              {qty}
            </Typography>
            <IconButton size="small" disabled={!canAdd} onClick={() => onChange(slot, choice.productId, variantId, 1)} aria-label={t("increase")}>
              <Add fontSize="small" />
            </IconButton>
          </Stack>
        )}
      </Stack>
    </Paper>
  );
};

const Row = ({ label, value, strong, accent }: { label: string; value: string; strong?: boolean; accent?: boolean }) => (
  <Stack direction="row" justifyContent="space-between">
    <Typography variant={strong ? "subtitle1" : "body2"} fontWeight={strong ? 700 : 400} color={strong ? "text.primary" : "text.secondary"}>
      {label}
    </Typography>
    <Typography variant={strong ? "subtitle1" : "body2"} fontWeight={strong ? 700 : 500} color={accent ? "success.main" : undefined}>
      {value}
    </Typography>
  </Stack>
);

export default BoxBuilder;
