import { useState } from "react";
import { Control } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Stack, Tab, Tabs } from "@mui/material";
import TextInputComponent from "@/components/MUI/ControlMUItextField";
import { useStoreLocales } from "@/lib/storeLocalesContext";
import SettingsSection from "./SettingsSection";
import type { SettingsFormValues } from "./types";

/** The store's name and description, in each language its site is published in. */
const SiteInfoSection = ({ control }: { control: Control<SettingsFormValues> }) => {
  const { t } = useTranslation();
  const { languages, multilingual } = useStoreLocales();
  const [activeTab, setActiveTab] = useState(0);

  return (
    <SettingsSection title={t("siteInfo")}>
      {multilingual && (
        <Tabs value={activeTab} onChange={(_, v) => setActiveTab(v)} variant="fullWidth" sx={{ mb: 2 }}>
          {languages.map((lang) => (
            <Tab key={lang} label={t(lang)} />
          ))}
        </Tabs>
      )}

      {languages.map((lang, i) => (
        <Stack key={lang} spacing={2} sx={{ display: activeTab === i ? "flex" : "none" }}>
          <TextInputComponent
            name={`siteTitle.${lang}`}
            label={t("siteTitle")}
            helperText={t("siteTitleHint")}
            control={control}
          />
          <TextInputComponent
            name={`siteDescription.${lang}`}
            label={t("siteDescription")}
            helperText={t("siteDescriptionHint")}
            control={control}
            multiline
            rows={3}
          />
        </Stack>
      ))}
    </SettingsSection>
  );
};

export default SiteInfoSection;
