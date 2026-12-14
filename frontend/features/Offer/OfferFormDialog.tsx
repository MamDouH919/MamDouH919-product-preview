"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  Grid,
  IconButton,
  InputAdornment,
  MenuItem,
  Paper,
  Stack,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import Add from "@mui/icons-material/Add";
import DeleteOutline from "@mui/icons-material/DeleteOutline";
import { OFFERS_QUERY_KEY } from "@/backend-api/offers/hooks";
import { createOffer, updateOffer, uploadOfferImage } from "@/backend-api/offers/mutations";
import { Offer, OfferPayload, OfferPricingType, OfferSlot } from "@/backend-api/offers/types";
import { useProductsQuery } from "@/backend-api/products/hooks";
import { useCategoriesQuery } from "@/backend-api/categories/hooks";
import { useSubCategoriesQuery } from "@/backend-api/sub-categories/hooks";
import { LocalizedField } from "@/backend-api/globalTypes";
import { useCurrency } from "@/Hooks/useCurrency";
import { useContentLanguages } from "@/lib/useContentLanguages";
import LanguageTabs from "@/components/LanguageTabs";
import { getBackendUri } from "@/utils/helperFunctions";
import { formatMoney, localized } from "@/features/Order/format";

/** A product as a whole, or one of its variants — what the pickers choose between. */
type ItemOption = { productId: string; variantId?: string; label: string; price: number; categoryId?: string; subCategoryId?: string };

type SlotForm = {
  title: LocalizedField;
  quantity: string;
  allowDuplicates: boolean;
  /** Whole products and single variants, mixed. */
  items: ItemOption[];
  categories: string[];
  subCategories: string[];
};

type SurchargeForm = { item: ItemOption | null; amount: string };

type HomeDisplay = "hidden" | "card" | "banner";

type FormState = {
  name: LocalizedField;
  description: LocalizedField;
  slug: string;
  pricingType: OfferPricingType;
  value: string;
  allowCoupons: boolean;
  slots: SlotForm[];
  surcharges: SurchargeForm[];
  startsAt: string;
  expiresAt: string;
  usageLimit: string;
  isActive: boolean;
  /** Off the home page, a card in "Box deals", or the box's own banner. */
  home: HomeDisplay;
  order: string;
};

const emptySlot = (): SlotForm => ({ title: {}, quantity: "5", allowDuplicates: true, items: [], categories: [], subCategories: [] });

const EMPTY: FormState = {
  name: {},
  description: {},
  slug: "",
  pricingType: "fixed_price",
  value: "",
  allowCoupons: false,
  slots: [emptySlot()],
  surcharges: [],
  startsAt: "",
  expiresAt: "",
  usageLimit: "",
  isActive: true,
  home: "card",
  order: "0",
};

const toDateInput = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const sameItem = <T extends { productId: string; variantId?: string }>(a: T, b: T) =>
  a.productId === b.productId && (a.variantId ?? "") === (b.variantId ?? "");

/** Whether an option may go in a slot — the server's `allowedInSlot`, for the price preview. */
const allowedInSlot = (slot: SlotForm, item: ItemOption) => {
  const listed = slot.items.filter((i) => i.productId === item.productId && i.variantId);
  if (listed.length) return !!item.variantId && listed.some((i) => i.variantId === item.variantId);
  return (
    slot.items.some((i) => i.productId === item.productId && !i.variantId) ||
    (!!item.categoryId && slot.categories.includes(item.categoryId)) ||
    (!!item.subCategoryId && slot.subCategories.includes(item.subCategoryId))
  );
};

