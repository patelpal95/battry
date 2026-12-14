import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import type { DealerBillDetail } from '@/components/DealerBillModal';
import { ErpButton } from '@/components/ErpButton';
import { formatCurrency, formatDate } from '@/components/SegmentedBar';
import { StatusPill } from '@/components/StatusPill';
import { ErpColors } from '@/theme/colors';

export interface ApprovedStockRequestItemInput {
  itemId: string;
  productId: string;
  quantity: number;
}

export interface DealerStockRequestRow {
  id: string;
  requestNumber: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  notes?: string | null;
  reviewNotes?: string | null;
  requestedAt: string;
  reviewedAt?: string | null;
  dealer: { id: string; name: string; code: string; phone: string };
  requestedBy?: { id: string; fullName: string } | null;
  reviewedBy?: { id: string; fullName: string } | null;
  items: Array<{
    id: string;
    requestedQuantity?: number | null;
    quantity: number;
    unitPrice: string | number;
    lineTotal: string | number;
    product: {
      id: string;
      name: string;
      sku: string;
      shopStockQty: number;
      company?: { name: string };
    };
  }>;
  transfer?: DealerBillDetail | null;
}

export function DealerStockRequestList({
  requests,
  canApprove,
  actionRequestId,
  onApprove,
  onReject,
  onOpenBill,
  emptyMessage = 'No dealer stock requests yet.',
}: {
  requests: DealerStockRequestRow[];
  canApprove: boolean;
  actionRequestId?: string | null;
  onApprove?: (req: DealerStockRequestRow, items: ApprovedStockRequestItemInput[]) => void;
  onReject?: (req: DealerStockRequestRow) => void;
  onOpenBill?: (bill: DealerBillDetail) => void;
  emptyMessage?: string;
}) {
  const [adjustedByReq, setAdjustedByReq] = useState<Record<string, Record<string, string>>>({});

  useEffect(() => {
    setAdjustedByReq((prev) => {
      const next = { ...prev };
      for (const req of requests) {
        if (req.status !== 'PENDING') continue;
        if (!next[req.id]) {
          const initial: Record<string, string> = {};
          for (const it of req.items) {
            const defaultQty = Math.min(it.quantity, Math.max(0, it.product.shopStockQty));
            initial[it.id] = String(defaultQty);
          }
          next[req.id] = initial;
        }
      }
      return next;
    });
  }, [requests]);

  function getApprovedQty(reqId: string, itemId: string, fallback: number): number {
    const raw = adjustedByReq[reqId]?.[itemId];
    if (raw === undefined) return fallback;
    const parsed = Number.parseInt(raw, 10);
    return Number.isNaN(parsed) ? 0 : Math.max(0, parsed);
  }

  function setItemQty(reqId: string, itemId: string, nextVal: number, maxAllowed: number) {
    const clamped = Math.max(0, Math.min(maxAllowed, nextVal));
    setAdjustedByReq((prev) => ({
      ...prev,
      [reqId]: {
        ...(prev[reqId] ?? {}),
        [itemId]: String(clamped),
      },
    }));
  }

  if (requests.length === 0) {
    return <Text style={styles.sub}>{emptyMessage}</Text>;
  }

  return (
    <View style={styles.list}>
      {requests.map((req) => {
        const isPendingEditable = canApprove && req.status === 'PENDING';
        const totalQty = req.items.reduce(
          (sum, it) =>
            sum +
            (isPendingEditable
              ? getApprovedQty(req.id, it.id, Math.min(it.quantity, Math.max(0, it.product.shopStockQty)))
              : it.quantity),
          0,
        );
        const totalEst = req.items.reduce((sum, it) => {
          if (!isPendingEditable) return sum + Number(it.lineTotal);
          const q = getApprovedQty(
            req.id,
            it.id,
            Math.min(it.quantity, Math.max(0, it.product.shopStockQty)),
          );
          return sum + q * Number(it.unitPrice);
        }, 0);
        const exceedsShop =
          isPendingEditable &&
          req.items.some((it) => {
            const q = getApprovedQty(
              req.id,
              it.id,
              Math.min(it.quantity, Math.max(0, it.product.shopStockQty)),
            );
            return q > it.product.shopStockQty;
          });

        return (
          <View key={req.id} style={styles.card}>
            <View style={styles.topRow}>
              <View style={{ flex: 1, gap: 2 }}>
                <View style={styles.titleRow}>
                  <Text style={styles.title}>{req.requestNumber}</Text>
                  <StatusPill
                    label={req.status}
                    tone={
                      req.status === 'APPROVED'
                        ? 'success'
                        : req.status === 'REJECTED'
                          ? 'danger'
                          : 'warning'
                    }
                  />
                </View>
                <Text style={styles.sub}>
                  {req.dealer.name} ({req.dealer.code}) • {formatDate(req.requestedAt)} •{' '}
                  {totalQty} {isPendingEditable ? 'to approve' : 'batteries'}
                </Text>
              </View>
              <Text style={styles.amount}>{formatCurrency(totalEst)}</Text>
            </View>

            <View style={styles.itemsBox}>
              {req.items.map((it) => {
                const defaultQty = Math.min(it.quantity, Math.max(0, it.product.shopStockQty));
                const approvedQty = isPendingEditable
                  ? getApprovedQty(req.id, it.id, defaultQty)
                  : it.quantity;
                const reqOrig = it.requestedQuantity ?? it.quantity;
                const overStock = isPendingEditable && approvedQty > it.product.shopStockQty;
                const lineAmt = isPendingEditable
                  ? approvedQty * Number(it.unitPrice)
                  : Number(it.lineTotal);

                return (
                  <View key={it.id} style={styles.itemRowWrap}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text
                        style={[styles.itemLine, overStock && { color: ErpColors.dangerText }]}
                      >
                        • {it.product.name} — {approvedQty} × {formatCurrency(it.unitPrice)} ={' '}
                        {formatCurrency(lineAmt)}
                      </Text>
                      <Text style={styles.sub}>
                        Dealer asked: {reqOrig}
                        {isPendingEditable
                          ? ` • Your Shop Stock: ${it.product.shopStockQty}`
                          : reqOrig !== it.quantity
                            ? ` • Approved: ${it.quantity}`
                            : ''}
                      </Text>
                    </View>

                    {isPendingEditable ? (
                      <View style={styles.stepper}>
                        <Pressable
                          style={styles.stepBtn}
                          onPress={() =>
                            setItemQty(req.id, it.id, approvedQty - 1, Math.max(0, it.product.shopStockQty))
                          }
                        >
                          <Ionicons name="remove" size={14} color={ErpColors.primaryDark} />
                        </Pressable>
                        <TextInput
                          value={adjustedByReq[req.id]?.[it.id] ?? String(defaultQty)}
                          onChangeText={(txt) => {
                            const clean = txt.replace(/[^0-9]/g, '');
                            setAdjustedByReq((prev) => ({
                              ...prev,
                              [req.id]: { ...(prev[req.id] ?? {}), [it.id]: clean },
                            }));
                          }}
                          keyboardType="numeric"
                          style={styles.qtyInput}
                        />
                        <Pressable
                          style={styles.stepBtn}
                          onPress={() =>
                            setItemQty(req.id, it.id, approvedQty + 1, Math.max(0, it.product.shopStockQty))
                          }
                        >
                          <Ionicons name="add" size={14} color={ErpColors.primaryDark} />
                        </Pressable>
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>

            {req.notes ? <Text style={styles.sub}>Dealer Note: {req.notes}</Text> : null}
            {req.reviewNotes ? <Text style={styles.sub}>Owner Note: {req.reviewNotes}</Text> : null}

            {exceedsShop ? (
              <Text style={styles.warnText}>
                Adjusted quantity exceeds your available Shop Stock — reduce quantity to available Shop Stock.
              </Text>
            ) : null}

            {isPendingEditable ? (
              <Text style={styles.previewText}>
                Final Bill on Approval: {totalQty} {totalQty === 1 ? 'Battery' : 'Batteries'} •{' '}
                {formatCurrency(totalEst)} (Shop -{totalQty}, Dealer +{totalQty})
              </Text>
            ) : null}

            <View style={styles.actions}>
              {isPendingEditable ? (
                <>
                  <ErpButton
                    title={`Approve & Generate Bill (${formatCurrency(totalEst)})`}
                    icon="checkmark-circle-outline"
                    style={styles.btn}
                    loading={actionRequestId === req.id}
                    disabled={exceedsShop || totalQty <= 0}
                    onPress={() => {
                      const itemsToApprove = req.items.map((it) => ({
                        itemId: it.id,
                        productId: it.product.id,
                        quantity: getApprovedQty(
                          req.id,
                          it.id,
                          Math.min(it.quantity, Math.max(0, it.product.shopStockQty)),
                        ),
                      }));
                      onApprove?.(req, itemsToApprove);
                    }}
                  />
                  <ErpButton
                    title="Reject"
                    icon="close-circle-outline"
                    variant="outline"
                    style={styles.btn}
                    disabled={actionRequestId === req.id}
                    onPress={() => onReject?.(req)}
                  />
                </>
              ) : null}

              {req.transfer && onOpenBill ? (
                <ErpButton
                  title={`View Bill (${req.transfer.transferNumber})`}
                  icon="document-text-outline"
                  variant="secondary"
                  style={styles.btn}
                  onPress={() => onOpenBill(req.transfer!)}
                />
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 10 },
  card: {
    borderTopWidth: 1,
    borderTopColor: ErpColors.border,
    paddingTop: 10,
    gap: 6,
  },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  title: { fontSize: 14, fontWeight: '800', color: ErpColors.textPrimary },
  sub: { fontSize: 12, color: ErpColors.textSecondary },
  amount: { fontSize: 15, fontWeight: '800', color: ErpColors.primaryDark },
  itemsBox: {
    backgroundColor: ErpColors.surfaceMuted,
    borderRadius: 10,
    padding: 8,
    gap: 8,
  },
  itemRowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  itemLine: { fontSize: 12, fontWeight: '700', color: ErpColors.textPrimary },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  stepBtn: {
    width: 30,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyInput: {
    width: 48,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: ErpColors.border,
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 4,
    fontSize: 13,
    fontWeight: '800',
    color: ErpColors.textPrimary,
    textAlign: 'center',
  },
  warnText: { fontSize: 11, fontWeight: '700', color: ErpColors.dangerText },
  previewText: { fontSize: 12, fontWeight: '700', color: ErpColors.primaryDark },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  btn: { paddingVertical: 8, paddingHorizontal: 12 },
});
