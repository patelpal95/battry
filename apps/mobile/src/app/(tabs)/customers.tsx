import { Ionicons } from '@expo/vector-icons';
import { USER_ROLES } from '@batterypro/shared';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { ErpButton } from '@/components/ErpButton';
import { ErpCard } from '@/components/ErpCard';
import { ErpInput } from '@/components/ErpInput';
import { ErpScreen, KpiTile } from '@/components/ErpScreen';
import { InvoiceModal, type InvoiceDetail } from '@/components/InvoiceModal';
import { QrScannerModal } from '@/components/QrScannerModal';
import { SegmentedBar, formatCurrency, formatDate } from '@/components/SegmentedBar';
import { StatusPill } from '@/components/StatusPill';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/services/api';
import { ErpColors } from '@/theme/colors';

type CustomerTab = 'bills' | 'directory' | 'reminders' | 'collect';
type CollectMethodOption = 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER';

interface CustomerWarrantyRecord {
  id: string;
  warrantyNumber: string;
  status: string;
  durationMonths: number;
  product: { name: string };
  sale?: { invoiceNumber: string; soldAt: string } | null;
  batteryUnit: {
    serialNumber: string;
    barcode?: string | null;
  };
}

interface CustomerRow {
  id: string;
  fullName: string;
  phone: string;
  address?: string | null;
  _count?: { sales: number; warranties: number };
  warranties?: CustomerWarrantyRecord[];
}

interface CustomerSaleRow {
  id: string;
  invoiceNumber: string;
  saleChannel: string;
  totalAmount: string | number;
  paidAmount: string | number;
  paymentStatus: string;
  paymentMethod?: string;
  paymentReference?: string | null;
  soldAt: string;
  invoice?: { id: string; dueDate?: string | null } | null;
  customer: { id?: string; fullName: string; phone: string };
  items?: Array<{ units: Array<{ serialNumber: string; barcode?: string | null }> }>;
  warranties: Array<{ warrantyNumber: string; endDate: string; durationMonths?: number }>;
}

interface CreditReminderRow {
  invoiceId: string;
  invoiceNumber: string;
  saleId: string;
  soldAt: string;
  dueDate: string | null;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  paymentStatus: string;
  reminderStatus: 'OVERDUE' | 'DUE_SOON' | 'OPEN';
  daysLeft: number;
  customer: { id: string; fullName: string; phone: string };
}

