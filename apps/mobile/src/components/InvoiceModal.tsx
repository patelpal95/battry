import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Image, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ErpButton } from '@/components/ErpButton';
import { formatCurrency, formatDate, formatDateTime } from '@/components/SegmentedBar';
import { StatusPill } from '@/components/StatusPill';
import { API_BASE_URL } from '@/services/api';
import { ErpColors } from '@/theme/colors';

export interface InvoiceUnitBarcode {
  serialNumber: string;
  barcode: string;
  barcodeDataUrl: string;
  barcodePhotoUrl?: string | null;
  productName: string;
  warrantyNumber: string | null;
  warrantyStatus: string | null;
  durationMonths: number | null;
  endDate: string | null;
}

export interface InvoiceDetail {
  id: string;
  invoiceNumber: string;
  issuedAt: string;
  dueDate?: string | null;
  billPublicUrl?: string;
  unitBarcodes?: InvoiceUnitBarcode[];
  sale: {
    id: string;
    invoiceNumber: string;
    saleChannel: string;
    subtotal: string | number;
    discount: string | number;
    taxAmount: string | number;
    totalAmount: string | number;
    paidAmount: string | number;
    paymentStatus: string;
    paymentMethod: string;
    paymentReference?: string | null;
    soldAt: string;
    customer: {
      id?: string;
      fullName: string;
      phone: string;
      vehicleNumber?: string | null;
      address?: string | null;
    };
    items: Array<{
      id: string;
      quantity: number;
      unitPrice: string | number;
      lineTotal: string | number;
      product: { name: string; company: { name: string } };
      units: Array<{ serialNumber: string; barcode?: string | null; qrCodeId: string }>;
    }>;
    payments: Array<{
      id: string;
      paymentNumber: string;
      amount: string | number;
      method: string;
      referenceNo?: string | null;
      paidAt: string;
    }>;
    warranties: Array<{
      id: string;
      warrantyNumber: string;
      durationMonths: number;
      endDate: string;
      batteryUnit: { serialNumber: string };
    }>;
  };
}

