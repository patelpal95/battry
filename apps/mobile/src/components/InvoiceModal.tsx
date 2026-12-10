import { Ionicons } from '@expo/vector-icons';
import { Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ErpButton } from '@/components/ErpButton';
import { formatCurrency, formatDate, formatDateTime } from '@/components/SegmentedBar';
import { StatusPill } from '@/components/StatusPill';
import { API_BASE_URL } from '@/services/api';
import { ErpColors } from '@/theme/colors';

export interface InvoiceDetail {
  id: string;
  invoiceNumber: string;
  issuedAt: string;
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
      units: Array<{ serialNumber: string; qrCodeId: string }>;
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
}: {
  invoice: InvoiceDetail | null;
  onClose: () => void;
  onCollectDue?: (saleId: string, remaining: number) => void;
}) {
  if (!invoice) return null;

  const s = invoice.sale;
  const remaining = Math.max(0, Number(s.totalAmount) - Number(s.paidAmount));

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
              <Text style={styles.secLbl}>Customer Details</Text>
              <Text style={styles.bold}>{s.customer.fullName}</Text>
              <Text style={styles.sub}>
                {s.customer.phone}
                {s.customer.vehicleNumber ? ` • ${s.customer.vehicleNumber}` : ''}
              </Text>
              {s.customer.address ? <Text style={styles.sub}>{s.customer.address}</Text> : null}
            </View>

            <View style={styles.sectionBox}>
              <Text style={styles.secLbl}>Battery Items & Serials</Text>
              {s.items.map((item) => (
                <View key={item.id} style={styles.itemRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.bold}>
                      {item.product.name} × {item.quantity}
                    </Text>
                    <Text style={styles.sub}>
                      Serials: {item.units.map((u) => u.serialNumber).join(', ')}
                    </Text>
                  </View>
                  <Text style={styles.bold}>{formatCurrency(item.lineTotal)}</Text>
                </View>
              ))}
            </View>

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
                <Text style={styles.sub}>Balance Due</Text>
                <StatusPill
                  label={remaining > 0 ? `Due ${formatCurrency(remaining)}` : 'PAID IN FULL'}
                  tone={remaining > 0 ? 'warning' : 'success'}
                />
              </View>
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

            {s.warranties.length > 0 ? (
              <View style={styles.sectionBox}>
                <Text style={styles.secLbl}>Activated Warranties</Text>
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
              title="Open Printable Web Bill"
              icon="print-outline"
              variant="secondary"
              onPress={() =>
                void Linking.openURL(
                  `${API_BASE_URL}/invoice/${encodeURIComponent(invoice.invoiceNumber)}`,
                )
              }
            />
            {remaining > 0 && onCollectDue ? (
              <ErpButton
                title={`Collect Due (${formatCurrency(remaining)})`}
                icon="wallet-outline"
                onPress={() => onCollectDue(s.id, remaining)}
              />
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
  footer: { gap: 8 },
});
