"use client";

import { useTranslation } from "react-i18next";
import { Box, ButtonBase, Chip, Radio, Stack, Typography } from "@mui/material";
import type { GatewayProvider } from "@/backend-api/payments/types";

type Props = {
  providers: GatewayProvider[];
  selected: string;
  /** The gateway checkout is charging through right now, if online payment is on. */
  activeId: string | null;
  onSelect: (id: string) => void;
};

/** One card per gateway, saying which one is in use and which still needs its keys. */
const GatewayPicker = ({ providers, selected, activeId, onSelect }: Props) => {
  const { t } = useTranslation();

  return (
    <Box
      role="radiogroup"
      aria-label={t("paymentChooseGateway")}
      sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))" } }}
    >
      {providers.map((p) => {
        const checked = p.id === selected;
        const status =
          p.id === activeId
            ? { color: "success" as const, label: t("paymentGatewayInUse") }
            : p.complete
              ? { color: "info" as const, label: t("paymentGatewayReady") }
              : { color: "default" as const, label: t("paymentGatewayNeedsSetup") };
        return (
          <ButtonBase
            key={p.id}
            role="radio"
            aria-checked={checked}
            onClick={() => onSelect(p.id)}
            sx={{
              p: 1.5,
              borderRadius: 2,
              border: 2,
              borderColor: checked ? "primary.main" : "divider",
              bgcolor: checked ? "action.selected" : "background.paper",
              justifyContent: "flex-start",
              textAlign: "start",
              "&.Mui-focusVisible": { outline: "2px solid", outlineColor: "primary.main", outlineOffset: 2 },
            }}
          >
            <Stack direction="row" alignItems="center" spacing={1} width="100%">
              <Radio checked={checked} tabIndex={-1} disableRipple size="small" slotProps={{ input: { "aria-hidden": true } }} />
              <Typography fontWeight={700} flexGrow={1}>
                {p.name}
              </Typography>
              <Chip size="small" color={status.color} label={status.label} />
            </Stack>
          </ButtonBase>
        );
      })}
    </Box>
  );
};

export default GatewayPicker;
