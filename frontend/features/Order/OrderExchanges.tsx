"use client";

import { useTranslation } from "react-i18next";
import { Divider, Paper, Stack, Typography } from "@mui/material";
import SwapHoriz from "@mui/icons-material/SwapHoriz";
import { ExchangedItem, OrderExchange } from "@/backend-api/orders/types";
import { formatDateTime, localized } from "@/features/Order/format";

/** The customer's view of the items swapped on their order: what for what, and when. */
export default function OrderExchanges({ exchanges }: { exchanges?: OrderExchange[] }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  if (!exchanges?.length) return null;

  const name = (item: ExchangedItem) =>
    item.variantLabel ? `${localized(item.name, lang)} — ${item.variantLabel}` : localized(item.name, lang);

  return (
    <Paper variant="outlined" sx={{ p: 3, borderRadius: 3 }}>
      <Stack direction="row" spacing={1} alignItems="center" mb={1.5}>
        <SwapHoriz fontSize="small" color="action" />
        <Typography variant="subtitle2" fontWeight={700}>
          {t("exchange.customerTitle")}
        </Typography>
      </Stack>
      <Stack spacing={1.5} divider={<Divider flexItem />}>
        {exchanges.map((x) => (
          <Stack key={x._id} spacing={0.25}>
            <Typography variant="body2">
              {t("exchange.replaced", { count: x.quantity, from: name(x.from), to: name(x.to) })}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {formatDateTime(x.at, lang)}
            </Typography>
          </Stack>
        ))}
      </Stack>
    </Paper>
  );
}
