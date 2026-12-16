import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ErpButton } from '@/components/ErpButton';
import { ErpInput } from '@/components/ErpInput';
import { SegmentedBar, formatCurrency } from '@/components/SegmentedBar';
import { StatusPill } from '@/components/StatusPill';
import { apiRequest } from '@/services/api';
import { ErpColors } from '@/theme/colors';

export interface DealerOrderProduct {
  id: string;
  name: string;
  sku: string;
  capacityAh?: number;
  warrantyMonths: number;
  wholesalePrice: string | number;
  shopStockQty: number;
  company?: { name: string };
}

type PaymentMethodOption = 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER' | 'CREDIT';
const PAYMENT_METHOD_OPTIONS: Array<{ value: PaymentMethodOption; label: string }> = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'CARD', label: 'Card' },
  { value: 'CREDIT', label: 'Credit' },
];

interface DealerStockOrderFormProps {
  token: string | null;
  products: DealerOrderProduct[];
  onSuccess: (message: string) => void | Promise<void>;
  onError: (message: string) => void;
}

export function DealerStockOrderForm({
  token,
  products,
  onSuccess,
  onError,
}: DealerStockOrderFormProps) {
  const [search, setSearch] = useState('');
  const [qtys, setQtys] = useState<Record<string, string>>({});
  const [method, setMethod] = useState<PaymentMethodOption>('CASH');
  const [paidNowInput, setPaidNowInput] = useState('');
  const [paidEdited, setPaidEdited] = useState(false);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [dealerBalance, setDealerBalance] = useState<{
    availableBalance: number;
    outstandingPayable: number;
    creditLimit?: number;
  } | null>(null);

  useEffect(() => {
    if (!token) return;
    apiRequest<{ availableBalance: number; outstandingPayable: number; creditLimit?: number }>(
      '/api/shop-balance',
      { token },
    )
      .then((res) => setDealerBalance(res))
      .catch(() => {});
  }, [token]);

  const selectedIds = useMemo(() => Object.keys(qtys), [qtys]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => {
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          Boolean(p.company?.name.toLowerCase().includes(q))
        );
      })
      .slice(0, 14);
  }, [products, search]);

  const orderLines = useMemo(() => {
    return selectedIds
      .map((productId) => {
        const product = products.find((p) => p.id === productId);
        if (!product) return null;
        const qty = Math.max(0, Number.parseInt(qtys[productId] || '0', 10) || 0);
        const unitPrice = Number(product.wholesalePrice) || 0;
        return {
          product,
          qty,
          unitPrice,
          lineTotal: qty * unitPrice,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [selectedIds, products, qtys]);

  const totalUnits = useMemo(() => orderLines.reduce((sum, l) => sum + l.qty, 0), [orderLines]);
  const estimatedTotal = useMemo(
    () => Number(orderLines.reduce((sum, l) => sum + l.lineTotal, 0).toFixed(2)),
    [orderLines],
  );

  useEffect(() => {
    if (!paidEdited && dealerBalance) {
      if (method === 'CREDIT') {
        setPaidNowInput('0');
      } else {
        const autoPay = Math.max(0, Math.min(dealerBalance.availableBalance, estimatedTotal));
        setPaidNowInput(estimatedTotal > 0 ? String(autoPay) : '0');
      }
    }
  }, [estimatedTotal, method, paidEdited, dealerBalance]);

  const effectivePaid = Math.min(
    estimatedTotal,
    Math.max(0, Number(paidNowInput || 0) || 0),
  );
  const creditDue = Math.max(0, Number((estimatedTotal - effectivePaid).toFixed(2)));

  function toggleProduct(product: DealerOrderProduct) {
    setQtys((prev) => {
      if (prev[product.id] !== undefined) {
        const next = { ...prev };
        delete next[product.id];
        return next;
      }
      return { ...prev, [product.id]: '2' };
    });
  }

  function stepQty(productId: string, delta: number) {
    setQtys((prev) => {
      const current = Math.max(1, Number.parseInt(prev[productId] || '1', 10) || 1);
      return { ...prev, [productId]: String(Math.max(1, current + delta)) };
    });
  }

  async function handleSubmit() {
    if (!token) return;
    if (orderLines.length === 0) {
      onError('Select at least one battery model to request from Owner.');
      return;
    }
    for (const line of orderLines) {
      if (line.qty <= 0) {
        onError(`Enter a valid quantity for ${line.product.name}.`);
        return;
      }
    }

    setSubmitting(true);
    try {
      const created = await apiRequest<{ requestNumber: string }>('/api/dealer-stock-requests', {
        method: 'POST',
        token,
        body: {
          items: orderLines.map((l) => ({ productId: l.product.id, quantity: l.qty })),
          paymentMethod: effectivePaid === 0 ? 'CREDIT' : method,
          proposedPaidAmount: effectivePaid,
          notes: notes.trim() || undefined,
        },
      });
      setQtys({});
      setNotes('');
      setPaidEdited(false);
      setMethod('CASH');
      await onSuccess(
        `Stock order ${created.requestNumber} (${orderLines.length} models, ${totalUnits} batteries • Pay ${formatCurrency(effectivePaid)}, Credit ${formatCurrency(creditDue)}) sent to Owner!`,
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to submit stock order request');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <View style={styles.root}>
      <ErpInput
        label="Search Battery Model to Order"
        value={search}
        onChangeText={setSearch}
        placeholder="Search Exide, Amaron, Luminous, SKU..."
      />

      <View style={styles.chipGrid}>
        {filteredProducts.map((p) => {
          const active = qtys[p.id] !== undefined;
          return (
            <Pressable
              key={p.id}
              onPress={() => toggleProduct(p)}
              style={[styles.modelChip, active && styles.modelChipActive]}
            >
              <View style={styles.chipTopRow}>
                <Ionicons
                  name={active ? 'checkmark-circle' : 'add-circle-outline'}
                  size={16}
                  color={active ? '#FFFFFF' : ErpColors.primary}
                />
                <Text style={[styles.chipTitle, active && styles.textWhite]} numberOfLines={1}>
                  {p.name}
                </Text>
              </View>
              <Text style={[styles.chipSub, active && styles.textIce]} numberOfLines={1}>
                Wholesale {formatCurrency(p.wholesalePrice)} • Owner Stock: {p.shopStockQty}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {orderLines.length > 0 ? (
        <View style={styles.cartSection}>
          <Text style={styles.sectionLbl}>
            Selected Batteries to Request ({orderLines.length})
          </Text>
          {orderLines.map(({ product, qty, unitPrice, lineTotal }) => {
            const exceedsShop = qty > product.shopStockQty;
            return (
              <View key={product.id} style={styles.lineCard}>
                <View style={styles.lineHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.lineTitle}>{product.name}</Text>
                    <Text style={styles.lineSub}>
                      {product.sku} • Wholesale {formatCurrency(unitPrice)} • Owner has{' '}
                      {product.shopStockQty}
                    </Text>
                  </View>
                  <StatusPill
                    label={formatCurrency(lineTotal)}
                    tone={exceedsShop ? 'warning' : 'info'}
                  />
                  <Pressable onPress={() => toggleProduct(product)} hitSlop={8}>
                    <Ionicons name="trash-outline" size={18} color={ErpColors.dangerText} />
                  </Pressable>
                </View>

                <View style={styles.qtyRow}>
                  <Text style={styles.miniLbl}>Order Quantity</Text>
                  <View style={styles.stepper}>
                    <Pressable style={styles.stepBtn} onPress={() => stepQty(product.id, -1)}>
                      <Ionicons name="remove" size={16} color={ErpColors.primaryDark} />
                    </Pressable>
                    <TextInput
                      value={qtys[product.id] ?? '1'}
                      onChangeText={(val) =>
                        setQtys((prev) => ({
                          ...prev,
                          [product.id]: val.replace(/[^0-9]/g, ''),
                        }))
                      }
                      keyboardType="numeric"
                      style={styles.qtyInput}
                    />
                    <Pressable style={styles.stepBtn} onPress={() => stepQty(product.id, 1)}>
                      <Ionicons name="add" size={16} color={ErpColors.primaryDark} />
                    </Pressable>
                  </View>
                </View>

                {exceedsShop ? (
                  <Text style={styles.warnText}>
                    Note: Requested qty ({qty}) is higher than Owner&apos;s current shop stock ({product.shopStockQty}). Owner may purchase stock or adjust qty on approval.
                  </Text>
                ) : null}
              </View>
            );
          })}

          <View style={styles.summaryStrip}>
            <Text style={styles.summaryTitle}>
              Order Summary: {orderLines.length} {orderLines.length === 1 ? 'Model' : 'Models'} •{' '}
              {totalUnits} Batteries
            </Text>
            <Text style={styles.summaryAmount}>{formatCurrency(estimatedTotal)}</Text>
          </View>
        </View>
      ) : (
        <View style={styles.emptyBox}>
          <Ionicons name="cube-outline" size={18} color={ErpColors.primary} />
          <Text style={styles.emptyText}>
            Tap one or more battery models above to add them with your required quantities.
          </Text>
        </View>
      )}

      {dealerBalance ? (
        <View style={styles.cashBox}>
          <View style={styles.summaryRow}>
            <Text style={styles.sectionLbl}>My Shop Available Balance (Cash / Collected)</Text>
            <StatusPill
              label={formatCurrency(dealerBalance.availableBalance)}
              tone={dealerBalance.availableBalance > 0 ? 'success' : 'warning'}
            />
          </View>
          <Text style={styles.lineSub}>
            Current Payable Due to Owner: {formatCurrency(dealerBalance.outstandingPayable)}
            {dealerBalance.creditLimit ? ` • Credit Limit: ${formatCurrency(dealerBalance.creditLimit)}` : ''}
          </Text>
          {estimatedTotal > 0 ? (
            <View style={styles.quickRow}>
              {dealerBalance.availableBalance > 0 ? (
                <ErpButton
                  title={`Pay Shop Balance (${formatCurrency(Math.min(dealerBalance.availableBalance, estimatedTotal))})`}
                  variant="secondary"
                  style={styles.smallBtn}
                  onPress={() => {
                    const maxPay = Math.max(0, Math.min(dealerBalance.availableBalance, estimatedTotal));
                    setMethod(maxPay > 0 ? 'CASH' : 'CREDIT');
                    setPaidEdited(true);
                    setPaidNowInput(String(maxPay));
                  }}
                />
              ) : null}
              <ErpButton
                title="Take Full on Credit"
                variant="outline"
                style={styles.smallBtn}
                onPress={() => {
                  setMethod('CREDIT');
                  setPaidEdited(true);
                  setPaidNowInput('0');
                }}
              />
            </View>
          ) : null}
        </View>
      ) : null}

      <Text style={styles.sectionLbl}>Payment Method &amp; Credit Split</Text>
      <SegmentedBar
        value={method}
        onChange={(nextMethod) => {
          setMethod(nextMethod);
          if (nextMethod === 'CREDIT') {
            setPaidEdited(true);
            setPaidNowInput('0');
          } else {
            setPaidEdited(false);
          }
        }}
        options={PAYMENT_METHOD_OPTIONS}
      />

      <ErpInput
        label={method === 'CREDIT' ? 'Pay Now ₹ (0 = Full Credit)' : 'Pay Now from Shop Cash ₹'}
        value={paidNowInput}
        onChangeText={(val) => {
          setPaidEdited(true);
          setPaidNowInput(val.replace(/[^0-9.]/g, ''));
        }}
        keyboardType="numeric"
        placeholder="0"
      />

      {estimatedTotal > 0 ? (
        <StatusPill
          label={
            creditDue > 0
              ? `Pay Now: ${formatCurrency(effectivePaid)} • Remaining on Credit: ${formatCurrency(creditDue)}`
              : `Full Pay: ${formatCurrency(effectivePaid)}`
          }
          tone={creditDue > 0 ? 'warning' : 'success'}
        />
      ) : null}

      <ErpInput
        label="Order Note to Owner (optional)"
        value={notes}
        onChangeText={setNotes}
        placeholder="Urgent stock needed for weekend retail orders"
      />

      <ErpButton
        title={
          orderLines.length > 0
            ? `Send Stock Order Request (${totalUnits} units • ${formatCurrency(estimatedTotal)})`
            : 'Send Stock Order Request to Owner'
        }
        icon="paper-plane-outline"
        loading={submitting}
        disabled={orderLines.length === 0 || totalUnits <= 0}
        onPress={() => void handleSubmit()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 12 },
  chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  modelChip: {
    flexGrow: 1,
    minWidth: 165,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: ErpColors.surfaceMuted,
    borderWidth: 1,
    borderColor: ErpColors.border,
    gap: 3,
  },
  modelChipActive: {
    backgroundColor: ErpColors.primary,
    borderColor: ErpColors.primaryDark,
  },
  chipTopRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  chipTitle: { fontSize: 13, fontWeight: '700', color: ErpColors.textPrimary, flex: 1 },
  chipSub: { fontSize: 11, color: ErpColors.textSecondary },
  textWhite: { color: '#FFFFFF' },
  textIce: { color: '#DBEAFE' },
  cartSection: { gap: 10 },
  sectionLbl: { fontSize: 12, fontWeight: '800', color: ErpColors.primaryDark },
  lineCard: {
    backgroundColor: '#F8FAFF',
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  lineHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  lineTitle: { fontSize: 14, fontWeight: '800', color: ErpColors.textPrimary },
  lineSub: { fontSize: 11, color: ErpColors.textSecondary },
  qtyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  miniLbl: { fontSize: 12, fontWeight: '700', color: ErpColors.textSecondary },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepBtn: {
    width: 34,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyInput: {
    width: 56,
    height: 36,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: ErpColors.border,
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 0,
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '800',
    color: ErpColors.textPrimary,
    textAlign: 'center',
    textAlignVertical: 'center',
    includeFontPadding: false,
  },
  warnText: { fontSize: 11, color: ErpColors.warningText, fontWeight: '600' },
  summaryStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    backgroundColor: ErpColors.primarySoft,
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  summaryTitle: { flex: 1, minWidth: 150, fontSize: 13, fontWeight: '800', color: ErpColors.primaryDark },
  summaryAmount: { fontSize: 16, fontWeight: '900', color: ErpColors.primary },
  cashBox: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  smallBtn: { paddingVertical: 6, paddingHorizontal: 10 },
  emptyBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: ErpColors.surfaceMuted,
    borderWidth: 1,
    borderColor: ErpColors.border,
    borderRadius: 12,
    padding: 12,
  },
  emptyText: { flex: 1, fontSize: 12, color: ErpColors.textSecondary },
});
