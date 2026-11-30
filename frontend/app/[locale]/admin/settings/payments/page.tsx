"use client";

import { type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Collapse,
  FormControlLabel,
  Paper,
  Stack,
  Switch,
  Typography,
} from "@mui/material";
import { ExpandLess, ExpandMore } from "@mui/icons-material";
import { GATEWAY_SETTINGS_QUERY_KEY, ONLINE_AVAILABLE_QUERY_KEY, useGatewaySettingsQuery } from "@/backend-api/payments/hooks";
import type { GatewayField as Field, GatewaySettings } from "@/backend-api/payments/types";
import { testGatewaySettings, updateGatewaySettings } from "@/backend-api/payments/mutations";
import GatewayField from "@/features/Payments/GatewayField";
import GatewayPayoutsCard from "@/features/Payments/GatewayPayoutsCard";
import GatewayPicker from "@/features/Payments/GatewayPicker";
import WebhookDetails from "@/features/Payments/WebhookDetails";
import { useStoreModules } from "@/Hooks/useStoreModules";
import { useAppDispatch } from "@/Store/store";
import { changeBreadCrumbActions, resetBreadCrumbActions } from "@/Store/slices/bread-crumb";

/** A numbered block of the form, so the order of the setup steps is visible. */
const Section = ({ step, title, hint, children }: { step: number; title: string; hint?: string; children: ReactNode }) => (
  <Paper component="section" variant="outlined" sx={{ p: { xs: 2, sm: 3 }, borderRadius: 2 }}>
    <Stack spacing={2}>
      <Stack direction="row" spacing={1.5} alignItems="flex-start">
        <Box
          aria-hidden
          sx={{ width: 28, height: 28, flexShrink: 0, borderRadius: "50%", display: "grid", placeItems: "center", bgcolor: "primary.main", color: "primary.contrastText", fontSize: 14, fontWeight: 700 }}
        >
          {step}
        </Box>
        <Box>
          <Typography component="h3" variant="subtitle1" fontWeight={700}>
            {title}
          </Typography>
          {hint && (
            <Typography variant="body2" color="text.secondary">
              {hint}
            </Typography>
          )}
        </Box>
      </Stack>
      {children}
    </Stack>
  </Paper>
);

/**
 * The store's payment-gateway account. The fields come from the gateway
 * itself (the API describes them), so adding a gateway needs no change here.
 * Saved secrets are never shown: a blank secret field means "keep it".
 */
