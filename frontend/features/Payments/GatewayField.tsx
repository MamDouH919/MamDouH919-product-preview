"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Chip, IconButton, InputAdornment, Stack, TextField, Typography } from "@mui/material";
import { CheckCircle, Visibility, VisibilityOff } from "@mui/icons-material";
import type { GatewayField as Field } from "@/backend-api/payments/types";

type Props = {
  field: Field;
  lang: "en" | "ar" | "es";
  value: string;
  /** A secret the server already holds; it is never sent back, so the input stays blank. */
  saved: boolean;
  onChange: (value: string) => void;
};

/** One credential: its name above the input, so a saved or empty field is readable without focusing it. */
const GatewayField = ({ field, lang, value, saved, onChange }: Props) => {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  const id = `gateway-${field.key}`;
  const hint = field.hint?.[lang];

  return (
    <Stack spacing={0.75}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
        <Typography component="label" htmlFor={id} variant="body2" fontWeight={600}>
          {field.label[lang]}
          {field.required && (
            <Typography component="span" color="error" aria-hidden>
              {" *"}
            </Typography>
          )}
        </Typography>
        {saved && <Chip size="small" variant="outlined" color="success" icon={<CheckCircle />} label={t("paymentSecretStored")} />}
      </Stack>
      <TextField
        id={id}
        fullWidth
        size="small"
        required={field.required && !saved}
        type={field.secret && !shown ? "password" : "text"}
        autoComplete={field.secret ? "new-password" : "off"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={saved ? t("paymentSecretSaved") : field.placeholder}
        helperText={hint}
        slotProps={{
          // Keys are Latin text: read left to right whatever the dashboard language.
          htmlInput: { dir: "ltr", spellCheck: false },
          input: {
            endAdornment: field.secret && value && (
              <InputAdornment position="end">
                <IconButton size="small" edge="end" aria-label={t(shown ? "paymentHideSecret" : "paymentShowSecret")} onClick={() => setShown((s) => !s)}>
                  {shown ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}
                </IconButton>
              </InputAdornment>
            ),
          },
          formHelperText: { sx: { mx: 0 } },
        }}
      />
    </Stack>
  );
};

export default GatewayField;