/** The form from a saved offer. Items carry ids only; `resolve` shows them by name once products load. */
function fromOffer(o: Offer): FormState {
  return {
    name: o.name ?? {},
    description: o.description ?? {},
    slug: o.slug,
    pricingType: o.pricingType,
    value: String(o.value),
    allowCoupons: o.allowCoupons,
    slots: o.slots.map((s) => ({
      title: s.title ?? {},
      quantity: String(s.quantity),
      allowDuplicates: s.allowDuplicates,
      items: [
        ...s.products.map((productId) => ({ productId, label: productId, price: 0 })),
        ...s.variants.map((v) => ({ productId: v.product, variantId: v.variantId, label: v.variantId, price: 0 })),
      ],
      categories: s.categories,
      subCategories: s.subCategories,
    })),
    surcharges: o.surcharges.map((s) => ({ item: { productId: s.product, variantId: s.variantId, label: s.product, price: 0 }, amount: String(s.amount) })),
    startsAt: toDateInput(o.startsAt),
    expiresAt: toDateInput(o.expiresAt),
    usageLimit: o.usageLimit != null ? String(o.usageLimit) : "",
    isActive: o.isActive,
    home: !o.showOnHome ? "hidden" : o.banner?.enabled ? "banner" : "card",
    order: String(o.order ?? 0),
  };
}
const OfferFormDialog = ({ offer, onClose }: { offer: Offer | null; onClose: () => void }) => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const queryClient = useQueryClient();
  const currency = useCurrency();
  const { languages, fill } = useContentLanguages();
  const { data: products } = useProductsQuery();
  const { data: categories } = useCategoriesQuery();
  const { data: subCategories } = useSubCategoriesQuery();

  // A product with variants is offered as each variant (and as itself, meaning all of them).
  const options = useMemo<ItemOption[]>(
    () =>
      (products ?? []).flatMap((p) => {
        const name = localized(p.name, lang);
        const base = {
          productId: p._id,
          categoryId: typeof p.category === "string" ? p.category : p.category?._id,
          subCategoryId: typeof p.subCategory === "string" ? p.subCategory : p.subCategory?._id,
        };
        if (!p.variants?.length) return [{ ...base, label: name, price: p.price ?? 0 }];
        return [
          { ...base, label: `${name} — ${t("offers.allVariants")}`, price: Math.min(...p.variants.map((v) => v.price ?? p.price ?? 0)) },
          ...p.variants.map((v) => ({ ...base, variantId: v._id, label: `${name} — ${v.label}`, price: v.price ?? p.price ?? 0 })),
        ];
      }),
    [products, lang, t]
  );
  /** Units a shopper can actually pick: variants and plain products, never "all variants". */
  const sellable = useMemo(() => {
    const withVariants = new Set(options.filter((o) => o.variantId).map((o) => o.productId));
    return options.filter((o) => o.variantId || !withVariants.has(o.productId));
  }, [options]);
  const findOption = (productId: string, variantId?: string) =>
    options.find((o) => o.productId === productId && (o.variantId ?? "") === (variantId ?? ""));

  const [form, setForm] = useState<FormState>(() => (offer ? fromOffer(offer) : EMPTY));
  const [image, setImage] = useState<File | null>(null);
  const [submitted, setSubmitted] = useState(false);

  // Saved items carry ids only; show them by their current names.
  const resolve = (item: ItemOption) => findOption(item.productId, item.variantId) ?? item;

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((prev) => ({ ...prev, [key]: value }));
  const setSlot = (index: number, patch: Partial<SlotForm>) =>
    setForm((prev) => ({ ...prev, slots: prev.slots.map((s, i) => (i === index ? { ...s, ...patch } : s)) }));

  const mutation = useMutation({
    mutationFn: async (payload: OfferPayload) => {
      const saved = offer ? await updateOffer({ id: offer._id, data: payload }) : await createOffer(payload);
      if (image) await uploadOfferImage({ id: saved._id, file: image });
      return saved;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [OFFERS_QUERY_KEY] });
      toast.success(t("saveSuccessfully"));
      onClose();
    },
    onError: (error: any) => {
      const message = error?.response?.data?.message;
      toast.error((Array.isArray(message) ? message[0] : message) ?? t("somethingWentWrong"));
    },
  });

  const value = Number(form.value);
  // How many distinct units each slot lets the shopper pick ("all variants" and categories expanded).
  const eligibleCounts = form.slots.map((slot) => sellable.filter((o) => allowedInSlot(slot, o)).length);
  // Wait for products before judging, or an edit would be blocked while they load.
  const tooFewSlot = products
    ? form.slots.findIndex((slot, i) => Number(slot.quantity) >= 1 && eligibleCounts[i] < Number(slot.quantity))
    : -1;
  const errors = {
    name: !languages.some((l) => form.name[l]?.trim()) ? t("required") : "",
    value:
      form.value === "" || !(value >= 0)
        ? t("required")
        : form.pricingType === "percentage" && (value <= 0 || value > 100)
          ? t("percentMax")
          : "",
    slots: form.slots.some((s) => !(Number(s.quantity) >= 1) || (!s.items.length && !s.categories.length && !s.subCategories.length))
      ? t("offers.slotIncomplete")
      : tooFewSlot >= 0
        ? t("offers.slotTooFew", {
            n: tooFewSlot + 1,
            count: Number(form.slots[tooFewSlot].quantity),
            available: eligibleCounts[tooFewSlot],
          })
        : "",
    dates: form.startsAt && form.expiresAt && form.expiresAt < form.startsAt ? t("expiryBeforeStart") : "",
  };
  const hasErrors = Object.values(errors).some(Boolean);
  const show = (key: keyof typeof errors) => (submitted ? errors[key] : "");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (hasErrors) return;
    const payload: OfferPayload = {
      name: fill(form.name),
      description: fill(form.description),
      slug: form.slug.trim() || undefined,
      pricingType: form.pricingType,
      value,
      allowCoupons: form.allowCoupons,
      slots: form.slots.map<OfferSlot>((s) => ({
        title: fill(s.title),
        quantity: Number(s.quantity),
        allowDuplicates: s.allowDuplicates,
        products: s.items.filter((i) => !i.variantId).map((i) => i.productId),
        variants: s.items.filter((i) => i.variantId).map((i) => ({ product: i.productId, variantId: i.variantId! })),
        categories: s.categories,
        subCategories: s.subCategories,
      })),
      surcharges:
        form.pricingType === "fixed_price"
          ? form.surcharges
              .filter((s) => s.item && Number(s.amount) > 0)
              .map((s) => ({ product: s.item!.productId, variantId: s.item!.variantId, amount: Number(s.amount) }))
          : [],
      startsAt: form.startsAt ? new Date(`${form.startsAt}T00:00:00`).toISOString() : null,
      expiresAt: form.expiresAt ? new Date(`${form.expiresAt}T23:59:59`).toISOString() : null,
      usageLimit: form.usageLimit.trim() ? Number(form.usageLimit) : null,
      isActive: form.isActive,
      showOnHome: form.home !== "hidden",
      // Hidden leaves the style as it was, so showing the box again brings back the same look.
      ...(form.home !== "hidden" ? { homeStyle: form.home } : {}),
      order: Number(form.order) || 0,
    };
    mutation.mutate(payload);
  };

  // What the box comes to with the cheapest and the dearest picks — so a fixed price can't lose money unseen.
  const preview = useMemo(() => {
    if (!(value >= 0) || !sellable.length) return null;
    const surchargeOf = (item: ItemOption) => {
      const exact = form.surcharges.find((s) => s.item && sameItem(s.item, item));
      const whole = form.surcharges.find((s) => s.item && !s.item.variantId && s.item.productId === item.productId);
      return Number((exact ?? whole)?.amount) || 0;
    };
    const ends = form.slots.map((slot) => {
      const n = Number(slot.quantity) || 0;
      const eligible = sellable.filter((o) => allowedInSlot(slot, o)).map((o) => ({ price: o.price, surcharge: surchargeOf(o) }));
      if (!eligible.length || !n) return null;
      const sorted = [...eligible].sort((a, b) => a.price - b.price);
      const take = (list: typeof sorted) =>
        slot.allowDuplicates ? Array.from({ length: n }, () => list[0]) : list.slice(0, n);
      if (!slot.allowDuplicates && sorted.length < n) return null;
      return { low: take(sorted), high: take([...sorted].reverse()) };
    });
    if (ends.some((e) => !e)) return null;
    const total = (side: "low" | "high") => {
      const picks = ends.flatMap((e) => e![side]);
      const base = picks.reduce((s, p) => s + p.price, 0);
      const extra = picks.reduce((s, p) => s + p.surcharge, 0);
      const price =
        form.pricingType === "fixed_price"
          ? Math.min(base, value + extra)
          : form.pricingType === "percentage"
            ? base - (base * Math.min(value, 100)) / 100
            : Math.max(0, base - value);
      return { base, price, saved: base - price };
    };
    return { low: total("low"), high: total("high") };
  }, [form, sellable, value]);

  const imageSrc = image ? URL.createObjectURL(image) : offer?.image ? getBackendUri(offer.image) : null;

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md">
      <form onSubmit={submit} noValidate>
        <DialogTitle>{offer ? t("offers.edit") : t("offers.add")}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={3}>
            {/* ── Basics ───────────────────────────────────────── */}
            <LanguageTabs languages={languages} hasError={() => !!show("name")}>
              {(l) => (
                <>
                  <TextField
                    size="small"
                    label={t("offers.name")}
                    value={form.name[l] ?? ""}
                    onChange={(e) => set("name", { ...form.name, [l]: e.target.value })}
                    error={!!show("name")}
                    helperText={show("name") || t("offers.nameHint")}
                  />
                  <TextField
                    size="small"
                    multiline
                    minRows={2}
                    label={t("description")}
                    value={form.description[l] ?? ""}
                    onChange={(e) => set("description", { ...form.description, [l]: e.target.value })}
                  />
                </>
              )}
            </LanguageTabs>

            <Grid container spacing={2} alignItems="center">
              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  fullWidth
                  size="small"
                  label={t("slug")}
                  value={form.slug}
                  onChange={(e) => set("slug", e.target.value)}
                  helperText={t("offers.slugHint")}
                  slotProps={{ htmlInput: { dir: "ltr" } }}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <Stack direction="row" spacing={2} alignItems="center">
                  {imageSrc && (
                    <Box sx={{ position: "relative", width: 72, height: 48, borderRadius: 1, overflow: "hidden", flexShrink: 0 }}>
                      <Image src={imageSrc} alt="" fill style={{ objectFit: "cover" }} unoptimized />
                    </Box>
                  )}
                  <Button component="label" variant="outlined" size="small">
                    {imageSrc ? t("offers.changeImage") : t("offers.uploadImage")}
                    <input hidden type="file" accept="image/*" onChange={(e) => setImage(e.target.files?.[0] ?? null)} />
                  </Button>
                </Stack>
              </Grid>
            </Grid>

            <Divider />

            {/* ── Price ───────────────────────────────────────── */}
            <Typography variant="subtitle1" fontWeight={700}>
              {t("offers.pricing")}
            </Typography>
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  select
                  fullWidth
                  size="small"
                  label={t("offers.pricingType")}
                  value={form.pricingType}
                  onChange={(e) => set("pricingType", e.target.value as OfferPricingType)}
                  helperText={t(`offers.pricingHint.${form.pricingType}`)}
                >
                  {(["fixed_price", "percentage", "fixed_amount"] as const).map((type) => (
                    <MenuItem key={type} value={type}>
                      {t(`offers.pricingTypes.${type}`)}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  fullWidth
                  size="small"
                  type="number"
                  label={t(`offers.valueLabel.${form.pricingType}`)}
                  value={form.value}
                  onChange={(e) => set("value", e.target.value)}
                  error={!!show("value")}
                  helperText={show("value")}
                  slotProps={{
                    input: {
                      endAdornment: <InputAdornment position="end">{form.pricingType === "percentage" ? "%" : currency}</InputAdornment>,
                    },
                    htmlInput: { min: 0, step: "0.01" },
                  }}
                />
              </Grid>
              <Grid size={12}>
                <FormControlLabel
                  control={<Switch checked={form.allowCoupons} onChange={(e) => set("allowCoupons", e.target.checked)} />}
                  label={t("offers.allowCoupons")}
                />
              </Grid>
            </Grid>

            <Divider />

            {/* ── Slots ───────────────────────────────────────── */}
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Box>
                <Typography variant="subtitle1" fontWeight={700}>
                  {t("offers.slots")}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {t("offers.slotsHint")}
                </Typography>
              </Box>
              <Button size="small" startIcon={<Add />} onClick={() => set("slots", [...form.slots, emptySlot()])} disabled={form.slots.length >= 10}>
                {t("offers.addSlot")}
              </Button>
            </Stack>
            {show("slots") && <Alert severity="error">{show("slots")}</Alert>}

            {form.slots.map((slot, index) => (
              <Paper key={index} variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
                <Stack spacing={2}>
                  <Stack direction="row" justifyContent="space-between" alignItems="center">
                    <Typography fontWeight={600}>{t("offers.slotN", { n: index + 1 })}</Typography>
                    {form.slots.length > 1 && (
                      <IconButton size="small" color="error" onClick={() => set("slots", form.slots.filter((_, i) => i !== index))}>
                        <DeleteOutline fontSize="small" />
                      </IconButton>
                    )}
                  </Stack>
                  <Grid container spacing={2}>
                    <Grid size={{ xs: 12, sm: 6 }}>
                      <LanguageTabs languages={languages} spacing={1}>
                        {(l) => (
                          <TextField
                            size="small"
                            label={t("offers.slotTitle")}
                            placeholder={t("offers.slotTitlePlaceholder")}
                            value={slot.title[l] ?? ""}
                            onChange={(e) => setSlot(index, { title: { ...slot.title, [l]: e.target.value } })}
                          />
                        )}
                      </LanguageTabs>
                    </Grid>
                    <Grid size={{ xs: 6, sm: 3 }}>
                      <TextField
                        fullWidth
                        size="small"
                        type="number"
                        label={t("offers.slotQuantity")}
                        value={slot.quantity}
                        onChange={(e) => setSlot(index, { quantity: e.target.value })}
                        slotProps={{ htmlInput: { min: 1, max: 50 } }}
                      />
                    </Grid>
                    <Grid size={{ xs: 6, sm: 3 }}>
                      <FormControlLabel
                        control={<Switch checked={slot.allowDuplicates} onChange={(e) => setSlot(index, { allowDuplicates: e.target.checked })} />}
                        label={t("offers.allowDuplicates")}
                      />
                    </Grid>
                  </Grid>
                  <Autocomplete
                    multiple
                    disableCloseOnSelect
                    size="small"
                    options={options}
                    value={slot.items.map(resolve)}
                    isOptionEqualToValue={sameItem}
                    getOptionLabel={(o) => o.label}
                    getOptionKey={(o) => `${o.productId}:${o.variantId ?? ""}`}
                    onChange={(_, value) => setSlot(index, { items: value })}
                    renderInput={(params) => (
                      <TextField {...params} label={t("offers.slotProducts")} helperText={t("offers.slotProductsHint")} />
                    )}
                  />
                  <Grid container spacing={2}>
                    <Grid size={{ xs: 12, sm: 6 }}>
                      <Autocomplete
                        multiple
                        disableCloseOnSelect
                        size="small"
                        options={(categories ?? []).map((c) => c._id)}
                        value={slot.categories}
                        getOptionLabel={(id) => localized(categories?.find((c) => c._id === id)?.name, lang) || id}
                        onChange={(_, value) => setSlot(index, { categories: value })}
                        renderInput={(params) => <TextField {...params} label={t("offers.slotCategories")} />}
                      />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 6 }}>
                      <Autocomplete
                        multiple
                        disableCloseOnSelect
                        size="small"
                        options={(subCategories ?? []).map((c) => c._id)}
                        value={slot.subCategories}
                        getOptionLabel={(id) => localized(subCategories?.find((c) => c._id === id)?.name, lang) || id}
                        onChange={(_, value) => setSlot(index, { subCategories: value })}
                        renderInput={(params) => <TextField {...params} label={t("offers.slotSubCategories")} />}
                      />
                    </Grid>
                  </Grid>
                </Stack>
              </Paper>
            ))}

            {/* ── Surcharges ───────────────────────────────────── */}
            {form.pricingType === "fixed_price" && (
              <>
                <Divider />
                <Stack direction="row" justifyContent="space-between" alignItems="center">
                  <Box>
                    <Typography variant="subtitle1" fontWeight={700}>
                      {t("offers.surcharges")}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {t("offers.surchargesHint")}
                    </Typography>
                  </Box>
                  <Button size="small" startIcon={<Add />} onClick={() => set("surcharges", [...form.surcharges, { item: null, amount: "" }])}>
                    {t("offers.addSurcharge")}
                  </Button>
                </Stack>
                {form.surcharges.map((row, i) => (
                  <Stack key={i} direction="row" spacing={1} alignItems="center">
                    <Autocomplete
                      sx={{ flex: 1 }}
                      size="small"
                      options={options}
                      value={row.item ? resolve(row.item) : null}
                      isOptionEqualToValue={sameItem}
                      getOptionLabel={(o) => o.label}
                      getOptionKey={(o) => `${o.productId}:${o.variantId ?? ""}`}
                      onChange={(_, value) => set("surcharges", form.surcharges.map((s, k) => (k === i ? { ...s, item: value } : s)))}
                      renderInput={(params) => <TextField {...params} label={t("product")} />}
                    />
                    <TextField
                      size="small"
                      type="number"
                      sx={{ width: 140 }}
                      label={t("offers.surchargeAmount")}
                      value={row.amount}
                      onChange={(e) => set("surcharges", form.surcharges.map((s, k) => (k === i ? { ...s, amount: e.target.value } : s)))}
                      slotProps={{ input: { endAdornment: <InputAdornment position="end">{currency}</InputAdornment> } }}
                    />
                    <IconButton size="small" color="error" onClick={() => set("surcharges", form.surcharges.filter((_, k) => k !== i))}>
                      <DeleteOutline fontSize="small" />
                    </IconButton>
                  </Stack>
                ))}
              </>
            )}

            {/* ── Preview ───────────────────────────────────────── */}
            {preview && (
              <Alert severity={preview.high.saved > preview.high.base / 2 ? "warning" : "info"}>
                <Typography variant="body2" fontWeight={700} mb={0.5}>
                  {t("offers.previewTitle")}
                </Typography>
                <Typography variant="body2">
                  {t("offers.previewCheapest", {
                    base: formatMoney(Math.round(preview.low.base * 100) / 100, currency),
                    price: formatMoney(Math.round(preview.low.price * 100) / 100, currency),
                  })}
                </Typography>
                <Typography variant="body2">
                  {t("offers.previewDearest", {
                    base: formatMoney(Math.round(preview.high.base * 100) / 100, currency),
                    price: formatMoney(Math.round(preview.high.price * 100) / 100, currency),
                  })}
                </Typography>
              </Alert>
            )}

            <Divider />

            {/* ── When ───────────────────────────────────────── */}
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 4 }}>
                <TextField
                  fullWidth
                  size="small"
                  type="date"
                  label={t("startsOn")}
                  value={form.startsAt}
                  onChange={(e) => set("startsAt", e.target.value)}
                  slotProps={{ inputLabel: { shrink: true } }}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <TextField
                  fullWidth
                  size="small"
                  type="date"
                  label={t("expiresOn")}
                  value={form.expiresAt}
                  onChange={(e) => set("expiresAt", e.target.value)}
                  error={!!show("dates")}
                  helperText={show("dates")}
                  slotProps={{ inputLabel: { shrink: true } }}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <TextField
                  fullWidth
                  size="small"
                  type="number"
                  label={t("offers.usageLimit")}
                  value={form.usageLimit}
                  onChange={(e) => set("usageLimit", e.target.value)}
                  helperText={t("offers.usageLimitHint")}
                  slotProps={{ htmlInput: { min: 1 } }}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <FormControlLabel control={<Switch checked={form.isActive} onChange={(e) => set("isActive", e.target.checked)} />} label={t("active")} />
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <TextField
                  select
                  fullWidth
                  size="small"
                  label={t("offers.home.label")}
                  value={form.home}
                  onChange={(e) => set("home", e.target.value as HomeDisplay)}
                  helperText={form.home === "banner" ? t("offers.home.bannerHint") : undefined}
                >
                  {(["card", "banner", "hidden"] as const).map((h) => (
                    <MenuItem key={h} value={h}>
                      {t(`offers.home.${h}`)}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <TextField fullWidth size="small" type="number" label={t("offers.order")} value={form.order} onChange={(e) => set("order", e.target.value)} />
              </Grid>
            </Grid>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t("cancel")}</Button>
          <Button type="submit" variant="contained" disabled={mutation.isPending}>
            {t("save")}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
};

export default OfferFormDialog;
