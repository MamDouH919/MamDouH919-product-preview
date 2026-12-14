"use client";

import { use, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Divider,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useAppDispatch } from "@/Store/store";
import { changeBreadCrumbActions, resetBreadCrumbActions } from "@/Store/slices/bread-crumb";
import { ORDERS_QUERY_KEY, useOrderByIdQuery } from "@/backend-api/orders/hooks";
import { updateOrderStatus } from "@/backend-api/orders/mutations";
import { NEXT_STATUSES, OrderStatus } from "@/backend-api/orders/types";
import { useCurrency } from "@/Hooks/useCurrency";
import OrderStatusChip from "@/features/Order/OrderStatusChip";
import OrderLines, { withBoxes } from "@/features/Order/OrderLines";
import ShippingAddressBlock from "@/features/Order/ShippingAddressBlock";
import StatusTimeline from "@/features/Order/StatusTimeline";
import { formatDateTime, formatMoney, localized } from "@/features/Order/format";
import PrintOutlined from "@mui/icons-material/PrintOutlined";
import LocalShippingOutlined from "@mui/icons-material/LocalShippingOutlined";
import CustomLink from "@/components/CustomLink";
import { RETURNS_QUERY_KEY, useOrderReturnsQuery } from "@/backend-api/returns/hooks";
import { createStoreReturn } from "@/backend-api/returns/mutations";
import ReturnStatusChip from "@/features/Return/ReturnStatusChip";
import ReturnRequestDialog from "@/features/Return/ReturnRequestDialog";
import { returnableLines } from "@/features/Return/returnableLines";
import OrderPaymentPanel from "@/features/Order/OrderPaymentPanel";
import RefundsCard from "@/features/Refund/RefundsCard";
import RefundRequestDialog from "@/features/Refund/RefundRequestDialog";
import { REFUNDS_QUERY_KEY } from "@/backend-api/refunds/hooks";
import { ORDER_FINANCE_QUERY_KEY } from "@/backend-api/finance/hooks";
import { useStoreModules } from "@/Hooks/useStoreModules";
import ExchangeDialog from "@/features/Order/ExchangeDialog";
import SwapHoriz from "@mui/icons-material/SwapHoriz";