const PaymentSettingsForm = ({ settings }: { settings: GatewaySettings }) => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "ar" || i18n.language === "es" ? i18n.language : "en";
  const queryClient = useQueryClient();
  const { has } = useStoreModules();

  const [provider, setProvider] = useState<string>(settings.provider ?? settings.providers[0]?.id ?? "");
  const [enabled, setEnabled] = useState(settings.enabled);
  const [showOptional, setShowOptional] = useState(false);
  // Typed values per gateway, so switching between them doesn't lose what was typed.
  // Plain fields start from what is saved; secrets start blank.
  const [typed, setTyped] = useState<Record<string, Record<string, string>>>(() =>
    Object.fromEntries(settings.providers.map((p) => [p.id, { ...p.values }]))
  );

  const current = settings.providers.find((p) => p.id === provider)!;
  const values = typed[provider] ?? {};
  // What checkout charges through now — not necessarily the gateway being looked at.
  const saved = settings.providers.find((p) => p.id === settings.provider);
  const active = settings.enabled && saved?.complete ? saved : undefined;
  const switchingFrom = enabled && active && active.id !== provider ? active : undefined;

  const onError = (error: any) => {
    const message = error?.response?.data?.message;
    toast.error(Array.isArray(message) ? message.join(", ") : (message ?? t("somethingWentWrong")));
  };

  const save = useMutation({
    mutationFn: updateGatewaySettings,
    onSuccess: (_, sent) => {
      // What was typed is saved now; a secret field goes back to "saved — leave empty to keep".
      const target = settings.providers.find((p) => p.id === sent.provider);
      if (target) {
        setTyped((all) => ({
          ...all,
          [target.id]: Object.fromEntries(Object.entries(all[target.id] ?? {}).filter(([key]) => !target.fields.find((f) => f.key === key)?.secret)),
        }));
      }
      queryClient.invalidateQueries({ queryKey: [GATEWAY_SETTINGS_QUERY_KEY] });
      queryClient.invalidateQueries({ queryKey: [ONLINE_AVAILABLE_QUERY_KEY] });
      toast.success(t("saveSuccessfully"));
    },
    onError,
  });

  const test = useMutation({
    mutationFn: testGatewaySettings,
    onSuccess: () => toast.success(t("paymentKeysWork")),
    onError,
  });

  const set = (key: string, value: string) =>
    setTyped((all) => ({ ...all, [provider]: { ...(all[provider] ?? {}), [key]: value } }));

  // A required secret is satisfied by a saved value or a freshly typed one.
  const missing = current.fields.filter(
    (f) => f.required && !(values[f.key]?.trim() || (f.secret && current.secretsSet.includes(f.key)))
  );
  const payload = { provider, credentials: values };

  const required = current.fields.filter((f) => f.required);
  const optional = current.fields.filter((f) => !f.required);
  const input = (field: Field) => (
    <GatewayField
      // Keyed by gateway too: both have a "secretKey", and a revealed one must not stay revealed.
      key={`${provider}-${field.key}`}
      field={field}
      lang={lang}
      value={values[field.key] ?? ""}
      saved={field.secret && current.secretsSet.includes(field.key)}
      onChange={(value) => set(field.key, value)}
    />
  );

  // A gateway registered by hand gets its webhook step first: one of its keys only exists after it.
  const manualWebhook = !!current.webhookEvents?.length;
  const webhook = <WebhookDetails url={`${settings.webhookBase}/${provider}`} events={current.webhookEvents} />;

  return (
    <Stack spacing={2} maxWidth={760} width="100%" mx="auto">
      <Box>
        <Typography variant="h6" fontWeight={700}>
          {t("paymentSettings")}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {t("paymentSettingsDescription")}
        </Typography>
      </Box>

      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, borderRadius: 2 }}>
        <Stack spacing={1.5}>
          <FormControlLabel
            control={<Switch checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />}
            label={<Typography fontWeight={700}>{t("paymentOnlineEnabled")}</Typography>}
          />
          {/* Describes what is saved, not the unsaved switch above. */}
          <Alert severity={active ? "success" : "info"}>
            {active ? t("paymentStatusOn", { gateway: active.name }) : t("paymentStatusOff")}
          </Alert>
        </Stack>
      </Paper>

      <Section step={1} title={t("paymentChooseGateway")}>
        <GatewayPicker providers={settings.providers} selected={provider} activeId={active?.id ?? null} onSelect={setProvider} />
      </Section>

      {manualWebhook && (
        <Section step={2} title={t("paymentWebhookStep", { gateway: current.name })} hint={t("paymentWebhookStepHint", { gateway: current.name })}>
          {webhook}
        </Section>
      )}

      <Section step={manualWebhook ? 3 : 2} title={t("paymentKeysStep", { gateway: current.name })} hint={t("paymentKeysStepHint")}>
        <Stack spacing={2.5}>
          {required.map(input)}
          {optional.length > 0 && (
            <Box>
              <Button
                color="inherit"
                aria-expanded={showOptional}
                endIcon={showOptional ? <ExpandLess /> : <ExpandMore />}
                onClick={() => setShowOptional((open) => !open)}
              >
                {t("paymentOptionalFields")}
              </Button>
              <Collapse in={showOptional}>
                <Stack spacing={2.5} pt={1.5}>
                  {optional.map(input)}
                </Stack>
              </Collapse>
            </Box>
          )}
          {!manualWebhook && (
            <Alert severity="info" icon={false} sx={{ "& .MuiAlert-message": { width: "100%" } }}>
              <Stack spacing={1.5}>
                <Typography variant="body2">{t("paymentWebhookAuto", { gateway: current.name })}</Typography>
                {webhook}
              </Stack>
            </Alert>
          )}
        </Stack>
      </Section>

      {switchingFrom && (
        <Alert severity="warning">{t("paymentSwitchNote", { from: switchingFrom.name, to: current.name })}</Alert>
      )}
      {enabled && missing.length > 0 && (
        <Alert severity="warning">{t("paymentMissing", { fields: missing.map((f) => f.label[lang]).join(lang === "ar" ? "، " : ", ") })}</Alert>
      )}

      <Stack direction={{ xs: "column-reverse", sm: "row" }} spacing={1.5} justifyContent="flex-end">
        <Button variant="outlined" disabled={test.isPending || missing.length > 0} onClick={() => test.mutate(payload)}>
          {test.isPending ? <CircularProgress size={18} /> : t("paymentTestKeys")}
        </Button>
        <Button
          variant="contained"
          // Keeps the gateway's name as written ("Stripe", not "STRIPE").
          sx={{ textTransform: "none" }}
          disabled={save.isPending || (enabled && missing.length > 0)}
          onClick={() => save.mutate({ ...payload, enabled })}
        >
          {save.isPending ? (
            <CircularProgress size={18} color="inherit" />
          ) : switchingFrom ? (
            t("paymentSaveAndSwitch", { gateway: current.name })
          ) : (
            t("save")
          )}
        </Button>
      </Stack>

      {has("finance") && <GatewayPayoutsCard />}
    </Stack>
  );
};


const PaymentSettingsPage = () => {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { data: settings, isLoading } = useGatewaySettingsQuery();

  useEffect(() => {
    dispatch(changeBreadCrumbActions({ breadCrumb: [{ title: t("settings") }, { title: t("paymentSettings") }] }));
    return () => {
      dispatch(resetBreadCrumbActions());
    };
  }, [dispatch, t]);

  if (isLoading || !settings) {
    return (
      <Stack alignItems="center" py={8}>
        <CircularProgress />
      </Stack>
    );
  }
  return <PaymentSettingsForm settings={settings} />;
};

export default PaymentSettingsPage;
