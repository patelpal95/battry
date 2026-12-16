import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Image, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ErpButton } from '@/components/ErpButton';
import { formatCurrency, formatDate, formatDateTime } from '@/components/SegmentedBar';
import { StatusPill } from '@/components/StatusPill';
import { ErpColors } from '@/theme/colors';

export interface DealerBillDetail {
  id: string;
  transferNumber: string;
  totalAmount: string | number;
  paidAmount?: string | number;
  paymentMethod?: string;
  paymentReference?: string | null;
  notes?: string | null;
  transferredAt: string;
  dealer: {
    id: string;
    name: string;
    code: string;
    phone: string;
    address?: string | null;
    outstandingBalance?: string | number;
  };
  createdBy?: { id: string; fullName: string } | null;
  stockRequest?: { id: string; requestNumber: string; requestedAt: string } | null;
  items: Array<{
    id: string;
    quantity: number;
    unitPrice: string | number;
    lineTotal: string | number;
    product: { name: string; sku: string; company?: { name: string } };
    units: Array<{
      id: string;
      serialNumber: string;
      barcode?: string | null;
      barcodeDataUrl?: string;
      qrCodeId: string;
      status?: string;
      dealerWarrantyMonths?: number | null;
      dealerWarrantyStartDate?: string | null;
      dealerWarrantyEndDate?: string | null;
    }>;
  }>;
}