const AdminOrderPage = ({ params }: { params: Promise<{ id: string }> }) => {
  const { id } = use(params);
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const dispatch = useAppDispatch();
  const queryClient = useQueryClient();
  const fallbackCurrency = useCurrency();
  // Payments and refunds live in the books; cancelling restocks only where stock is kept.
  const { has } = useStoreModules();
  const keepsBooks = has("finance");

  const [target, setTarget] = useState<OrderStatus | null>(null);
  const [exchanging, setExchanging] = useState(false);
  const [note, setNote] = useState("");

  const { data: order, isLoading } = useOrderByIdQuery(id);
  const { data: returns } = useOrderReturnsQuery(id);
  const openReturn = (returns ?? []).find((r) => r.status === "requested" || r.status === "approved" || r.status === "received");
  const [returnDialog, setReturnDialog] = useState(0);
  const [refundDialog, setRefundDialog] = useState(0);

  useEffect(() => {
    dispatch(
      changeBreadCrumbActions({
        breadCrumb: [
          { title: t("orders"), link: `/admin/orders` },
          { title: order ? `#${order.orderNumber}` : t("order") },
        ],
        breadCrumbBtns: [],
      })
    );
    return () => {
      dispatch(resetBreadCrumbActions());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.orderNumber]);

  const statusMutation = useMutation({
    mutationFn: updateOrderStatus,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [ORDERS_QUERY_KEY] });
      // Cancelling returns stock, so the inventory screens are stale too.
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      // Delivering books the sale, which opens the payment panel.
      queryClient.invalidateQueries({ queryKey: [ORDER_FINANCE_QUERY_KEY, id] });
      setTarget(null);
      setNote("");
      toast.success(t("saveSuccessfully"));
    },
    onError: (error: any) => {
      queryClient.invalidateQueries({ queryKey: [ORDERS_QUERY_KEY] });
      setTarget(null);
      toast.error(error?.response?.data?.message ?? t("somethingWentWrong"));
    },
  });

  const returnMutation = useMutation({
    mutationFn: createStoreReturn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [RETURNS_QUERY_KEY] });
      setReturnDialog(0);
      toast.success(t("returnCreated"));
    },
    onError: (error: any) => toast.error(error?.response?.data?.message ?? t("somethingWentWrong")),
  });

  if (isLoading) {
    return (
      <Stack alignItems="center" justifyContent="center" height="60vh">
        <CircularProgress />
      </Stack>
    );
  }

  if (!order) {
    return <Typography color="text.secondary">{t("orderNotFound")}</Typography>;
  }

  const currency = localized(order.currency, lang) || fallbackCurrency;
  const customer = typeof order.customer === "object" ? order.customer : undefined;
  const next = NEXT_STATUSES[order.status];
  const lines = returnableLines(order, returns ?? []);
  const canReturn = order.status === "delivered" && lines.some((l) => l.returnable > 0);
  // Before it ships, or once it's delivered — never while it's with the courier.
  const canExchange = ["pending", "confirmed", "delivered"].includes(order.status);
  // Opened in a new tab: the print page has no dashboard chrome, so only the document prints.
  const printLink = (doc: string) => `/${lang}/admin-print/orders/${order._id}?doc=${doc}`;

  return (
    <Box py={3}>
      <Stack direction={{ xs: "column", md: "row" }} spacing={3} alignItems="flex-start">
        <Stack spacing={3} flex={1} width="100%">
          <Paper variant="outlined" sx={{ p: 3, borderRadius: 2 }}>
            <Stack direction="row" justifyContent="space-between" alignItems="flex-start" mb={3}>
              <Stack>
                <Typography variant="h6" fontWeight={700}>
                  #{order.orderNumber}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {formatDateTime(order.createdAt, lang)}
                </Typography>
              </Stack>
              <Stack direction="row" spacing={1} alignItems="center">
                <Button size="small" startIcon={<PrintOutlined />} href={printLink("invoice")} target="_blank">
                  {t("invoice")}
                </Button>
                <Button size="small" startIcon={<LocalShippingOutlined />} href={printLink("packing-slip")} target="_blank">
                  {t("packingSlip")}
                </Button>
                {order.preorder && <Chip color="warning" variant="outlined" label={t("preorder")} />}
                <OrderStatusChip status={order.status} size="medium" />
              </Stack>
            </Stack>

            <OrderLines
              lines={order.items.map((item, i) => ({ key: String(i), ...item, box: withBoxes(item) }))}
              subtotal={order.subtotal}
              discount={order.discount}
              offerDiscount={order.offerDiscount}
              couponCode={order.coupon?.code}
              shippingFee={order.shippingFee}
              total={order.total}
              currency={currency}
            />
            {!!order.refundedTotal && (
              <Stack direction="row" justifyContent="space-between" mt={1}>
                <Typography variant="body2" color="error.main">
                  {t("refunded")}
                </Typography>
                <Typography variant="body2" color="error.main" fontWeight={600}>
                  − {formatMoney(order.refundedTotal, currency)}
                </Typography>
              </Stack>
            )}
          </Paper>

          {(canExchange || !!order.exchanges?.length) && (
            <Paper variant="outlined" sx={{ p: 3, borderRadius: 2 }}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" mb={order.exchanges?.length ? 2 : 0}>
                <Typography variant="subtitle1" fontWeight={700}>
                  {t("exchange.history")}
                </Typography>
                {canExchange && (
                  <Button size="small" variant="outlined" startIcon={<SwapHoriz />} onClick={() => setExchanging(true)}>
                    {t("exchange.title")}
                  </Button>
                )}
              </Stack>
              <Stack spacing={1.5} divider={<Divider flexItem />}>
                {(order.exchanges ?? []).map((x) => (
                  <Stack key={x._id} spacing={0.25}>
                    <Typography variant="body2">
                      {x.quantity}× {localized(x.from.name, lang)}
                      {x.from.variantLabel ? ` · ${x.from.variantLabel}` : ""} ← {localized(x.to.name, lang)}
                      {x.to.variantLabel ? ` · ${x.to.variantLabel}` : ""}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {formatDateTime(x.at, lang)} · {x.restocked ? t("exchange.restocked") : t("exchange.writtenOff")}
                      {x.note ? ` · ${x.note}` : ""}
                    </Typography>
                  </Stack>
                ))}
              </Stack>
            </Paper>
          )}
          {exchanging && <ExchangeDialog order={order} onClose={() => setExchanging(false)} />}

          {next.length > 0 && (
            <Paper variant="outlined" sx={{ p: 3, borderRadius: 2 }}>
              <Typography variant="subtitle1" fontWeight={700} mb={2}>
                {t("updateStatus")}
              </Typography>
              <Stack direction="row" spacing={1.5} flexWrap="wrap" useFlexGap>
                {next.map((status) => (
                  <Button
                    key={status}
                    variant={status === "cancelled" ? "outlined" : "contained"}
                    color={status === "cancelled" ? "error" : "primary"}
                    onClick={() => setTarget(status)}
                  >
                    {t(`orderAction.${status}`)}
                  </Button>
                ))}
              </Stack>
            </Paper>
          )}
        </Stack>

        <Stack spacing={3} width={{ xs: "100%", md: 360 }} flexShrink={0}>
          <Paper variant="outlined" sx={{ p: 3, borderRadius: 2 }}>
            <Typography variant="subtitle2" fontWeight={700} mb={1.5}>
              {t("customer")}
            </Typography>
            {customer ? (
              <Stack spacing={0.25}>
                <Typography variant="body2" fontWeight={600}>
                  {customer.name}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {customer.email}
                </Typography>
              </Stack>
            ) : (
              <Typography variant="body2" color="text.secondary">—</Typography>
            )}

            <Divider sx={{ my: 2 }} />
            <Typography variant="subtitle2" fontWeight={700} mb={1.5}>
              {t("deliveryAddress")}
            </Typography>
            <ShippingAddressBlock address={order.shippingAddress} />

            <Divider sx={{ my: 2 }} />
            <Typography variant="subtitle2" fontWeight={700} mb={0.5}>
              {t("paymentMethod")}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {t(`paymentMethods.${order.paymentMethod}`)}
            </Typography>

            {order.notes && (
              <>
                <Divider sx={{ my: 2 }} />
                <Typography variant="subtitle2" fontWeight={700} mb={0.5}>
                  {t("orderNotes")}
                </Typography>
                <Typography variant="body2" color="text.secondary" whiteSpace="pre-line">
                  {order.notes}
                </Typography>
              </>
            )}
          </Paper>

          {keepsBooks && <OrderPaymentPanel orderId={order._id} currency={currency} online={order.paymentMethod === "online"} />}

          {(order.status === "delivered" || !!returns?.length) && (
            <Paper variant="outlined" sx={{ p: 3, borderRadius: 2 }}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" mb={returns?.length ? 1.5 : 0}>
                <Typography variant="subtitle2" fontWeight={700}>
                  {t("returns")}
                </Typography>
                {canReturn && (
                  <Button size="small" onClick={() => setReturnDialog((n) => n + 1)}>
                    {t("createReturn")}
                  </Button>
                )}
              </Stack>
              <Stack spacing={1.25}>
                {(returns ?? []).map((r) => (
                  <CustomLink key={r._id} href={`/admin/returns/${r._id}`}>
                    <Stack direction="row" justifyContent="space-between" alignItems="center">
                      <Box>
                        <Typography variant="body2" fontWeight={600}>
                          {t("returnNumber", { number: r.returnNumber })}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {formatDateTime(r.createdAt, lang)}
                          {r.refundAmount != null ? ` · ${formatMoney(r.refundAmount, currency)}` : ""}
                        </Typography>
                      </Box>
                      <ReturnStatusChip status={r.status} />
                    </Stack>
                  </CustomLink>
                ))}
              </Stack>
            </Paper>
          )}

          {keepsBooks && order.bookedAt && (
            <RefundsCard
              orderId={order._id}
              currency={currency}
              action={
                openReturn ? (
                  // Goods are on their way back: the refund belongs to that return, not to a separate one.
                  <CustomLink href={`/admin/returns/${openReturn._id}`}>
                    <Button size="small">{t("refundFromReturn", { number: openReturn.returnNumber })}</Button>
                  </CustomLink>
                ) : (
                  <Button size="small" onClick={() => setRefundDialog((n) => n + 1)}>
                    {t("refundWithoutReturn")}
                  </Button>
                )
              }
            />
          )}

          <Paper variant="outlined" sx={{ p: 3, borderRadius: 2 }}>
            <Typography variant="subtitle2" fontWeight={700} mb={2}>
              {t("history")}
            </Typography>
            <StatusTimeline history={order.statusHistory ?? []} />
          </Paper>
        </Stack>
      </Stack>

      {/* A refund without goods coming back (goodwill, a late delivery): an amount on the lines, nothing restocked. */}
      <RefundRequestDialog
        key={`refund-${refundDialog}`}
        open={refundDialog > 0}
        onClose={() => setRefundDialog(0)}
        onDone={() => {
          setRefundDialog(0);
          queryClient.invalidateQueries({ queryKey: [REFUNDS_QUERY_KEY] });
        }}
        orderId={order._id}
        lines={order.items.map((item, i) => ({ lineIndex: i, quantity: 0, label: localized(item.name, lang) }))}
        defaultReason="goodwill"
        currency={currency}
      />

      <ReturnRequestDialog
        key={returnDialog}
        open={returnDialog > 0}
        orderId={order._id}
        lines={lines}
        pending={returnMutation.isPending}
        title={t("createReturn")}
        hint={t("storeReturnHint")}
        onClose={() => setReturnDialog(0)}
        onSubmit={(payload) => returnMutation.mutate(payload)}
      />

      <Dialog open={!!target} onClose={() => setTarget(null)} fullWidth maxWidth="xs">
        <DialogTitle>{target && t(`orderAction.${target}`)}</DialogTitle>
        <DialogContent>
          {target === "cancelled" && has("inventory") && (
            <DialogContentText mb={2}>{t("cancelOrderRestockHint")}</DialogContentText>
          )}
          <TextField
            fullWidth
            multiline
            minRows={2}
            sx={{ mt: 1 }}
            label={t("noteOptional")}
            placeholder={target === "shipped" ? t("shippedNotePlaceholder") : undefined}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            slotProps={{ htmlInput: { maxLength: 500 } }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setTarget(null)}>{t("back")}</Button>
          <Button
            variant="contained"
            color={target === "cancelled" ? "error" : "primary"}
            disabled={statusMutation.isPending}
            onClick={() =>
              target && statusMutation.mutate({ id: order._id, status: target, note: note.trim() || undefined })
            }
          >
            {t("confirm")}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default AdminOrderPage;
