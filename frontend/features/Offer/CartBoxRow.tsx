"use client";

import Image from "next/image";
import { useTranslation } from "react-i18next";
import { Alert, Box, Button, Chip, IconButton, Paper, Stack, Tooltip, Typography } from "@mui/material";
import DeleteOutline from "@mui/icons-material/DeleteOutline";
import EditOutlined from "@mui/icons-material/EditOutlined";
import Inventory2Outlined from "@mui/icons-material/Inventory2Outlined";
import { CartBox } from "@/Store/slices/cart";
import { QuoteBox, QuoteLine } from "@/backend-api/orders/types";
import { getBackendUri } from "@/utils/helperFunctions";
import CustomLink from "@/components/CustomLink";
import { formatMoney, localized } from "@/features/Order/format";

/**
 * A box in the cart: its items, what it costs, and edit/remove for the whole
 * box. Items can't be changed one by one here — that's what editing is for.
 */
const CartBoxRow = ({
  box,
  quoted,
  lines,
  currency,
  onRemove,
}: {
  box: CartBox;
  quoted?: QuoteBox;
  /** The quote's lines for this box. */
  lines: QuoteLine[];
  currency: string;
  onRemove: () => void;
}) => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const lineFor = (productId: string, variantId: string | undefined, slot: number) =>
    lines.find((l) => l.productId === productId && (l.variantId ?? "") === (variantId ?? "") && (l.offerSlot ?? 0) === slot);
  const stockProblem = lines.some((l) => l.issue);
  const editHref = `/offers/${box.slug}?edit=${encodeURIComponent(box.instance)}`;

  return (
    <Paper variant="outlined" sx={{ p: 2, borderRadius: 3, borderColor: "primary.light" }}>
      <Stack direction="row" spacing={2} alignItems="flex-start">
        <Box
          sx={{
            position: "relative",
            width: 64,
            height: 64,
            borderRadius: 2,
            overflow: "hidden",
            bgcolor: "primary.50",
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {box.image ? (
            <Image src={getBackendUri(box.image)} alt="" fill style={{ objectFit: "cover" }} unoptimized />
          ) : (
            <Inventory2Outlined color="primary" />
          )}
        </Box>

        <Box flex={1} minWidth={0}>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
            <Typography fontWeight={700}>{localized(quoted?.name ?? box.name, lang)}</Typography>
            <Chip size="small" color="primary" variant="outlined" label={t("offers.itemsCount", { count: box.items.reduce((s, i) => s + i.quantity, 0) })} />
          </Stack>
          {quoted && (
            <Stack direction="row" spacing={1} alignItems="baseline" mt={0.5}>
              <Typography variant="body2" color="primary" fontWeight={700}>
                {formatMoney(quoted.price, currency)}
              </Typography>
              {quoted.discount > 0 && (
                <Typography variant="caption" color="text.secondary" sx={{ textDecoration: "line-through" }}>
                  {formatMoney(quoted.base, currency)}
                </Typography>
              )}
            </Stack>
          )}
        </Box>

        <Stack direction="row">
          <Tooltip title={t("offers.editBox")}>
            <CustomLink href={editHref}>
              <IconButton size="small" aria-label={t("offers.editBox")}>
                <EditOutlined fontSize="small" />
              </IconButton>
            </CustomLink>
          </Tooltip>
          <Tooltip title={t("remove")}>
            <IconButton size="small" color="error" onClick={onRemove} aria-label={t("remove")}>
              <DeleteOutline fontSize="small" />
            </IconButton>
          </Tooltip>
        </Stack>
      </Stack>

      <Stack spacing={0.75} mt={1.5} sx={{ ps: 1.5, borderInlineStart: "2px solid", borderColor: "divider" }}>
        {box.items.map((item) => {
          const line = lineFor(item.productId, item.variantId, item.slot);
          return (
            <Stack key={`${item.productId}:${item.variantId ?? ""}:${item.slot}`} direction="row" spacing={1} alignItems="center">
              <Typography variant="body2" sx={{ fontVariantNumeric: "tabular-nums" }} color="text.secondary">
                {item.quantity}×
              </Typography>
              <Typography variant="body2" noWrap flex={1} minWidth={0}>
                {localized(line?.name ?? item.name, lang)}
                {item.variantLabel ? ` · ${item.variantLabel}` : ""}
              </Typography>
              {line?.issue && (
                <Typography variant="caption" color="error.main" whiteSpace="nowrap">
                  {line.issue === "insufficient_stock" ? t("outOfStock") : t("noLongerAvailable")}
                </Typography>
              )}
            </Stack>
          );
        })}
      </Stack>

      {(quoted?.issue || stockProblem) && (
        <Alert
          severity="warning"
          sx={{ mt: 1.5 }}
          action={
            quoted?.issue === "offer_unavailable" ? (
              <Button color="inherit" size="small" onClick={onRemove}>
                {t("remove")}
              </Button>
            ) : (
              <CustomLink href={editHref}>
                <Button color="inherit" size="small">
                  {t("offers.editBox")}
                </Button>
              </CustomLink>
            )
          }
        >
          {quoted?.issue ? t(`offers.issue.${quoted.issue}`) : t("offers.itemOutOfStock")}
        </Alert>
      )}
    </Paper>
  );
};

export default CartBoxRow;
