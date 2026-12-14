"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material";
import Add from "@mui/icons-material/Add";
import Delete from "@mui/icons-material/Delete";
import Edit from "@mui/icons-material/Edit";
import OpenInNew from "@mui/icons-material/OpenInNew";
import ViewCarouselOutlined from "@mui/icons-material/ViewCarouselOutlined";
import Inventory2Outlined from "@mui/icons-material/Inventory2Outlined";
import { useAppDispatch } from "@/Store/store";
import { changeBreadCrumbActions, resetBreadCrumbActions } from "@/Store/slices/bread-crumb";
import { OFFERS_QUERY_KEY, useOffersQuery } from "@/backend-api/offers/hooks";
import { deleteOffer } from "@/backend-api/offers/mutations";
import { Offer } from "@/backend-api/offers/types";
import { useCurrency } from "@/Hooks/useCurrency";
import PageActions, { PageActionButton } from "@/components/PageActions";
import SimpleTable from "@/components/Table/SimpleTable";
import OfferFormDialog from "@/features/Offer/OfferFormDialog";
import OfferBannerDialog from "@/features/Offer/OfferBannerDialog";
import { offerDeal } from "@/features/Offer/offerText";
import { localized } from "@/features/Order/format";
import { getBackendUri } from "@/utils/helperFunctions";

type OfferState = "active" | "scheduled" | "inactive" | "expired" | "used_up";

const offerState = (o: Offer): OfferState => {
  const now = Date.now();
  if (!o.isActive) return "inactive";
  if (o.expiresAt && new Date(o.expiresAt).getTime() < now) return "expired";
  if (o.usageLimit != null && o.usedCount >= o.usageLimit) return "used_up";
  if (o.startsAt && new Date(o.startsAt).getTime() > now) return "scheduled";
  return "active";
};

const STATE_COLOR = { active: "success", scheduled: "info", inactive: "default", expired: "default", used_up: "warning" } as const;

const OffersPage = () => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const dispatch = useAppDispatch();
  const queryClient = useQueryClient();
  const currency = useCurrency();
  const { data, isLoading } = useOffersQuery();
  const [editing, setEditing] = useState<Offer | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [deleting, setDeleting] = useState<Offer | null>(null);
  const [bannerFor, setBannerFor] = useState<Offer | null>(null);

  useEffect(() => {
    dispatch(changeBreadCrumbActions({ breadCrumb: [{ title: t("offers.title") }], breadCrumbBtns: [] }));
    return () => {
      dispatch(resetBreadCrumbActions());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const deleteMutation = useMutation({
    mutationFn: deleteOffer,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [OFFERS_QUERY_KEY] });
      setDeleting(null);
      toast.success(t("deletedSuccessfully"));
    },
    onError: (error: any) => toast.error(error?.response?.data?.message ?? t("somethingWentWrong")),
  });

  const columns = useMemo(() => {
    const date = (iso?: string | null) =>
      iso ? new Date(iso).toLocaleDateString(lang === "ar" ? "ar-EG" : lang === "es" ? "es-ES" : "en-GB") : "—";
    return [
      {
        id: "name",
        header: t("offers.name"),
        render: (row: Offer) => (
          <Stack direction="row" spacing={1.5} alignItems="center">
            <Box sx={{ position: "relative", width: 48, height: 36, borderRadius: 1, overflow: "hidden", bgcolor: "action.hover", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
              {row.image ? (
                <Image src={getBackendUri(row.image)} alt="" fill style={{ objectFit: "cover" }} unoptimized />
              ) : (
                <Inventory2Outlined fontSize="small" color="disabled" />
              )}
            </Box>
            <Typography variant="body2" fontWeight={700}>
              {localized(row.name, lang)}
            </Typography>
          </Stack>
        ),
      },
      {
        id: "deal",
        header: t("offers.pricing"),
        render: (row: Offer) =>
          offerDeal({ ...row, size: row.slots.reduce((s, slot) => s + slot.quantity, 0) }, t, currency),
      },
      {
        id: "validity",
        header: t("validity"),
        render: (row: Offer) => (row.startsAt || row.expiresAt ? `${date(row.startsAt)} → ${date(row.expiresAt)}` : t("noExpiry")),
      },
      {
        id: "sold",
        header: t("offers.sold"),
        render: (row: Offer) => `${row.usedCount} / ${row.usageLimit ?? "∞"}`,
      },
      {
        id: "status",
        header: t("status"),
        render: (row: Offer) => {
          const state = offerState(row);
          return (
            <Stack direction="row" spacing={0.5}>
              <Chip size="small" color={STATE_COLOR[state]} label={t(`couponState.${state}`)} />
              {row.showOnHome && (
                <Chip
                  size="small"
                  variant="outlined"
                  color={row.banner?.enabled ? "primary" : "default"}
                  label={row.banner?.enabled ? t("offers.home.bannerChip") : t("offers.home.cardChip")}
                />
              )}
            </Stack>
          );
        },
      },
      {
        id: "actions",
        header: "",
        render: (row: Offer) => (
          <Stack direction="row" spacing={0.5}>
            <Tooltip title={t("offers.view")}>
              <IconButton size="small" component="a" href={`/${lang}/offers/${row.slug}`} target="_blank" rel="noopener">
                <OpenInNew fontSize="small" />
              </IconButton>
            </Tooltip>
            <Tooltip title={t("edit")}>
              <IconButton
                size="small"
                onClick={() => {
                  setEditing(row);
                  setFormOpen(true);
                }}
              >
                <Edit fontSize="small" />
              </IconButton>
            </Tooltip>
            {/* The box's block on the home page: picture, title, description and a button. */}
            <Tooltip title={t("offers.makeBanner")}>
              <IconButton size="small" color={row.showOnHome && row.banner?.enabled ? "primary" : "default"} onClick={() => setBannerFor(row)}>
                <ViewCarouselOutlined fontSize="small" />
              </IconButton>
            </Tooltip>
            <Tooltip title={t("delete")}>
              <IconButton size="small" color="error" onClick={() => setDeleting(row)}>
                <Delete fontSize="small" />
              </IconButton>
            </Tooltip>
          </Stack>
        ),
      },
    ];
  }, [t, lang, currency]);

  return (
    <Stack spacing={2} height="100%">
      <PageActions>
        <PageActionButton
          variant="contained"
          color="primary"
          disableElevation
          startIcon={<Add />}
          onClick={() => {
            setEditing(null);
            setFormOpen(true);
          }}
          sx={{ borderColor: "transparent" }}
        >
          {t("offers.add")}
        </PageActionButton>
      </PageActions>

      <SimpleTable clientPagination columns={columns} data={data ?? []} height="100%" loading={isLoading} />

      {formOpen && <OfferFormDialog offer={editing} onClose={() => setFormOpen(false)} />}
      {bannerFor && <OfferBannerDialog offer={bannerFor} onClose={() => setBannerFor(null)} />}

      <Dialog open={!!deleting} onClose={() => setDeleting(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{t("offers.deleteConfirm", { name: localized(deleting?.name, lang) })}</DialogTitle>
        <DialogContent>
          <DialogContentText>{t("offers.deleteHint")}</DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleting(null)}>{t("cancel")}</Button>
          <Button color="error" variant="contained" disabled={deleteMutation.isPending} onClick={() => deleting && deleteMutation.mutate(deleting._id)}>
            {t("delete")}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
};

export default OffersPage;
