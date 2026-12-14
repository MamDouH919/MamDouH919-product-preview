"use client";

import { useTranslation } from "react-i18next";
import { CircularProgress, Container, Stack, Typography } from "@mui/material";
import Inventory2Outlined from "@mui/icons-material/Inventory2Outlined";
import { usePublicOffersQuery } from "@/backend-api/offers/hooks";
import OfferCard from "./OfferCard";

/** Every offer on sale now. */
const OffersList = () => {
  const { t } = useTranslation();
  const { data, isLoading } = usePublicOffersQuery();

  return (
    <Container maxWidth="lg" sx={{ py: { xs: 3, md: 5 } }}>
      <Typography variant="h5" fontWeight={700} mb={3}>
        {t("offers.title")}
      </Typography>
      {isLoading ? (
        <Stack alignItems="center" py={8}>
          <CircularProgress />
        </Stack>
      ) : !data?.length ? (
        <Stack alignItems="center" py={8} spacing={1} color="text.secondary">
          <Inventory2Outlined sx={{ fontSize: 56, opacity: 0.4 }} />
          <Typography>{t("offers.none")}</Typography>
        </Stack>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.map((offer) => (
            <OfferCard key={offer._id} offer={offer} />
          ))}
        </div>
      )}
    </Container>
  );
};

export default OffersList;
