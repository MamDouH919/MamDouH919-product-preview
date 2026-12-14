"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Avatar,
  Box,
  Checkbox,
  FormControlLabel,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import Add from "@mui/icons-material/Add";
import Remove from "@mui/icons-material/Remove";
import Inventory2Outlined from "@mui/icons-material/Inventory2Outlined";
import { CreateReturnPayload, RETURN_REASONS, ReturnReason, ReturnableLine } from "@/backend-api/returns/types";
import { getBackendUri } from "@/utils/helperFunctions";
import { localized } from "@/features/Order/format";

/**
 * Picking what to send back: a quantity per line (0 to leave it out), a reason
 * and an optional note. Used by customers on their order and by admins
 * opening a return for a phone or in-store customer.
 */
export default function ReturnRequestDialog({
  open,
  orderId,
  lines,
  pending,
  title,
  hint,
  onClose,
  onSubmit,
}: {
  open: boolean;
  orderId: string;
  lines: ReturnableLine[];
  pending: boolean;
  title: string;
  hint?: string;
  onClose: () => void;
  onSubmit: (payload: CreateReturnPayload) => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [reason, setReason] = useState<ReturnReason | "">("");
  const [note, setNote] = useState("");

  const chosen = Object.entries(quantities)
    .filter(([, q]) => q > 0)
    .map(([lineIndex, quantity]) => ({ lineIndex: Number(lineIndex), quantity }));
  const canSubmit = chosen.length > 0 && !!reason && !pending;
  const step = (line: ReturnableLine, by: number) =>
    setQuantities((prev) => ({
      ...prev,
      [line.lineIndex]: Math.min(line.returnable, Math.max(0, (prev[line.lineIndex] ?? 0) + by)),
    }));

  // A box goes back whole: one switch picks every item of it, in full.
  const boxes = [...new Set(lines.filter((l) => l.offer).map((l) => l.offer!.instance))].map((instance) => {
    const items = lines.filter((l) => l.offer?.instance === instance);
    return { instance, name: items[0].offer!.name, items, open: items.every((l) => l.returnable > 0) };
  });
  const toggleBox = (items: ReturnableLine[], on: boolean) =>
    setQuantities((prev) => ({ ...prev, ...Object.fromEntries(items.map((l) => [l.lineIndex, on ? l.returnable : 0])) }));

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} pt={1}>
          {hint && (
            <Typography variant="body2" color="text.secondary">
              {hint}
            </Typography>
          )}
          {boxes.map((box) => (
            <Box key={box.instance} sx={{ border: 1, borderColor: "divider", borderRadius: 2, p: 1.5 }}>
              <FormControlLabel
                disabled={!box.open}
                control={
                  <Checkbox
                    checked={box.items.every((l) => (quantities[l.lineIndex] ?? 0) > 0)}
                    onChange={(e) => toggleBox(box.items, e.target.checked)}
                  />
                }
                label={
                  <Stack direction="row" spacing={1} alignItems="center">
                    <Inventory2Outlined fontSize="small" color="primary" />
                    <Typography fontWeight={700}>{localized(box.name, lang) || t("offers.box")}</Typography>
                  </Stack>
                }
              />
              <Typography variant="caption" color="text.secondary" display="block" mb={1}>
                {box.open ? t("offers.returnWholeBox") : t("alreadyReturned")}
              </Typography>
              {box.items.map((l) => (
                <Typography key={l.lineIndex} variant="body2" sx={{ ps: 4 }}>
                  {l.purchased}× {localized(l.name, lang)}
                  {l.variantLabel ? ` · ${l.variantLabel}` : ""}
                </Typography>
              ))}
            </Box>
          ))}
          <Stack spacing={1.5}>
            {lines.filter((l) => !l.offer).map((line) => {
              const value = quantities[line.lineIndex] ?? 0;
              const disabled = line.returnable === 0;
              return (
                <Stack key={line.lineIndex} direction="row" spacing={1.5} alignItems="center" sx={{ opacity: disabled ? 0.5 : 1 }}>
                  <Avatar variant="rounded" src={line.image ? getBackendUri(line.image) ?? undefined : undefined} sx={{ width: 44, height: 44 }} />
                  <Box flex={1} minWidth={0}>
                    <Typography variant="body2" fontWeight={600} noWrap>
                      {localized(line.name, lang)}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {line.variantLabel ? `${line.variantLabel} · ` : ""}
                      {disabled ? t("alreadyReturned") : t("canReturnUpTo", { count: line.returnable })}
                    </Typography>
                  </Box>
                  <Stack direction="row" alignItems="center" spacing={0.5}>
                    <IconButton size="small" onClick={() => step(line, -1)} disabled={disabled || value === 0} aria-label={t("decrease")}>
                      <Remove fontSize="small" />
                    </IconButton>
                    <Typography width={24} textAlign="center" fontWeight={700} sx={{ fontVariantNumeric: "tabular-nums" }}>
                      {value}
                    </Typography>
                    <IconButton
                      size="small"
                      onClick={() => step(line, 1)}
                      disabled={disabled || value >= line.returnable}
                      aria-label={t("increase")}
                    >
                      <Add fontSize="small" />
                    </IconButton>
                  </Stack>
                </Stack>
              );
            })}
          </Stack>

          <TextField select label={t("returnReasonLabel")} value={reason} onChange={(e) => setReason(e.target.value as ReturnReason)} required fullWidth>
            {RETURN_REASONS.map((r) => (
              <MenuItem key={r} value={r}>
                {t(`returnReason.${r}`)}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label={t("noteOptional")}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            multiline
            minRows={2}
            fullWidth
            slotProps={{ htmlInput: { maxLength: 1000 } }}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t("cancel")}</Button>
        <Button
          variant="contained"
          disabled={!canSubmit}
          onClick={() => reason && onSubmit({ orderId, items: chosen, reason, note: note.trim() || undefined })}
        >
          {t("submitReturn")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
