import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ErpButton } from '@/components/ErpButton';
import { ErpInput } from '@/components/ErpInput';
import { SegmentedBar, formatCurrency } from '@/components/SegmentedBar';
import { StatusPill } from '@/components/StatusPill';
import { apiRequest } from '@/services/api';
import { ErpColors } from '@/theme/colors';

export interface PurchaseOrderSupplier {
  id: string;
  name: string;
}

export interface PurchaseOrderProduct {
  id: string;
  name: string;
  sku: string;
  warrantyMonths: number;
  purchasePrice: string | number;
  shopStockQty: number;
}

interface PurchaseLineState {
  qty: string;
  unitCost: string;
  warrantyMonths: string;
  serials: string;
}

type PaymentMethodOption = 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER' | 'CREDIT';
const PAYMENT_METHOD_OPTIONS: Array<{ value: PaymentMethodOption; label: string }> = [
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CARD', label: 'Card' },
  { value: 'CREDIT', label: 'Credit' },
];

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

interface PurchaseOrderFormProps {
  token: string | null;
  suppliers: PurchaseOrderSupplier[];
  products: PurchaseOrderProduct[];
  preselectProductId?: string | null;
  onSuccess: (message: string) => void | Promise<void>;
  onError: (message: string) => void;
}

export function PurchaseOrderForm({
  token,
  suppliers,
  products,
  preselectProductId,
  onSuccess,
  onError,
}: PurchaseOrderFormProps) {
  const [supplierId, setSupplierId] = useState('');
  const [modelSearch, setModelSearch] = useState('');
  const [lines, setLines] = useState<Record<string, PurchaseLineState>>({});
  const [method, setMethod] = useState<PaymentMethodOption>('BANK_TRANSFER');
  const [paidAmount, setPaidAmount] = useState('');
  const [paidManuallyEdited, setPaidManuallyEdited] = useState(false);
  const [paymentRef, setPaymentRef] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(todayIsoDate);
  const [submitting, setSubmitting] = useState(false);
  const [shopBalance, setShopBalance] = useState<{
    availableBalance: number;
    outstandingPayable: number;
  } | null>(null);

  useEffect(() => {
    if (!token) return;
    apiRequest<{ availableBalance: number; outstandingPayable: number }>('/api/shop-balance', {
      token,
    })
      .then((res) => setShopBalance(res))
      .catch(() => {});
  }, [token]);

  useEffect(() => {
    if (!supplierId && suppliers.length > 0) {
      setSupplierId(suppliers[0].id);
    }
  }, [suppliers, supplierId]);

  useEffect(() => {
    if (!preselectProductId) return;
    const prod = products.find((p) => p.id === preselectProductId);
    if (!prod) return;
    setLines((prev) => {
      if (prev[prod.id]) return prev;
      return {
        ...prev,
        [prod.id]: {
          qty: '5',
          unitCost: String(prod.purchasePrice),
          warrantyMonths: String(prod.warrantyMonths),
          serials: '',
        },
      };
    });
  }, [preselectProductId, products]);

  const filteredProducts = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q),
    );
  }, [products, modelSearch]);

  const selectedItems = useMemo(() => {
    return Object.entries(lines)
      .map(([productId, line]) => {
        const product = products.find((p) => p.id === productId);
        if (!product) return null;
        const serialList = line.serials
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const qtyNum = serialList.length > 0 ? serialList.length : Math.max(0, Math.floor(Number(line.qty || 0)));
        const costNum = Math.max(0, Number(line.unitCost || 0));
        return {
          product,
          line,
          serialList,
          qtyNum,
          costNum,
          lineTotal: Number((qtyNum * costNum).toFixed(2)),
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  }, [lines, products]);

  const totalUnits = useMemo(
    () => selectedItems.reduce((sum, item) => sum + item.qtyNum, 0),
    [selectedItems],
  );
  const totalBill = useMemo(
    () => Number(selectedItems.reduce((sum, item) => sum + item.lineTotal, 0).toFixed(2)),
    [selectedItems],
  );

  useEffect(() => {
    if (!paidManuallyEdited) {
      if (method === 'CREDIT') {
        setPaidAmount('0');
      } else {
        setPaidAmount(totalBill > 0 ? String(totalBill) : '0');
      }
    }
  }, [totalBill, method, paidManuallyEdited]);

  const effectivePaid = Math.min(
    totalBill,
    Math.max(0, Number(paidAmount || (method === 'CREDIT' ? 0 : totalBill))),
  );
  const creditPayableDue = Math.max(0, Number((totalBill - effectivePaid).toFixed(2)));

  function toggleProductInOrder(product: PurchaseOrderProduct) {
    setLines((prev) => {
      if (prev[product.id]) {
        const next = { ...prev };
        delete next[product.id];
        return next;
      }
      return {
        ...prev,
        [product.id]: {
          qty: '5',
          unitCost: String(product.purchasePrice),
          warrantyMonths: String(product.warrantyMonths),
          serials: '',
        },
      };
    });
  }

  function updateLine(productId: string, patch: Partial<PurchaseLineState>) {
    setLines((prev) => {
      const current = prev[productId];
      if (!current) return prev;
      return {
        ...prev,
        [productId]: { ...current, ...patch },
      };
    });
  }

  function autoGenerateSerialsForLine(product: PurchaseOrderProduct, line: PurchaseLineState) {
    const count = Math.min(200, Math.max(1, Math.floor(Number(line.qty || 1))));
    const prefix = (product.sku || 'BPRO').replace(/[^A-Za-z0-9]/g, '').slice(0, 5).toUpperCase();
    const stamp = Math.floor(1000 + Math.random() * 8999);
    const list = Array.from({ length: count }, (_, idx) => `${prefix}-${stamp}-${idx + 1}`);
    updateLine(product.id, { serials: list.join(', ') });
  }

  async function handleSubmitOrder() {
    if (!token) return;
    if (!supplierId) {
      onError('Select a supplier before placing the purchase order.');
      return;
    }
    const validItems = selectedItems.filter((item) => item.qtyNum > 0);
    if (validItems.length === 0) {
      onError('Select at least one battery model and enter quantity (1 or more).');
      return;
    }

    setSubmitting(true);
    try {
      const payloadItems = validItems.map((item) => ({
        productId: item.product.id,
        quantity: item.qtyNum,
        unitCost: item.costNum,
        warrantyMonths: Math.max(1, Math.floor(Number(item.line.warrantyMonths || item.product.warrantyMonths))),
        ...(item.serialList.length > 0
          ? { serialNumbers: item.serialList, barcodes: item.serialList }
          : {}),
      }));

      const created = await apiRequest<{ purchaseNumber: string }>('/api/purchases', {
        method: 'POST',
        token,
        body: {
          supplierId,
          paidAmount: effectivePaid,
          paymentMethod: method,
          paymentReference: paymentRef.trim() || undefined,
          purchasedAt: purchaseDate.trim()
            ? new Date(`${purchaseDate.trim()}T12:00:00`).toISOString()
            : undefined,
          items: payloadItems,
        },
      });

      setLines({});
      setPaymentRef('');
      setPaidManuallyEdited(false);
      setMethod('BANK_TRANSFER');
      apiRequest<{ availableBalance: number; outstandingPayable: number }>('/api/shop-balance', {
        token,
      })
        .then((res) => setShopBalance(res))
        .catch(() => {});
      await onSuccess(
        `Purchase Bill ${created.purchaseNumber} saved (${validItems.length} models, +${totalUnits} batteries added to Live Stock)!`,
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to record purchase order');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <View style={styles.wrap}>
      <Text style={styles.fieldLbl}>1) Select Supplier</Text>
      <SegmentedBar
        value={supplierId}
        onChange={setSupplierId}
        options={suppliers.map((s) => ({ value: s.id, label: s.name }))}
      />

      <Text style={styles.fieldLbl}>
        2) Select Multiple Battery Models &amp; Set Each Quantity ({selectedItems.length} chosen)
      </Text>
      <ErpInput
        label="Search Battery Models"
        value={modelSearch}
        onChangeText={setModelSearch}
        placeholder="Search Exide, Amaron, Luminous..."
      />

      <View style={styles.modelList}>
        {filteredProducts.map((p) => {
          const line = lines[p.id];
          const isAdded = Boolean(line);
          return (
            <View key={p.id} style={[styles.modelCard, isAdded && styles.modelCardActive]}>
              <View style={styles.modelHead}>
                <Pressable style={{ flex: 1, gap: 2 }} onPress={() => toggleProductInOrder(p)}>
                  <Text style={styles.modelTitle}>{p.name}</Text>
                  <Text style={styles.modelSub}>
                    Buy {formatCurrency(p.purchasePrice)} • In Shop: {p.shopStockQty} •{' '}
                    {p.warrantyMonths}m
                  </Text>
                </Pressable>
                <ErpButton
                  title={isAdded ? 'Remove' : '+ Add Model'}
                  icon={isAdded ? 'close-outline' : 'add-circle-outline'}
                  variant={isAdded ? 'outline' : 'secondary'}
                  style={styles.smallBtn}
                  onPress={() => toggleProductInOrder(p)}
                />
              </View>

              {isAdded && line ? (
                <View style={styles.lineBody}>
                  <View style={styles.twoCol}>
                    <View style={{ flex: 1, minWidth: 110 }}>
                      <Text style={styles.miniLbl}>Quantity *</Text>
                      <View style={styles.qtyControl}>
                        <Pressable
                          onPress={() =>
                            updateLine(p.id, {
                              qty: String(Math.max(1, Math.floor(Number(line.qty || 1)) - 1)),
                            })
                          }
                          style={styles.qtyBtn}
                        >
                          <Ionicons name="remove" size={16} color={ErpColors.primaryDark} />
                        </Pressable>
                        <TextInput
                          style={styles.qtyInput}
                          keyboardType="numeric"
                          value={line.qty}
                          onChangeText={(v) => updateLine(p.id, { qty: v.replace(/[^0-9]/g, '') })}
                        />
                        <Pressable
                          onPress={() =>
                            updateLine(p.id, {
                              qty: String(Math.floor(Number(line.qty || 0)) + 1),
                            })
                          }
                          style={styles.qtyBtn}
                        >
                          <Ionicons name="add" size={16} color={ErpColors.primaryDark} />
                        </Pressable>
                      </View>
                    </View>

                    <View style={{ flex: 1, minWidth: 100 }}>
                      <ErpInput
                        label="Unit Cost ₹"
                        value={line.unitCost}
                        onChangeText={(v) => updateLine(p.id, { unitCost: v })}
                        keyboardType="numeric"
                      />
                    </View>

                    <View style={{ flex: 1, minWidth: 100 }}>
                      <ErpInput
                        label="Warranty (Mo)"
                        value={line.warrantyMonths}
                        onChangeText={(v) =>
                          updateLine(p.id, { warrantyMonths: v.replace(/[^0-9]/g, '') })
                        }
                        keyboardType="numeric"
                      />
                    </View>
                  </View>

                  <ErpInput
                    label="Serials / Barcodes (optional — blank = auto-generate)"
                    value={line.serials}
                    onChangeText={(v) => updateLine(p.id, { serials: v })}
                    autoCapitalize="characters"
                    placeholder="Comma-separated or leave blank..."
                  />

                  <View style={styles.lineFooter}>
                    <ErpButton
                      title="Auto-Generate Serials"
                      icon="sparkles-outline"
                      variant="outline"
                      style={styles.smallBtn}
                      onPress={() => autoGenerateSerialsForLine(p, line)}
                    />
                    <Text style={styles.lineTotal}>
                      Line Total:{' '}
                      {formatCurrency(
                        (line.serials
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean).length ||
                          Math.max(0, Math.floor(Number(line.qty || 0)))) *
                          Math.max(0, Number(line.unitCost || 0)),
                      )}
                    </Text>
                  </View>
                </View>
              ) : null}
            </View>
          );
        })}
      </View>

      {selectedItems.length > 0 ? (
        <View style={styles.summaryBox}>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLbl}>
              Order Summary: {selectedItems.length} Model(s) • {totalUnits} Batteries
            </Text>
            <Text style={styles.summaryVal}>{formatCurrency(totalBill)}</Text>
          </View>
          {selectedItems.map((it) => (
            <Text key={it.product.id} style={styles.modelSub}>
              • {it.product.name} × {it.qtyNum} = {formatCurrency(it.lineTotal)}
            </Text>
          ))}
        </View>
      ) : null}

      <Text style={styles.fieldLbl}>3) Payment Method &amp; Bill Details</Text>
      {shopBalance ? (
        <View style={styles.cashBox}>
          <View style={styles.summaryRow}>
            <Text style={styles.cashLbl}>Shop Available Balance (Cash / Funds)</Text>
            <StatusPill
              label={formatCurrency(shopBalance.availableBalance)}
              tone={shopBalance.availableBalance > 0 ? 'success' : 'warning'}
            />
          </View>
          <Text style={styles.modelSub}>
            Current Supplier Payable Due: {formatCurrency(shopBalance.outstandingPayable)}
          </Text>
          {totalBill > 0 ? (
            <View style={styles.twoCol}>
              {shopBalance.availableBalance > 0 ? (
                <ErpButton
                  title={`Pay Shop Balance (${formatCurrency(Math.min(shopBalance.availableBalance, totalBill))})`}
                  variant="secondary"
                  style={styles.smallBtn}
                  onPress={() => {
                    const maxPay = Math.max(0, Math.min(shopBalance.availableBalance, totalBill));
                    setMethod(maxPay > 0 ? 'CASH' : 'CREDIT');
                    setPaidManuallyEdited(true);
                    setPaidAmount(String(maxPay));
                  }}
                />
              ) : null}
              <ErpButton
                title="Take Full on Credit"
                variant="outline"
                style={styles.smallBtn}
                onPress={() => {
                  setMethod('CREDIT');
                  setPaidManuallyEdited(true);
                  setPaidAmount('0');
                }}
              />
            </View>
          ) : null}
        </View>
      ) : null}
      <SegmentedBar
        value={method}
        onChange={(nextMethod) => {
          setMethod(nextMethod);
          if (nextMethod === 'CREDIT') {
            setPaidManuallyEdited(true);
            setPaidAmount('0');
          } else {
            setPaidManuallyEdited(false);
            setPaidAmount(totalBill > 0 ? String(totalBill) : '0');
          }
        }}
        options={PAYMENT_METHOD_OPTIONS}
      />

      <View style={styles.twoCol}>
        <View style={{ flex: 1, minWidth: 140 }}>
          <ErpInput
            label={method === 'CREDIT' ? 'Paid Now ₹ (0 = Credit)' : 'Paid Amount ₹'}
            value={paidAmount}
            onChangeText={(val) => {
              setPaidManuallyEdited(true);
              setPaidAmount(val);
            }}
            keyboardType="numeric"
          />
        </View>
        <View style={{ flex: 1, minWidth: 140 }}>
          <ErpInput
            label="Purchase Date (YYYY-MM-DD)"
            value={purchaseDate}
            onChangeText={setPurchaseDate}
          />
        </View>
      </View>

      {shopBalance && effectivePaid > shopBalance.availableBalance ? (
        <Text style={styles.warnText}>
          Note: Paid amount ({formatCurrency(effectivePaid)}) is higher than current Shop Available Balance ({formatCurrency(shopBalance.availableBalance)}).
        </Text>
      ) : null}

      {creditPayableDue > 0 ? (
        <StatusPill
          label={`Paid Now: ${formatCurrency(effectivePaid)} • Credit Payable Due: ${formatCurrency(creditPayableDue)}`}
          tone="warning"
        />
      ) : totalBill > 0 ? (
        <StatusPill label={`Paid in Full: ${formatCurrency(effectivePaid)}`} tone="success" />
      ) : null}

      <ErpInput
        label="Payment Reference / Supplier Bill No. (optional)"
        value={paymentRef}
        onChangeText={setPaymentRef}
        placeholder="RTGS / UTR / Supplier Invoice Ref"
      />

      <ErpButton
        title={
          selectedItems.length > 0
            ? `Place Purchase Bill (${selectedItems.length} Models • +${totalUnits} Stock • ${formatCurrency(totalBill)})`
            : 'Record Purchase Bill & Add Stock'
        }
        icon="checkmark-circle-outline"
        loading={submitting}
        onPress={() => void handleSubmitOrder()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 10,
    backgroundColor: ErpColors.surfaceMuted,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: ErpColors.border,
  },
  fieldLbl: { fontSize: 12, fontWeight: '700', color: ErpColors.textSecondary },
  miniLbl: { fontSize: 11, fontWeight: '700', color: ErpColors.textSecondary, marginBottom: 4 },
  modelList: { gap: 8 },
  modelCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: ErpColors.border,
    borderRadius: 12,
    padding: 10,
    gap: 8,
  },
  modelCardActive: {
    borderColor: ErpColors.primaryBorder,
    backgroundColor: ErpColors.primarySoft,
  },
  modelHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  modelTitle: { fontSize: 14, fontWeight: '700', color: ErpColors.textPrimary },
  modelSub: { fontSize: 12, color: ErpColors.textSecondary },
  smallBtn: { paddingVertical: 6, paddingHorizontal: 10 },
  lineBody: {
    borderTopWidth: 1,
    borderTopColor: ErpColors.border,
    paddingTop: 8,
    gap: 8,
  },
  twoCol: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  qtyControl: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  qtyBtn: {
    width: 32,
    height: 36,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyInput: {
    width: 50,
    height: 36,
    paddingVertical: 0,
    paddingHorizontal: 4,
    borderWidth: 1,
    borderColor: ErpColors.border,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    textAlign: 'center',
    textAlignVertical: 'center',
    includeFontPadding: false,
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '800',
    color: ErpColors.textPrimary,
  },
  lineFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  lineTotal: { fontSize: 13, fontWeight: '800', color: ErpColors.primaryDark },
  summaryBox: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  summaryLbl: { fontSize: 13, fontWeight: '800', color: ErpColors.textPrimary },
  summaryVal: { fontSize: 16, fontWeight: '800', color: ErpColors.primaryDark },
  cashBox: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
    borderRadius: 12,
    padding: 10,
    gap: 6,
  },
  cashLbl: { fontSize: 12, fontWeight: '800', color: ErpColors.primaryDark, flex: 1 },
  warnText: { fontSize: 11, fontWeight: '700', color: ErpColors.warningText },
});