export function InvoiceModal({
  invoice,
  onClose,
  onCollectDue,
  onSnoozeDue,
}: {
  invoice: InvoiceDetail | null;
  onClose: () => void;
  onCollectDue?: (saleId: string, remaining: number) => void;
  onSnoozeDue?: (invoiceId: string) => void;
}) {
  const [showBarcodes, setShowBarcodes] = useState(false);

  useEffect(() => {
    setShowBarcodes((invoice?.unitBarcodes?.length ?? 0) > 0 && (invoice?.unitBarcodes?.length ?? 0) <= 3);
  }, [invoice?.id, invoice?.unitBarcodes?.length]);

  if (!invoice) return null;

  const s = invoice.sale;
  const remaining = Math.max(0, Number(s.totalAmount) - Number(s.paidAmount));
  const printableUrl =
    invoice.billPublicUrl ||
    `${API_BASE_URL}/invoice/${encodeURIComponent(invoice.invoiceNumber)}`;
  const unitBarcodes = invoice.unitBarcodes ?? [];

  function handleDownloadBarcode(barcode: string, dataUrl: string) {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${barcode}-barcode.png`;
    link.click();
  }

  function handleSendWhatsappReminder() {
    if (!invoice) return;
    const digits = s.customer.phone.replace(/[^0-9]/g, '');
    const cleanPhone = digits.length === 10 ? `91${digits}` : digits;
    const dueText = invoice.dueDate ? ` (Due Date: ${formatDate(invoice.dueDate)})` : '';
    const msgText = `Hello ${s.customer.fullName}, gentle payment reminder from BatteryPro ERP for Bill ${invoice.invoiceNumber}. Total: ₹${Number(s.totalAmount).toFixed(2)}, Paid: ₹${Number(s.paidAmount).toFixed(2)}, Credit Balance Due: ₹${remaining.toFixed(2)}${dueText}. Thank you!`;
    void Linking.openURL(
      `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msgText)}`,
    );
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>Bill {invoice.invoiceNumber}</Text>
              <Text style={styles.sub}>
                {formatDateTime(s.soldAt)} • {s.saleChannel}
              </Text>
            </View>
            <Pressable onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color={ErpColors.textSecondary} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body}>
            <View style={styles.sectionBox}>
              <Text style={styles.secLbl}>Customer Details (Saved in Record)</Text>
              <Text style={styles.bold}>{s.customer.fullName}</Text>
              <Text style={styles.sub}>Phone: {s.customer.phone}</Text>
              {s.customer.address ? (
                <Text style={styles.sub}>Address: {s.customer.address}</Text>
              ) : null}
            </View>

            <View style={styles.sectionBox}>
              <Text style={styles.secLbl}>Battery Items ({s.items.reduce((sum, it) => sum + it.quantity, 0)} Batteries)</Text>
              {s.items.map((item) => (
                <View key={item.id} style={styles.itemRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.bold}>
                      {item.product.name} × {item.quantity}
                    </Text>
                    <Text style={styles.sub}>
                      {item.product.company.name} • {formatCurrency(item.unitPrice)} each
                    </Text>
                    {item.units.length > 0 ? (
                      <Text style={styles.sub}>
                        Barcodes: {item.units.map((u) => u.barcode || u.serialNumber).join(', ')}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={styles.bold}>{formatCurrency(item.lineTotal)}</Text>
                </View>
              ))}
            </View>

            {unitBarcodes.length > 0 ? (
              <View style={styles.barcodeSection}>
                <View style={styles.barcodeHead}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.secLbl}>
                      Saved Barcodes &amp; Serials ({unitBarcodes.length})
                    </Text>
                    <Text style={styles.sub}>
                      Tap View Barcodes to inspect serials, barcodes &amp; warranty dates
                    </Text>
                  </View>
                  <ErpButton
                    title={showBarcodes ? 'Hide Barcodes' : `View Barcodes (${unitBarcodes.length})`}
                    icon={showBarcodes ? 'chevron-up-outline' : 'barcode-outline'}
                    variant="secondary"
                    style={styles.qrDownloadBtn}
                    onPress={() => setShowBarcodes((v) => !v)}
                  />
                </View>

                {showBarcodes
                  ? unitBarcodes.map((b) => (
                      <View key={`${b.serialNumber}-${b.barcode}`} style={styles.barcodeCard}>
                        <View style={styles.barcodeImgRow}>
                          <Image
                            source={{ uri: b.barcodeDataUrl }}
                            style={styles.barcodeImg}
                            resizeMode="contain"
                          />
                        </View>
                        <View style={{ flex: 1, minWidth: 180, gap: 3 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <Text style={styles.bold}>{b.productName}</Text>
                            <StatusPill label={b.warrantyStatus || 'ACTIVE'} tone="success" />
                          </View>
                          <Text style={styles.sub}>
                            Barcode: <Text style={styles.codeVal}>{b.barcode}</Text> • Serial: {b.serialNumber}
                          </Text>
                          {b.warrantyNumber ? (
                            <Text style={styles.sub}>
                              Warranty: {b.warrantyNumber} ({b.durationMonths ?? 0} Months
                              {b.endDate ? ` • Until ${formatDate(b.endDate)}` : ''})
                            </Text>
                          ) : null}
                          {Platform.OS === 'web' ? (
                            <ErpButton
                              title="Download Barcode PNG"
                              icon="download-outline"
                              variant="outline"
                              style={styles.qrDownloadBtn}
                              onPress={() => handleDownloadBarcode(b.barcode, b.barcodeDataUrl)}
                            />
                          ) : null}
                        </View>
                      </View>
                    ))
                  : null}
              </View>
            ) : null}

            <View style={styles.totalsBox}>
              <View style={styles.tRow}>
                <Text style={styles.sub}>Subtotal</Text>
                <Text style={styles.bold}>{formatCurrency(s.subtotal)}</Text>
              </View>
              <View style={styles.tRow}>
                <Text style={styles.sub}>Discount</Text>
                <Text style={styles.bold}>-{formatCurrency(s.discount)}</Text>
              </View>
              <View style={styles.tRow}>
                <Text style={styles.sub}>Tax / GST</Text>
                <Text style={styles.bold}>{formatCurrency(s.taxAmount)}</Text>
              </View>
              <View style={styles.tRow}>
                <Text style={styles.totalLbl}>Total Bill</Text>
                <Text style={styles.totalVal}>{formatCurrency(s.totalAmount)}</Text>
              </View>
              <View style={styles.tRow}>
                <Text style={styles.sub}>Paid ({s.paymentMethod})</Text>
                <Text style={styles.bold}>{formatCurrency(s.paidAmount)}</Text>
              </View>
              <View style={styles.tRow}>
                <Text style={styles.sub}>
                  {remaining > 0 ? 'Credit / Balance Due (Baki)' : 'Balance Due'}
                </Text>
                <StatusPill
                  label={remaining > 0 ? `Credit Due ${formatCurrency(remaining)}` : 'PAID IN FULL'}
                  tone={remaining > 0 ? 'danger' : 'success'}
                />
              </View>
              {remaining > 0 && invoice.dueDate ? (
                <View style={styles.tRow}>
                  <Text style={styles.sub}>Credit Reminder / Due Date</Text>
                  <Text style={styles.bold}>{formatDate(invoice.dueDate)}</Text>
                </View>
              ) : null}
            </View>

            {s.payments.length > 0 ? (
              <View style={styles.sectionBox}>
                <Text style={styles.secLbl}>Payment Records ({s.payments.length})</Text>
                {s.payments.map((p) => (
                  <View key={p.id} style={styles.itemRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.bold}>
                        {p.paymentNumber} • {p.method}
                      </Text>
                      <Text style={styles.sub}>
                        {formatDate(p.paidAt)}
                        {p.referenceNo ? ` • Ref: ${p.referenceNo}` : ''}
                      </Text>
                    </View>
                    <Text style={styles.bold}>{formatCurrency(p.amount)}</Text>
                  </View>
                ))}
              </View>
            ) : null}

            {showBarcodes && s.warranties.length > 0 ? (
              <View style={styles.sectionBox}>
                <Text style={styles.secLbl}>Activated Warranties ({s.warranties.length})</Text>
                {s.warranties.map((w) => (
                  <Text key={w.id} style={styles.sub}>
                    {w.warrantyNumber} ({w.batteryUnit.serialNumber}) • {w.durationMonths}m until{' '}
                    {formatDate(w.endDate)}
                  </Text>
                ))}
              </View>
            ) : null}
          </ScrollView>

          <View style={styles.footer}>
            <ErpButton
              title="Open Printable Bill (with Barcode)"
              icon="print-outline"
              variant="secondary"
              onPress={() => void Linking.openURL(printableUrl)}
            />
            {remaining > 0 && onCollectDue ? (
              <ErpButton
                title={`Collect Due (${formatCurrency(remaining)})`}
                icon="wallet-outline"
                onPress={() => onCollectDue(s.id, remaining)}
              />
            ) : null}
            {remaining > 0 ? (
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                <ErpButton
                  title="Send Credit Reminder"
                  icon="logo-whatsapp"
                  variant="outline"
                  style={{ flex: 1 }}
                  onPress={handleSendWhatsappReminder}
                />
                {onSnoozeDue ? (
                  <ErpButton
                    title="Remind +7 Days"
                    icon="alarm-outline"
                    variant="outline"
                    style={{ flex: 1 }}
                    onPress={() => onSnoozeDue(invoice.id)}
                  />
                ) : null}
              </View>
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  sheet: {
    width: '100%',
    maxWidth: 560,
    maxHeight: '90%',
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 18,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: { fontSize: 18, fontWeight: '800', color: ErpColors.textPrimary },
  sub: { fontSize: 12, color: ErpColors.textSecondary },
  bold: { fontSize: 13, fontWeight: '700', color: ErpColors.textPrimary },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: ErpColors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { gap: 12 },
  sectionBox: {
    backgroundColor: ErpColors.surfaceMuted,
    borderWidth: 1,
    borderColor: ErpColors.border,
    borderRadius: 14,
    padding: 12,
    gap: 6,
  },
  secLbl: {
    fontSize: 11,
    fontWeight: '800',
    color: ErpColors.textMuted,
    textTransform: 'uppercase',
  },
  itemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: ErpColors.border,
    gap: 8,
  },
  totalsBox: {
    backgroundColor: ErpColors.primarySoft,
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
    borderRadius: 14,
    padding: 12,
    gap: 6,
  },
  tRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  totalLbl: { fontSize: 14, fontWeight: '800', color: ErpColors.textPrimary },
  totalVal: { fontSize: 18, fontWeight: '800', color: ErpColors.primaryDark },
  barcodeSection: {
    backgroundColor: ErpColors.primarySoft,
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
    borderRadius: 16,
    padding: 12,
    gap: 10,
  },
  barcodeHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  barcodeCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: ErpColors.border,
    borderRadius: 12,
    padding: 10,
    gap: 8,
  },
  barcodeImgRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
  },
  barcodeImg: {
    width: '100%',
    maxWidth: 240,
    height: 72,
    backgroundColor: '#FFFFFF',
  },
  photoWrap: {
    alignItems: 'center',
    gap: 2,
  },
  barcodePhotoThumb: {
    width: 72,
    height: 72,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: ErpColors.border,
  },
  photoCaption: {
    fontSize: 10,
    fontWeight: '700',
    color: ErpColors.textMuted,
  },
  codeVal: {
    fontWeight: '800',
    color: ErpColors.primaryDark,
  },
  qrDownloadBtn: {
    marginTop: 4,
    paddingVertical: 6,
    paddingHorizontal: 10,
    minHeight: 34,
    alignSelf: 'flex-start',
  },
  footer: { gap: 8 },
});