export function DealerBillModal({
  bill,
  onClose,
}: {
  bill: DealerBillDetail | null;
  onClose: () => void;
}) {
  const [showUnits, setShowUnits] = useState(false);

  useEffect(() => {
    const unitCount = bill?.items.reduce((sum, item) => sum + item.units.length, 0) ?? 0;
    setShowUnits(unitCount > 0 && unitCount <= 3);
  }, [bill]);

  if (!bill) return null;

  function handleDownloadBarcodePng(code: string, dataUrl: string) {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${code}-barcode.png`;
    link.click();
  }

  const totalUnits = bill.items.reduce((sum, item) => sum + item.quantity, 0);
  const allUnits = bill.items.flatMap((item) =>
    item.units.map((u) => ({
      ...u,
      productName: item.product.name,
    })),
  );

  return (
    <Modal visible={Boolean(bill)} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.brand}>BATTERYPRO ERP • DEALER STOCK BILL</Text>
              <Text style={styles.inv}>{bill.transferNumber}</Text>
              <Text style={styles.meta}>
                Bill Date: {formatDate(bill.transferredAt)}
                {bill.stockRequest ? ` • Order: ${bill.stockRequest.requestNumber}` : ''}
              </Text>
            </View>
            <Pressable onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={22} color={ErpColors.textPrimary} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body}>
            <View style={styles.box}>
              <Text style={styles.boxTitle}>Billed To Dealer</Text>
              <Text style={styles.bold}>
                {bill.dealer.name} ({bill.dealer.code})
              </Text>
              <Text style={styles.sub}>Phone: {bill.dealer.phone}</Text>
              {bill.dealer.address ? (
                <Text style={styles.sub}>Address: {bill.dealer.address}</Text>
              ) : null}
              {bill.createdBy ? (
                <Text style={styles.sub}>Approved / Dispatched by: {bill.createdBy.fullName}</Text>
              ) : null}
            </View>

            <View style={styles.box}>
              <View style={styles.itemsHeader}>
                <Text style={styles.boxTitle}>
                  Stock Items ({bill.items.length} Models • {totalUnits} Batteries)
                </Text>
                <StatusPill label="DEALER WARRANTY ACTIVE" tone="success" />
              </View>
              <Text style={styles.sub}>
                Owner → Dealer Warranty starts from this Bill Date ({formatDate(bill.transferredAt)}).
                Customer Retail Warranty starts separately when Dealer bills the Customer.
              </Text>
              {bill.items.map((item) => (
                <View key={item.id} style={styles.itemRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.bold}>{item.product.name}</Text>
                    <Text style={styles.sub}>
                      {item.product.company?.name ? `${item.product.company.name} • ` : ''}
                      {item.quantity} × {formatCurrency(item.unitPrice)} (Wholesale)
                    </Text>
                  </View>
                  <Text style={styles.bold}>{formatCurrency(item.lineTotal)}</Text>
                </View>
              ))}
            </View>

            {allUnits.length > 0 ? (
              <View style={styles.box}>
                <View style={styles.barcodeToggleRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.boxTitle}>
                      Transferred Battery Serials &amp; Barcodes ({allUnits.length})
                    </Text>
                    <Text style={styles.sub}>
                      Added to Dealer Stock — warranty activates only when Dealer sells to retail customer
                    </Text>
                  </View>
                  <ErpButton
                    title={showUnits ? 'Hide Barcodes' : `View Barcodes (${allUnits.length})`}
                    icon={showUnits ? 'chevron-up-outline' : 'barcode-outline'}
                    variant="secondary"
                    style={styles.smallBtn}
                    onPress={() => setShowUnits((prev) => !prev)}
                  />
                </View>

                {showUnits
                  ? allUnits.map((u, idx) => (
                      <View key={u.id || `${u.serialNumber}-${idx}`} style={styles.unitRow}>
                        {u.barcodeDataUrl ? (
                          <Image
                            source={{ uri: u.barcodeDataUrl }}
                            style={styles.barcodeImg}
                            resizeMode="contain"
                          />
                        ) : null}
                        <Text style={styles.bold}>
                          {idx + 1}. {u.productName}
                        </Text>
                        <Text style={styles.sub}>
                          Serial Number: {u.serialNumber}
                          {u.barcode && u.barcode !== u.serialNumber ? ` • Barcode: ${u.barcode}` : ''}
                        </Text>
                        {u.dealerWarrantyEndDate ? (
                          <Text style={styles.sub}>
                            Dealer Warranty from Owner: {u.dealerWarrantyMonths ?? 36}m (until{' '}
                            {formatDate(u.dealerWarrantyEndDate)})
                          </Text>
                        ) : null}
                        {Platform.OS === 'web' && u.barcodeDataUrl ? (
                          <ErpButton
                            title="Download Barcode PNG"
                            icon="download-outline"
                            variant="outline"
                            style={styles.smallBtn}
                            onPress={() =>
                              handleDownloadBarcodePng(u.barcode || u.serialNumber, u.barcodeDataUrl!)
                            }
                          />
                        ) : null}
                      </View>
                    ))
                  : null}
              </View>
            ) : null}

            <View style={styles.totalBox}>
              <View style={styles.totalRow}>
                <Text style={styles.grandLabel}>Dealer Stock Bill Total</Text>
                <Text style={styles.grandVal}>{formatCurrency(bill.totalAmount)}</Text>
              </View>
              {(() => {
                const totalNum = Number(bill.totalAmount ?? 0);
                const paidNum = Number(bill.paidAmount ?? 0);
                const creditDue = Math.max(0, Number((totalNum - paidNum).toFixed(2)));
                return (
                  <>
                    <View style={styles.totalRow}>
                      <Text style={styles.sub}>
                        Paid Now ({bill.paymentMethod ?? (paidNum > 0 ? 'CASH' : 'CREDIT')})
                      </Text>
                      <Text style={styles.bold}>{formatCurrency(paidNum)}</Text>
                    </View>
                    <View style={styles.totalRow}>
                      <Text style={styles.sub}>Credit / Balance Due</Text>
                      <StatusPill
                        label={creditDue > 0 ? `Credit Due ${formatCurrency(creditDue)}` : 'PAID IN FULL'}
                        tone={creditDue > 0 ? 'warning' : 'success'}
                      />
                    </View>
                    {bill.paymentReference ? (
                      <Text style={styles.sub}>Payment Ref: {bill.paymentReference}</Text>
                    ) : null}
                  </>
                );
              })()}
              {bill.dealer.outstandingBalance !== undefined ? (
                <Text style={styles.sub}>
                  Current Dealer Account Outstanding Balance:{' '}
                  {formatCurrency(bill.dealer.outstandingBalance)}
                </Text>
              ) : null}
              {bill.notes ? <Text style={styles.sub}>Notes: {bill.notes}</Text> : null}
              <Text style={styles.sub}>Dispatched: {formatDateTime(bill.transferredAt)}</Text>
            </View>

            <ErpButton title="Close Dealer Bill" onPress={onClose} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: 16,
  },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    maxHeight: '90%',
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    padding: 18,
    backgroundColor: ErpColors.primarySoft,
    borderBottomWidth: 1,
    borderBottomColor: ErpColors.primaryBorder,
  },
  brand: { fontSize: 11, fontWeight: '800', color: ErpColors.primaryDark, letterSpacing: 0.7 },
  inv: { fontSize: 20, fontWeight: '800', color: ErpColors.textPrimary, marginTop: 2 },
  meta: { fontSize: 12, color: ErpColors.textSecondary, marginTop: 2 },
  closeBtn: { padding: 6, backgroundColor: '#FFFFFF', borderRadius: 10 },
  body: { padding: 18, gap: 14 },
  box: {
    backgroundColor: ErpColors.surfaceMuted,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: ErpColors.border,
    gap: 6,
  },
  boxTitle: { fontSize: 12, fontWeight: '800', color: ErpColors.primaryDark },
  itemsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  bold: { fontSize: 14, fontWeight: '700', color: ErpColors.textPrimary },
  sub: { fontSize: 12, color: ErpColors.textSecondary },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: ErpColors.border,
    gap: 8,
  },
  barcodeToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  smallBtn: { paddingVertical: 8, paddingHorizontal: 12 },
  unitRow: {
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: ErpColors.border,
    gap: 4,
  },
  barcodeImg: {
    width: '100%',
    height: 62,
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
  },
  totalBox: {
    backgroundColor: '#F8FAFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
    gap: 6,
  },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  grandLabel: { fontSize: 16, fontWeight: '800', color: ErpColors.primaryDark },
  grandVal: { fontSize: 18, fontWeight: '900', color: ErpColors.primary },
});
