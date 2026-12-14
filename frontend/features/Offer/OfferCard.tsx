"use client";

import Image from "next/image";
import { useTranslation } from "react-i18next";
import { Box, Button, Paper, Stack, Typography } from "@mui/material";
import Inventory2Outlined from "@mui/icons-material/Inventory2Outlined";
import { PublicOffer } from "@/backend-api/offers/types";
import { getBackendUri } from "@/utils/helperFunctions";
import { useCurrency } from "@/Hooks/useCurrency";
import CustomLink from "@/components/CustomLink";
import { localized } from "@/features/Order/format";
import { offerDeal } from "./offerText";

/** An offer on the home page or the offers list: what it is and a way in. */
const OfferCard = ({ offer }: { offer: PublicOffer }) => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const currency = useCurrency();
  const href = `/offers/${offer.slug}`;

  return (
    <Paper variant="outlined" sx={{ borderRadius: 3, overflow: "hidden", height: "100%", display: "flex", flexDirection: "column" }}>
      <CustomLink href={href}>
        <Box
          sx={{
            position: "relative",
            aspectRatio: "16 / 10",
            bgcolor: "action.hover",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {offer.image ? (
            <Image src={getBackendUri(offer.image)} alt={localized(offer.name, lang)} fill style={{ objectFit: "cover" }} unoptimized />
          ) : (
            <Inventory2Outlined color="primary" sx={{ fontSize: 56, opacity: 0.6 }} />
          )}
        </Box>
      </CustomLink>
      <Stack spacing={1} p={2} flex={1}>
        <Typography fontWeight={700}>{localized(offer.name, lang)}</Typography>
        <Typography variant="body2" color="primary" fontWeight={700}>
          {offerDeal(offer, t, currency)}
        </Typography>
        {localized(offer.description, lang) && (
          <Typography variant="body2" color="text.secondary" sx={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
            {localized(offer.description, lang)}
          </Typography>
        )}
        <Box flex={1} />
        <CustomLink href={href}>
          <Button variant="contained" fullWidth sx={{ borderRadius: 2 }}>
            {t("offers.buildYourBox")}
          </Button>
        </CustomLink>
      </Stack>
    </Paper>
  );
};

export default OfferCard;
