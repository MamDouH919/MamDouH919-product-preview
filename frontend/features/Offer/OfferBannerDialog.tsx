"use client";

import { useState } from "react";
import Image from "next/image";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import LanguageTabs from "@/components/LanguageTabs";
import { OFFER_BANNERS_QUERY_KEY, OFFERS_QUERY_KEY } from "@/backend-api/offers/hooks";
import { saveOfferBanner, setOfferBannerImage } from "@/backend-api/offers/mutations";
import { OFFER_BANNER_PLACEMENTS, Offer, OfferBannerPlacement } from "@/backend-api/offers/types";
import { LocalizedField } from "@/backend-api/globalTypes";
import { localized } from "@/features/Order/format";
import { useContentLanguages } from "@/lib/useContentLanguages";
import { getBackendUri } from "@/utils/helperFunctions";

const LINK = /^\/(?!\/)|^https?:\/\//i;

/**
 * A box's block on the home page: its picture beside a title, a description
 * and a button. Texts start as the box's own; whatever is left empty keeps
 * following the box, and the button leads to the box's page unless given a link.
 */
export default function OfferBannerDialog({ offer, onClose }: { offer: Offer; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const { languages, fill } = useContentLanguages();
  const banner = offer.banner;

  // Shown as this banner now, or not yet: opening the dialog suggests switching to it.
  const [enabled, setEnabled] = useState(banner ? !!banner.enabled && offer.showOnHome : true);
  const [placement, setPlacement] = useState<OfferBannerPlacement>(banner?.placement ?? "after_offers");
  const [title, setTitle] = useState<LocalizedField>(banner?.title ?? offer.name ?? {});
  const [description, setDescription] = useState<LocalizedField>(banner?.description ?? offer.description ?? {});
  const [buttonLabel, setButtonLabel] = useState<LocalizedField>(banner?.buttonLabel ?? {});
  const [link, setLink] = useState(banner?.link ?? "");
  // undefined: as saved; null: back to the box's picture; a file: a new one.
  const [image, setImage] = useState<File | null | undefined>(undefined);

  const ownImage = image === undefined ? banner?.image : undefined;
  const preview = image ? URL.createObjectURL(image) : ownImage ? getBackendUri(ownImage) : offer.image ? getBackendUri(offer.image) : null;
  const linkError = !!link.trim() && !LINK.test(link.trim());

  const mutation = useMutation({
    mutationFn: async () => {
      const saved = await saveOfferBanner({
        id: offer._id,
        data: {
          enabled,
          placement,
          title: fill(title),
          description: fill(description),
          buttonLabel: fill(buttonLabel),
          link: link.trim(),
        },
      });
      if (image !== undefined) return setOfferBannerImage({ id: offer._id, file: image });
      return saved;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [OFFERS_QUERY_KEY] });
      queryClient.invalidateQueries({ queryKey: [OFFER_BANNERS_QUERY_KEY] });
      toast.success(t("saveSuccessfully"));
      onClose();
    },
    onError: (error: any) => {
      const message = error?.response?.data?.message;
      toast.error((Array.isArray(message) ? message[0] : message) ?? t("somethingWentWrong"));
    },
  });

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>
        {t("offers.banner.title")}
        <Typography variant="body2" color="text.secondary">
          {localized(offer.name, i18n.language)}
        </Typography>
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.5}>
          <Alert severity="info">{t("offers.banner.hint")}</Alert>

          <FormControlLabel
            control={<Switch checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />}
            label={t("offers.banner.enabled")}
          />

          <TextField
            select
            size="small"
            label={t("offers.banner.placement")}
            value={placement}
            onChange={(e) => setPlacement(e.target.value as OfferBannerPlacement)}
            helperText={t("offers.banner.placementHint")}
          >
            {OFFER_BANNER_PLACEMENTS.map((p) => (
              <MenuItem key={p} value={p}>
                {t(`offers.banner.placements.${p}`)}
              </MenuItem>
            ))}
          </TextField>

          <Stack direction="row" spacing={2} alignItems="center">
            <Box sx={{ position: "relative", width: 120, height: 80, borderRadius: 1.5, overflow: "hidden", bgcolor: "action.hover", flexShrink: 0 }}>
              {preview && <Image src={preview} alt="" fill style={{ objectFit: "cover" }} unoptimized />}
            </Box>
            <Stack spacing={1} alignItems="flex-start">
              <Typography variant="caption" color="text.secondary">
                {image || ownImage ? t("offers.banner.ownImage") : t("offers.banner.boxImage")}
              </Typography>
              <Stack direction="row" spacing={1}>
                <Button component="label" variant="outlined" size="small">
                  {t("offers.changeImage")}
                  <input hidden type="file" accept="image/*" onChange={(e) => setImage(e.target.files?.[0] ?? undefined)} />
                </Button>
                {(image || ownImage) && (
                  <Button size="small" color="inherit" onClick={() => setImage(banner?.image ? null : undefined)}>
                    {t("offers.banner.useBoxImage")}
                  </Button>
                )}
              </Stack>
            </Stack>
          </Stack>

          <LanguageTabs languages={languages}>
            {(l) => (
              <>
                <TextField
                  size="small"
                  label={t("title")}
                  value={title[l] ?? ""}
                  onChange={(e) => setTitle({ ...title, [l]: e.target.value })}
                  placeholder={offer.name?.[l]}
                />
                <TextField
                  size="small"
                  multiline
                  minRows={3}
                  label={t("description")}
                  value={description[l] ?? ""}
                  onChange={(e) => setDescription({ ...description, [l]: e.target.value })}
                />
                <TextField
                  size="small"
                  label={t("offers.banner.buttonLabel")}
                  value={buttonLabel[l] ?? ""}
                  onChange={(e) => setButtonLabel({ ...buttonLabel, [l]: e.target.value })}
                  placeholder={t("offers.buildYourBox")}
                />
              </>
            )}
          </LanguageTabs>

          <TextField
            size="small"
            label={t("offers.banner.link")}
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder={`/offers/${offer.slug}`}
            error={linkError}
            helperText={linkError ? t("offers.banner.linkInvalid") : t("offers.banner.linkHint")}
            slotProps={{ htmlInput: { dir: "ltr" } }}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t("cancel")}</Button>
        <Button variant="contained" onClick={() => mutation.mutate()} disabled={mutation.isPending || linkError}>
          {t("save")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
