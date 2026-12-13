"use client";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Box, Button, Chip, CircularProgress, Stack, Typography } from "@mui/material";
import { alpha } from "@mui/material/styles";
import CheckCircle from "@mui/icons-material/CheckCircle";
import { changeBreadCrumbActions, resetBreadCrumbActions } from "@/Store/slices/bread-crumb";
import { setSettings } from "@/Store/slices/settings";
import { useAppDispatch } from "@/Store/store";
import { usePermissions } from "@/Hooks/usePermissions";
import { SETTINGS_QUERY_KEY, useSettingsQuery } from "@/backend-api/settings/hooks";
import { updateSettings } from "@/backend-api/settings/mutations";
import { PRODUCT_CARD_STYLES, ProductCardStyle } from "@/backend-api/settings/types";
import { useProductsPageQuery } from "@/backend-api/products/hooks";
import { Product } from "@/backend-api/products/types";
import ProductCard from "@/components/ProductCard";

/** Stands in when the store has no products yet, or the user may not list them. */
const sampleProduct = (id: string, name: string, price: number, labels: string[]): Product =>
  ({
    _id: id,
    slug: id,
    name: { ar: name, en: name, es: name },
    images: [],
    price,
    variants: labels.map((label, i) => ({ _id: `${id}-${i}`, label, price: price + i * 50, stock: 5 })),
    category: { name: { ar: "عطور", en: "Fragrance", es: "Perfume" } },
    isActive: true,
    trackStock: false,
    stock: 5,
    allowBackorder: false,
  }) as unknown as Product;

const SAMPLES = [
  sampleProduct("sample-1", "Blue Storm", 600, ["100 ML", "50 ML", "30 ML"]),
  sampleProduct("sample-2", "Golden Amber", 450, ["50 ML"]),
];

const ProductCardStylePage = () => {
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const lang = i18n.language;
  const canEdit = can("settings", "update");

  const { data: settings, isLoading } = useSettingsQuery();
  const saved = settings?.productCardStyle ?? "classic";
  // Shown as chosen at once; rolled back if the save fails.
  const [pending, setPending] = useState<ProductCardStyle | null>(null);
  const current = pending ?? saved;

  const { data: productsPage } = useProductsPageQuery({ page: 1, limit: 2, status: "active" });
  const previewProducts = useMemo(() => {
    const real = productsPage?.data ?? [];
    return real.length >= 2 ? real.slice(0, 2) : [...real, ...SAMPLES].slice(0, 2);
  }, [productsPage]);

  const mutation = useMutation({
    mutationFn: (style: ProductCardStyle) => {
      const formData = new FormData();
      formData.append("productCardStyle", style);
      return updateSettings(formData);
    },
    onMutate: (style) => setPending(style),
    onSuccess: (_, style) => {
      toast.success(t("saveSuccessfully"));
      // The storefront reads the style from the store state, so it switches without a reload.
      dispatch(setSettings({ productCardStyle: style }));
      return queryClient.invalidateQueries({ queryKey: [SETTINGS_QUERY_KEY] });
    },
    onError: () => toast.error(t("somethingWentWrong")),
    onSettled: () => setPending(null),
  });

  useEffect(() => {
    dispatch(changeBreadCrumbActions({ breadCrumb: [{ title: t("productCardStyle") }] }));
    return () => {
      dispatch(resetBreadCrumbActions());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);

  const choose = (style: ProductCardStyle) => {
    if (!canEdit || style === current || mutation.isPending) return;
    mutation.mutate(style);
  };

  if (isLoading) {
    return (
      <Stack alignItems="center" py={8}>
        <CircularProgress size={32} />
      </Stack>
    );
  }

  return (
    <Stack spacing={2.5} pb={4}>
      <Typography variant="body2" color="text.secondary" maxWidth={720}>
        {t("productCardStyleIntro")}
      </Typography>

      <Box
        role="radiogroup"
        aria-label={t("productCardStyle")}
        sx={{
          display: "grid",
          gap: 2.5,
          gridTemplateColumns: { xs: "1fr", md: "repeat(2, 1fr)", xl: "repeat(3, 1fr)" },
        }}
      >
        {PRODUCT_CARD_STYLES.map((style) => {
          const selected = style === current;
          const saving = mutation.isPending && pending === style;
          return (
            <Box
              key={style}
              role="radio"
              aria-checked={selected}
              tabIndex={canEdit ? 0 : -1}
              onClick={() => choose(style)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  choose(style);
                }
              }}
              sx={(theme) => ({
                display: "flex",
                flexDirection: "column",
                borderRadius: 4,
                overflow: "hidden",
                bgcolor: "background.paper",
                cursor: canEdit && !selected ? "pointer" : "default",
                outline: "none",
                border: "2px solid",
                borderColor: selected ? "primary.main" : "divider",
                boxShadow: selected ? `0 0 0 4px ${alpha(theme.palette.primary.main, 0.12)}` : "none",
                transition: "border-color .2s, box-shadow .2s, transform .2s",
                "&:hover": canEdit && !selected ? { borderColor: alpha(theme.palette.primary.main, 0.5), transform: "translateY(-2px)" } : {},
                "&:focus-visible": { boxShadow: `0 0 0 4px ${alpha(theme.palette.primary.main, 0.3)}` },
              })}
            >
              {/* Live preview with the store's own products; inert so clicks pick the style instead of opening them */}
              <Box sx={{ bgcolor: "#F7F7F5", p: { xs: 1.5, sm: 2 }, position: "relative" }}>
                <div inert className="grid grid-cols-2 gap-3 select-none" dir={i18n.dir()}>
                  {previewProducts.map((product) => (
                    <ProductCard key={product._id} product={product} lang={lang} variant={style} />
                  ))}
                </div>
              </Box>

              <Stack direction="row" alignItems="flex-start" justifyContent="space-between" gap={1.5} p={2}>
                <Box minWidth={0}>
                  <Typography fontWeight={700}>{t(`productCardStyles.${style}.title`)}</Typography>
                  <Typography variant="body2" color="text.secondary" mt={0.5}>
                    {t(`productCardStyles.${style}.description`)}
                  </Typography>
                </Box>
                {selected ? (
                  <Chip
                    icon={saving ? <CircularProgress size={14} color="inherit" /> : <CheckCircle />}
                    label={t("productCardInUse")}
                    color="primary"
                    size="small"
                    sx={{ flexShrink: 0, fontWeight: 600 }}
                  />
                ) : (
                  canEdit && (
                    <Button
                      size="small"
                      variant="outlined"
                      disabled={mutation.isPending}
                      onClick={(e) => {
                        e.stopPropagation();
                        choose(style);
                      }}
                      sx={{ flexShrink: 0, borderRadius: 2, textTransform: "none", whiteSpace: "nowrap" }}
                    >
                      {t("productCardUse")}
                    </Button>
                  )
                )}
              </Stack>
            </Box>
          );
        })}
      </Box>
    </Stack>
  );
};

export default ProductCardStylePage;