const COLLECT_METHODS: Array<{ value: CollectMethodOption; label: string }> = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CARD', label: 'Card' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
];

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function getInitials(name: string): string {
  return name
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export default function CustomersScreen() {
  const router = useRouter();
  const { token, user } = useAuth();
  const isDealer = user?.role === USER_ROLES.DEALER;

  const [tab, setTab] = useState<CustomerTab>('bills');
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [sales, setSales] = useState<CustomerSaleRow[]>([]);
  const [creditReminders, setCreditReminders] = useState<CreditReminderRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [activeInvoice, setActiveInvoice] = useState<InvoiceDetail | null>(null);
  const [msg, setMsg] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);

  // Bills filters
  const [billSearch, setBillSearch] = useState('');
  const [billFilter, setBillFilter] = useState<'ALL' | 'CREDIT'>('ALL');

  // Directory & Add Customer
  const [dirSearch, setDirSearch] = useState('');
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [expandedCustomerIds, setExpandedCustomerIds] = useState<string[]>([]);
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custAddress, setCustAddress] = useState('');

  // Collect Customer Due
  const [collectSaleId, setCollectSaleId] = useState('');
  const [collectAmount, setCollectAmount] = useState('');
  const [collectMethod, setCollectMethod] = useState<CollectMethodOption>('UPI');
  const [collectRef, setCollectRef] = useState('');
  const [collectDate, setCollectDate] = useState(todayIsoDate);
  const [collectNotes, setCollectNotes] = useState('');

  const loadData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [custList, saleList, remList] = await Promise.all([
        apiRequest<CustomerRow[]>('/api/customers', { token }),
        apiRequest<CustomerSaleRow[]>('/api/sales', { token }),
        apiRequest<CreditReminderRow[]>('/api/credit-reminders', { token }),
      ]);
      setCustomers(custList);
      setSales(saleList);
      setCreditReminders(remList);
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Failed to load customer records',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useFocusEffect(
    useCallback(() => {
      void loadData();
    }, [loadData]),
  );

  const unpaidSales = useMemo(
    () => sales.filter((s) => Number(s.totalAmount) - Number(s.paidAmount) > 0.01),
    [sales],
  );

  const totalDueAmount = useMemo(
    () =>
      unpaidSales.reduce(
        (sum, s) => sum + Math.max(0, Number(s.totalAmount) - Number(s.paidAmount)),
        0,
      ),
    [unpaidSales],
  );

  const filteredBills = useMemo(() => {
    const q = billSearch.trim().toLowerCase();
    return sales.filter((s) => {
      const due = Math.max(0, Number(s.totalAmount) - Number(s.paidAmount));
      if (billFilter === 'CREDIT' && due <= 0.01) return false;
      if (!q) return true;
      return (
        s.invoiceNumber.toLowerCase().includes(q) ||
        s.customer.fullName.toLowerCase().includes(q) ||
        s.customer.phone.toLowerCase().includes(q) ||
        (s.items ?? []).some((it) =>
          it.units.some(
            (u) =>
              u.serialNumber.toLowerCase().includes(q) ||
              (u.barcode ?? '').toLowerCase().includes(q),
          ),
        )
      );
    });
  }, [sales, billSearch, billFilter]);

  const filteredDirectory = useMemo(() => {
    const q = dirSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.fullName.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.warranties ?? []).some(
          (w) =>
            (w.batteryUnit.barcode ?? '').toLowerCase().includes(q) ||
            w.batteryUnit.serialNumber.toLowerCase().includes(q),
        ),
    );
  }, [customers, dirSearch]);

  async function handleOpenInvoice(saleOrInvoiceOrCode: string) {
    if (!token) return;
    try {
      const detail = await apiRequest<InvoiceDetail>(
        `/api/invoices/${encodeURIComponent(saleOrInvoiceOrCode)}`,
        { token },
      );
      setActiveInvoice(detail);
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Unable to load customer bill',
        tone: 'error',
      });
    }
  }

  async function handleSnoozeDueDate(invoiceId: string) {
    if (!token) return;
    try {
      await apiRequest(`/api/invoices/${encodeURIComponent(invoiceId)}/due-date`, {
        method: 'PATCH',
        token,
        body: { snoozeDays: 7 },
      });
      setMsg({ text: 'Credit reminder snoozed by +7 days.', tone: 'success' });
      await loadData();
      if (activeInvoice && activeInvoice.id === invoiceId) {
        await handleOpenInvoice(invoiceId);
      }
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Failed to update credit reminder',
        tone: 'error',
      });
    }
  }

  function handleSendCreditWhatsapp(
    customerName: string,
    phone: string,
    invoiceNumber: string,
    totalAmount: number,
    paidAmount: number,
    balanceDue: number,
    dueDate?: string | null,
  ) {
    const digits = phone.replace(/[^0-9]/g, '');
    const waPhone = digits.length === 10 ? `91${digits}` : digits;
    const dueText = dueDate ? ` (Due Date: ${formatDate(dueDate)})` : '';
    const msgText = `Hello ${customerName}, reminder from BatteryPro ERP for Bill ${invoiceNumber}. Total: ₹${totalAmount.toFixed(2)}, Paid: ₹${paidAmount.toFixed(2)}, Credit Balance Due: ₹${balanceDue.toFixed(2)}${dueText}.`;
    void Linking.openURL(`https://wa.me/${waPhone}?text=${encodeURIComponent(msgText)}`);
  }

  async function handleCreateCustomer() {
    if (!token) return;
    if (!custName.trim() || !custPhone.trim()) {
      setMsg({ text: 'Customer Full Name and Phone Number are required.', tone: 'error' });
      return;
    }
    try {
      const created = await apiRequest<CustomerRow>('/api/customers', {
        method: 'POST',
        token,
        body: {
          fullName: custName.trim(),
          phone: custPhone.trim(),
          address: custAddress.trim() || undefined,
        },
      });
      setCustName('');
      setCustPhone('');
      setCustAddress('');
      setShowAddCustomer(false);
      setMsg({
        text: `Customer "${created.fullName}" stored in directory.`,
        tone: 'success',
      });
      await loadData();
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Failed to store customer',
        tone: 'error',
      });
    }
  }

  async function handleCollectCustomerPayment() {
    if (!token) return;
    if (!collectSaleId) {
      setMsg({ text: 'Select an unpaid customer bill first.', tone: 'error' });
      return;
    }
    const amt = Number(collectAmount);
    if (Number.isNaN(amt) || amt <= 0) {
      setMsg({ text: 'Enter a valid collection amount greater than 0.', tone: 'error' });
      return;
    }
    try {
      await apiRequest('/api/payments', {
        method: 'POST',
        token,
        body: {
          direction: 'CUSTOMER_PAYMENT',
          saleId: collectSaleId,
          amount: amt,
          method: collectMethod,
          referenceNo: collectRef.trim() || undefined,
          notes: collectNotes.trim() || undefined,
          paidAt: collectDate.trim() ? new Date(`${collectDate.trim()}T12:00:00`).toISOString() : undefined,
        },
      });
      setCollectAmount('');
      setCollectRef('');
      setCollectNotes('');
      setCollectSaleId('');
      setMsg({ text: 'Customer payment recorded and bill balance updated.', tone: 'success' });
      await loadData();
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Failed to collect customer payment',
        tone: 'error',
      });
    }
  }

  function startNewBillForCustomer(customerId: string) {
    router.push({
      pathname: '/(tabs)/sales',
      params: { customerId },
    });
  }

  return (
    <ErpScreen refreshing={loading} onRefresh={() => void loadData()}>
      {msg ? (
        <View
          style={[
            styles.alertBanner,
            msg.tone === 'error' ? styles.alertError : styles.alertSuccess,
          ]}
        >
          <Ionicons
            name={msg.tone === 'error' ? 'alert-circle' : 'checkmark-circle'}
            size={18}
            color={msg.tone === 'error' ? ErpColors.dangerText : ErpColors.successText}
          />
          <Text
            style={[
              styles.alertText,
              { color: msg.tone === 'error' ? ErpColors.dangerText : ErpColors.successText },
            ]}
          >
            {msg.text}
          </Text>
          <Pressable onPress={() => setMsg(null)} hitSlop={8}>
            <Ionicons
              name="close"
              size={18}
              color={msg.tone === 'error' ? ErpColors.dangerText : ErpColors.successText}
            />
          </Pressable>
        </View>
      ) : null}

      <View style={styles.kpiRow}>
        <KpiTile
          label={isDealer ? 'My Customers' : 'Shop Customers'}
          value={customers.length}
          hint={`${sales.length} total bills`}
          icon="people-outline"
          tone="blue"
        />
        <KpiTile
          label="Customer Credit Due"
          value={formatCurrency(totalDueAmount)}
          hint={`${unpaidSales.length} unpaid bills`}
          icon="receipt-outline"
          tone={unpaidSales.length > 0 ? 'amber' : 'emerald'}
        />
      </View>

      {collectSaleId && unpaidSales.some((u) => u.id === collectSaleId) ? (
        <ErpCard
          title="Collect Customer Bill Due"
          subtitle="Record customer credit payment and update bill balance"
          icon="wallet-outline"
          rightSlot={
            <ErpButton
              title="Close"
              variant="outline"
              style={styles.miniBtn}
              onPress={() => setCollectSaleId('')}
            />
          }
        >
          <Text style={styles.fieldGroupLbl}>
            Bill:{' '}
            {unpaidSales.find((u) => u.id === collectSaleId)?.invoiceNumber} •{' '}
            {unpaidSales.find((u) => u.id === collectSaleId)?.customer.fullName}
          </Text>
          <Text style={styles.fieldGroupLbl}>Payment Method</Text>
          <SegmentedBar
            value={collectMethod}
            onChange={setCollectMethod}
            options={COLLECT_METHODS}
          />
          <View style={styles.twoCol}>
            <View style={{ flex: 1, minWidth: 140 }}>
              <ErpInput
                label="Collected Amount ₹ *"
                value={collectAmount}
                onChangeText={setCollectAmount}
                keyboardType="numeric"
                placeholder="2500"
              />
            </View>
            <View style={{ flex: 1, minWidth: 140 }}>
              <ErpInput
                label="Payment Date (YYYY-MM-DD)"
                value={collectDate}
                onChangeText={setCollectDate}
              />
            </View>
          </View>
          <ErpInput
            label="Reference / UPI Txn ID (optional)"
            value={collectRef}
            onChangeText={setCollectRef}
            placeholder="UPI-123456"
          />
          <ErpInput
            label="Notes (optional)"
            value={collectNotes}
            onChangeText={setCollectNotes}
            placeholder="Received from customer"
          />
          <ErpButton
            title="Save Customer Payment"
            icon="checkmark-circle-outline"
            onPress={() => void handleCollectCustomerPayment()}
          />
        </ErpCard>
      ) : null}

      {creditReminders.length > 0 ? (
        <ErpCard
          title={`Pending Credit & Reminders (${creditReminders.length})`}
          subtitle="Due bills — send WhatsApp reminder, snooze +7d, or collect payment"
          icon="alarm-outline"
        >
          {creditReminders.map((rem) => (
            <View key={rem.invoiceId} style={styles.cardBox}>
              <View style={styles.cardTop}>
                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <Text style={styles.rowTitle}>
                      {rem.customer.fullName} • {rem.invoiceNumber}
                    </Text>
                    <StatusPill
                      label={
                        rem.reminderStatus === 'OVERDUE'
                          ? 'OVERDUE'
                          : rem.reminderStatus === 'DUE_SOON'
                            ? 'DUE SOON'
                            : 'CREDIT DUE'
                      }
                      tone={rem.reminderStatus === 'OVERDUE' ? 'danger' : 'warning'}
                    />
                  </View>
                  <Text style={styles.sub}>
                    {rem.customer.phone} • Paid {formatCurrency(rem.paidAmount)} /{' '}
                    {formatCurrency(rem.totalAmount)}
                    {rem.dueDate ? ` • Due: ${formatDate(rem.dueDate)}` : ''}
                  </Text>
                </View>
                <Text style={[styles.amount, { color: ErpColors.dangerText, flexShrink: 0 }]}>
                  Due {formatCurrency(rem.balanceDue)}
                </Text>
              </View>
              <View style={styles.cardActionsRow}>
                <ErpButton
                  title="Remind"
                  icon="logo-whatsapp"
                  variant="outline"
                  style={styles.miniBtn}
                  onPress={() =>
                    handleSendCreditWhatsapp(
                      rem.customer.fullName,
                      rem.customer.phone,
                      rem.invoiceNumber,
                      rem.totalAmount,
                      rem.paidAmount,
                      rem.balanceDue,
                      rem.dueDate,
                    )
                  }
                />
                <ErpButton
                  title="+7d"
                  variant="outline"
                  style={styles.miniBtn}
                  onPress={() => void handleSnoozeDueDate(rem.invoiceId)}
                />
                <ErpButton
                  title="Collect"
                  style={styles.miniBtn}
                  onPress={() => {
                    setCollectSaleId(rem.saleId);
                    setCollectAmount(String(rem.balanceDue));
                  }}
                />
              </View>
            </View>
          ))}
        </ErpCard>
      ) : null}
        <ErpCard
          title={`Customer Directory (${filteredDirectory.length})`}
          subtitle="Search customers, view batteries, or tap + Add Customer"
          icon="people-outline"
          rightSlot={
            <ErpButton
              title={showAddCustomer ? 'Close' : '+ Add Customer'}
              variant={showAddCustomer ? 'outline' : 'primary'}
              style={styles.miniBtn}
              onPress={() => setShowAddCustomer((v) => !v)}
            />
          }
        >
          {showAddCustomer ? (
            <View style={[styles.cardBox, { marginBottom: 4 }]}>
              <Text style={styles.rowTitle}>Add / Update Customer Entry</Text>
              <View style={styles.twoCol}>
                <View style={{ flex: 1, minWidth: 160 }}>
                  <ErpInput
                    label="Full Name *"
                    value={custName}
                    onChangeText={setCustName}
                    placeholder="Priya Deshmukh"
                  />
                </View>
                <View style={{ flex: 1, minWidth: 160 }}>
                  <ErpInput
                    label="Phone Number *"
                    value={custPhone}
                    onChangeText={setCustPhone}
                    placeholder="+91-9876543210"
                  />
                </View>
              </View>
              <ErpInput
                label="Address (optional)"
                value={custAddress}
                onChangeText={setCustAddress}
                placeholder="City / Street"
              />
              <ErpButton
                title="Store Customer Entry"
                icon="checkmark-outline"
                onPress={() => void handleCreateCustomer()}
              />
            </View>
          ) : null}

          <ErpInput
            label="Search Directory (Name, Phone, or Battery Barcode)"
            value={dirSearch}
            onChangeText={setDirSearch}
            placeholder="Search name, phone, or battery barcode..."
          />
          {filteredDirectory.length === 0 ? (
            <Text style={styles.sub}>No customer records found.</Text>
          ) : null}
          {filteredDirectory.map((c) => {
              const savedUnits = c.warranties ?? [];
              const customerSales = sales.filter((s) => s.customer.id === c.id);
              const customerDue = customerSales.reduce(
                (sum, s) => sum + Math.max(0, Number(s.totalAmount) - Number(s.paidAmount)),
                0,
              );
              const isExpanded = expandedCustomerIds.includes(c.id);
              return (
                <View key={c.id} style={styles.cardBox}>
                  <View style={styles.rowCardTop}>
                    <View style={styles.avatar}>
                      <Text style={styles.avatarText}>{getInitials(c.fullName)}</Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <Text style={styles.rowTitle}>{c.fullName}</Text>
                        {customerDue > 0 ? (
                          <StatusPill label={`DUE ${formatCurrency(customerDue)}`} tone="danger" />
                        ) : null}
                      </View>
                      <Text style={styles.sub}>{c.phone}</Text>
                      {c.address ? <Text style={styles.sub}>{c.address}</Text> : null}
                      <Text style={styles.warrantyTag}>
                        {c._count?.sales ?? customerSales.length} bills • {c._count?.warranties ?? savedUnits.length} batteries
                      </Text>
                    </View>
                  </View>

                  <View style={styles.cardActionsRow}>
                    {(customerSales.length > 0 || savedUnits.length > 0) ? (
                      <ErpButton
                        title={isExpanded ? 'Hide' : `View (${customerSales.length} Bills)`}
                        icon={isExpanded ? 'chevron-up-outline' : 'eye-outline'}
                        variant="outline"
                        style={styles.miniBtn}
                        onPress={() =>
                          setExpandedCustomerIds((prev) =>
                            prev.includes(c.id)
                              ? prev.filter((id) => id !== c.id)
                              : [...prev, c.id],
                          )
                        }
                      />
                    ) : null}
                    <ErpButton
                      title="New Bill"
                      icon="add-circle-outline"
                      variant="secondary"
                      style={styles.miniBtn}
                      onPress={() => startNewBillForCustomer(c.id)}
                    />
                  </View>

                  {isExpanded && customerSales.length > 0 ? (
                    <View style={styles.custBarcodeList}>
                      <Text style={styles.fieldGroupLbl}>
                        Bill Records ({customerSales.length}):
                      </Text>
                      {customerSales.map((s) => {
                        const due = Math.max(0, Number(s.totalAmount) - Number(s.paidAmount));
                        return (
                          <View key={s.id} style={styles.custBarcodeRow}>
                            <View style={{ flex: 1, gap: 3 }}>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <Text style={styles.rowTitle}>{s.invoiceNumber}</Text>
                                <StatusPill
                                  label={due > 0 ? `DUE ${formatCurrency(due)}` : s.paymentStatus}
                                  tone={due > 0 ? 'warning' : 'success'}
                                />
                              </View>
                              <Text style={styles.sub}>
                                {formatDate(s.soldAt)} • {s.paymentMethod ?? 'CASH'} • Paid{' '}
                                {formatCurrency(s.paidAmount)} / {formatCurrency(s.totalAmount)}
                                {due > 0 && s.invoice?.dueDate ? ` • Due: ${formatDate(s.invoice.dueDate)}` : ''}
                              </Text>
                              <View style={styles.cardActionsRow}>
                                <ErpButton
                                  title="View Bill"
                                  icon="document-text-outline"
                                  variant="outline"
                                  style={styles.miniBtn}
                                  onPress={() => void handleOpenInvoice(s.invoiceNumber)}
                                />
                                {due > 0 ? (
                                  <>
                                    <ErpButton
                                      title="Remind"
                                      icon="logo-whatsapp"
                                      variant="outline"
                                      style={styles.miniBtn}
                                      onPress={() =>
                                        handleSendCreditWhatsapp(
                                          s.customer.fullName,
                                          s.customer.phone,
                                          s.invoiceNumber,
                                          Number(s.totalAmount),
                                          Number(s.paidAmount),
                                          due,
                                          s.invoice?.dueDate ?? null,
                                        )
                                      }
                                    />
                                    {s.invoice?.id ? (
                                      <ErpButton
                                        title="+7d"
                                        variant="outline"
                                        style={styles.miniBtn}
                                        onPress={() => void handleSnoozeDueDate(s.invoice!.id)}
                                      />
                                    ) : null}
                                    <ErpButton
                                      title="Collect"
                                      icon="wallet-outline"
                                      style={styles.miniBtn}
                                      onPress={() => {
                                        setCollectSaleId(s.id);
                                        setCollectAmount(String(due));
                                      }}
                                    />
                                  </>
                                ) : null}
                              </View>
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  ) : null}

                  {isExpanded && savedUnits.length > 0 ? (
                    <View style={styles.custBarcodeList}>
                      <Text style={styles.fieldGroupLbl}>
                        Saved Serials &amp; Barcodes ({savedUnits.length}):
                      </Text>
                      {savedUnits.map((w) => (
                        <View key={w.id} style={styles.custBarcodeRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.sub}>
                              <Text style={{ fontWeight: '800', color: ErpColors.primaryDark }}>
                                {w.batteryUnit.barcode || w.batteryUnit.serialNumber}
                              </Text>{' '}
                              • {w.product.name} ({w.durationMonths}m)
                            </Text>
                            <Text style={styles.sub}>
                              Serial: {w.batteryUnit.serialNumber}
                              {w.sale?.invoiceNumber ? ` • Bill: ${w.sale.invoiceNumber}` : ''}
                            </Text>
                          </View>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              );
            })}
        </ErpCard>

      <InvoiceModal
        invoice={activeInvoice}
        onClose={() => setActiveInvoice(null)}
        onSnoozeDue={(invoiceId) => void handleSnoozeDueDate(invoiceId)}
        onCollectDue={(saleId, remaining) => {
          setActiveInvoice(null);
          setCollectSaleId(saleId);
          setCollectAmount(String(remaining));
        }}
      />

      <QrScannerModal
        visible={scannerOpen}
        title="Scan Battery Barcode to Open Customer Bill"
        onClose={() => setScannerOpen(false)}
        onScanned={(code) => {
          void handleOpenInvoice(code);
        }}
      />
    </ErpScreen>
  );
}

const styles = StyleSheet.create({
  kpiRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  alertBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 13,
    borderRadius: 14,
    borderWidth: 1,
  },
  alertSuccess: {
    backgroundColor: ErpColors.successBg,
    borderColor: ErpColors.successBorder,
  },
  alertError: {
    backgroundColor: ErpColors.dangerBg,
    borderColor: ErpColors.dangerBorder,
  },
  alertText: { flex: 1, fontSize: 13, fontWeight: '700' },
  twoCol: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  fieldGroupLbl: { fontSize: 12, fontWeight: '700', color: ErpColors.textSecondary },
  sub: { fontSize: 12, color: ErpColors.textSecondary },
  warrantyTag: { fontSize: 12, color: ErpColors.primaryDark, fontWeight: '600' },
  rowTitle: { fontSize: 14, fontWeight: '700', color: ErpColors.textPrimary },
  amount: { fontSize: 15, fontWeight: '800', color: ErpColors.primaryDark },
  miniBtn: { paddingVertical: 6, paddingHorizontal: 11 },
  cardBox: {
    backgroundColor: ErpColors.surfaceMuted,
    borderWidth: 1,
    borderColor: ErpColors.border,
    borderRadius: 14,
    padding: 12,
    gap: 10,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  rowCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  cardActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: ErpColors.border,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: ErpColors.primarySoft,
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 14, fontWeight: '800', color: ErpColors.primaryDark },
  custBarcodeList: {
    borderTopWidth: 1,
    borderTopColor: ErpColors.border,
    paddingTop: 8,
    gap: 6,
  },
  custBarcodeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: ErpColors.border,
    borderRadius: 10,
    padding: 8,
  },
});
