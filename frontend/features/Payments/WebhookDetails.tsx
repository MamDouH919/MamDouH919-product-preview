"use client";

import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Box, IconButton, Stack, Tooltip, Typography } from "@mui/material";
import { ContentCopy } from "@mui/icons-material";

/** A value to paste into the gateway's dashboard, with a button that copies it. */
const CopyRow = ({ value }: { value: string }) => {
  const { t } = useTranslation();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(t("paymentCopied"));
    } catch {
      toast.error(t("somethingWentWrong"));
    }
  };

  return (
    <Stack
      direction="row"
      alignItems="center"
      spacing={1}
      dir="ltr"
      sx={{ px: 1.5, py: 0.5, borderRadius: 1, border: 1, borderColor: "divider", bgcolor: "action.hover" }}
    >
      <Box component="code" sx={{ flexGrow: 1, minWidth: 0, overflowWrap: "anywhere", fontSize: 13, textAlign: "start" }}>
        {value}
      </Box>
      <Tooltip title={t("paymentCopy")}>
        <IconButton size="small" aria-label={`${t("paymentCopy")} ${value}`} onClick={copy}>
          <ContentCopy fontSize="small" />
        </IconButton>
      </Tooltip>
    </Stack>
  );
};

/** The webhook address, plus the events to subscribe to for a gateway where it is registered by hand. */
const WebhookDetails = ({ url, events }: { url: string; events?: string[] }) => {
  const { t } = useTranslation();

  return (
    <Stack spacing={1.5}>
      <Stack spacing={0.75}>
        <Typography variant="body2" fontWeight={600}>
          {t("paymentWebhookUrl")}
        </Typography>
        <CopyRow value={url} />
      </Stack>
      {!!events?.length && (
        <Stack spacing={0.75}>
          <Typography variant="body2" fontWeight={600}>
            {t("paymentWebhookEvents")}
          </Typography>
          {events.map((event) => (
            <CopyRow key={event} value={event} />
          ))}
        </Stack>
      )}
    </Stack>
  );
};

export default WebhookDetails;
