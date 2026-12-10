import { Ionicons } from '@expo/vector-icons';
import { USER_ROLES } from '@batterypro/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ErpButton } from '@/components/ErpButton';
import { ErpCard } from '@/components/ErpCard';
import { ErpInput } from '@/components/ErpInput';
import { ErpScreen, KpiTile } from '@/components/ErpScreen';
import { InvoiceModal, type InvoiceDetail } from '@/components/InvoiceModal';
import { QrScannerModal } from '@/components/QrScannerModal';
import { SegmentedBar, formatCurrency, formatDate } from '@/components/SegmentedBar';
import { SerialPicker, type PickableUnit } from '@/components/SerialPicker';
import { StatusPill } from '@/components/StatusPill';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/services/api';
import { ErpColors } from '@/theme/colors';

type OpsTab = 'sales' | 'customers' | 'dealers' | 'purchases' | 'payments';

interface Customer {
  id: string;
  fullName: string;
  phone: string;
  address?: string | null;
  vehicleNumber?: string | null;
  _count?: { sales: number; warranties: number };
}

interface Dealer {
  id: string;
  name: string;
  code: string;
  phone: string;
  outstandingBalance: string | number;
}

interface Supplier {
  id: string;
  name: string;
  code: string;
  outstandingPayable: string | number;
}

interface Product {
  id: string;
  name: string;
  sku: string;
  warrantyMonths: number;
  purchasePrice: string | number;
}

interface Sale {
  id: string;
  invoiceNumber: string;
  saleChannel: string;
  totalAmount: string | number;
  paidAmount: string | number;
  paymentStatus: string;
  paymentMethod?: string;
  paymentReference?: string | null;
  soldAt: string;
  customer: { id?: string; fullName: string; phone: string };
  warranties: Array<{ warrantyNumber: string; endDate: string; durationMonths?: number }>;
}

interface Payment {
  id: string;
  paymentNumber: string;
  direction: string;
  amount: string | number;
  method: string;
  referenceNo?: string | null;
  paidAt: string;
  dealer?: { name: string } | null;
  supplier?: { name: string } | null;
  sale?: { invoiceNumber: string } | null;
}

interface Purchase {
  id: string;
  purchaseNumber: string;
  totalAmount: string | number;
  paidAmount: string | number;
  paymentMethod?: string;
  paymentReference?: string | null;
  purchasedAt: string;
  supplier: { name: string };
}

type PaymentMethodOption = 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER';
const PAYMENT_METHOD_OPTIONS: Array<{ value: PaymentMethodOption; label: string }> = [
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
    .split(/\s+/)
    .map((part) => part[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export default function SalesAndOpsScreen() {
  const { token, user } = useAuth();
  const isAdmin = user?.role === USER_ROLES.ADMIN;
  const isDealer = user?.role === USER_ROLES.DEALER;

  const [tab, setTab] = useState<OpsTab>('sales');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [availableUnits, setAvailableUnits] = useState<PickableUnit[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(false);
  const [scannerFor, setScannerFor] = useState<'sale' | 'transfer' | null>(null);
  const [msg, setMsg] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);

  // Sale form (Step 1 Customer -> Step 2 Batteries -> Step 3 Discount/Tax%/Payment)
  const [customerMode, setCustomerMode] = useState<'existing' | 'new'>('existing');
  const [saleCustomerSearch, setSaleCustomerSearch] = useState('');
  const [saleCustomerId, setSaleCustomerId] = useState('');
  const [inlineCustName, setInlineCustName] = useState('');
  const [inlineCustPhone, setInlineCustPhone] = useState('');
  const [inlineCustVehicle, setInlineCustVehicle] = useState('');
  const [inlineCustAddress, setInlineCustAddress] = useState('');
  const [selectedSaleSerials, setSelectedSaleSerials] = useState<string[]>([]);
  const [saleDiscount, setSaleDiscount] = useState('0');
  const [saleTaxPercent, setSaleTaxPercent] = useState('0');
  const [salePaidAmount, setSalePaidAmount] = useState('');
  const [paidManuallyEdited, setPaidManuallyEdited] = useState(false);
  const [saleMethod, setSaleMethod] = useState<PaymentMethodOption>('CASH');
  const [salePaymentRef, setSalePaymentRef] = useState('');
  const [saleDate, setSaleDate] = useState(todayIsoDate);
  const [saleWarrantyMonths, setSaleWarrantyMonths] = useState('');
  const [warrantyManuallyEdited, setWarrantyManuallyEdited] = useState(false);
  const [activeInvoice, setActiveInvoice] = useState<InvoiceDetail | null>(null);

  // Customer Directory form
  const [custDirSearch, setCustDirSearch] = useState('');
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custVehicle, setCustVehicle] = useState('');
  const [custAddress, setCustAddress] = useState('');

  // Dealer & Transfer form
  const [dealerName, setDealerName] = useState('');
  const [dealerCode, setDealerCode] = useState('');
  const [dealerPhone, setDealerPhone] = useState('');
  const [transferDealerId, setTransferDealerId] = useState('');
  const [selectedTransferSerials, setSelectedTransferSerials] = useState<string[]>([]);

  // Purchase form
  const [purSupplierId, setPurSupplierId] = useState('');
  const [purProductId, setPurProductId] = useState('');
  const [purQty, setPurQty] = useState('2');
  const [purWarrantyMonths, setPurWarrantyMonths] = useState('36');
  const [purSerials, setPurSerials] = useState('');
  const [purPaid, setPurPaid] = useState('0');
  const [purMethod, setPurMethod] = useState<PaymentMethodOption>('BANK_TRANSFER');
  const [purPaymentRef, setPurPaymentRef] = useState('');
  const [purDate, setPurDate] = useState(todayIsoDate);

  // Payment form
  const [payDirection, setPayDirection] = useState<
    'CUSTOMER_PAYMENT' | 'DEALER_PAYMENT' | 'SUPPLIER_PAYMENT'
  >('CUSTOMER_PAYMENT');
  const [payTargetId, setPayTargetId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethodOption>('UPI');
  const [payReference, setPayReference] = useState('');
  const [payDate, setPayDate] = useState(todayIsoDate);
  const [payNotes, setPayNotes] = useState('');

  const loadOps = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const unitStatus = isDealer ? 'WITH_DEALER' : 'IN_SHOP_STOCK';
      const [custList, salesList, dealerList, payList, prodList, unitList] = await Promise.all([
        apiRequest<Customer[]>('/api/customers', { token }),
        apiRequest<Sale[]>('/api/sales', { token }),
        apiRequest<Dealer[]>('/api/dealers', { token }),
        apiRequest<Payment[]>('/api/payments', { token }),
        apiRequest<Product[]>('/api/products', { token }),
        apiRequest<PickableUnit[]>(`/api/units?status=${unitStatus}`, { token }),
      ]);
      setCustomers(custList);
      if (!saleCustomerId && custList.length > 0) setSaleCustomerId(custList[0].id);
      setSales(salesList);
      setDealers(dealerList);
      if (!transferDealerId && dealerList.length > 0) setTransferDealerId(dealerList[0].id);
      if (!payTargetId) {
        const unpaidSale = salesList.find((s) => Number(s.totalAmount) > Number(s.paidAmount));
        if (unpaidSale) {
          setPayDirection('CUSTOMER_PAYMENT');
          setPayTargetId(unpaidSale.id);
          setPayAmount(String(Number(unpaidSale.totalAmount) - Number(unpaidSale.paidAmount)));
        } else if (!isDealer && dealerList.length > 0) {
          setPayDirection('DEALER_PAYMENT');
          setPayTargetId(dealerList[0].id);
        }
      }
      setPayments(payList);
      setProducts(prodList);
      if (!purProductId && prodList.length > 0) {
        setPurProductId(prodList[0].id);
        setPurWarrantyMonths(String(prodList[0].warrantyMonths));
      }
      setAvailableUnits(unitList);

      if (!isDealer) {
        const [supList, purList] = await Promise.all([
          apiRequest<Supplier[]>('/api/suppliers', { token }),
          apiRequest<Purchase[]>('/api/purchases', { token }),
        ]);
        setSuppliers(supList);
        if (!purSupplierId && supList.length > 0) setPurSupplierId(supList[0].id);
        setPurchases(purList);
      }
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Failed to load operations',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [token, isDealer, saleCustomerId, transferDealerId, payTargetId, purProductId, purSupplierId]);

  useEffect(() => {
    void loadOps();
  }, [loadOps]);

  const saleSubtotal = useMemo(() => {
    return selectedSaleSerials.reduce((sum, serial) => {
      const unit = availableUnits.find((u) => u.serialNumber === serial);
      return sum + Number(unit?.product.retailPrice ?? 0);
    }, 0);
  }, [selectedSaleSerials, availableUnits]);

  const saleDiscountVal = Math.max(0, Number(saleDiscount || 0));
  const saleTaxable = Math.max(0, saleSubtotal - saleDiscountVal);
  const saleTaxPercentVal = Math.min(100, Math.max(0, Number(saleTaxPercent || 0)));
  const saleTaxAmount = Number(((saleTaxable * saleTaxPercentVal) / 100).toFixed(2));
  const saleNetTotal = Number((saleTaxable + saleTaxAmount).toFixed(2));

  useEffect(() => {
    if (!paidManuallyEdited) {
      setSalePaidAmount(saleNetTotal > 0 ? String(saleNetTotal) : '');
    }
  }, [saleNetTotal, paidManuallyEdited]);

  const defaultSelectedWarrantyMonths = useMemo(() => {
    if (selectedSaleSerials.length === 0) return '';
    const firstUnit = availableUnits.find((u) => u.serialNumber === selectedSaleSerials[0]);
    if (!firstUnit) return '';
    return String(firstUnit.warrantyMonths ?? firstUnit.product.warrantyMonths);
  }, [selectedSaleSerials, availableUnits]);

  useEffect(() => {
    if (!warrantyManuallyEdited) {
      setSaleWarrantyMonths(defaultSelectedWarrantyMonths);
    }
  }, [defaultSelectedWarrantyMonths, warrantyManuallyEdited]);

  const unpaidSales = useMemo(
    () => sales.filter((s) => Number(s.totalAmount) - Number(s.paidAmount) > 0.01),
    [sales],
  );

  const filteredSaleCustomers = useMemo(() => {
    const q = saleCustomerSearch.trim().toLowerCase();
    if (!q) return customers.slice(0, 8);
    return customers.filter(
      (c) =>
        c.fullName.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.vehicleNumber ?? '').toLowerCase().includes(q),
    );
  }, [customers, saleCustomerSearch]);

  const filteredDirectoryCustomers = useMemo(() => {
    const q = custDirSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.fullName.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.vehicleNumber ?? '').toLowerCase().includes(q),
    );
  }, [customers, custDirSearch]);

  const selectedCustomerObj = customers.find((c) => c.id === saleCustomerId);

  function toggleSerial(list: string[], setList: (next: string[]) => void, serial: string) {
    setList(list.includes(serial) ? list.filter((s) => s !== serial) : [...list, serial]);
  }

  function handleGenerateSerials() {
    const product = products.find((p) => p.id === purProductId);
    const prefix = (product?.sku || 'BPRO').replace(/[^A-Za-z0-9]/g, '').slice(0, 5).toUpperCase();
    const count = Math.min(20, Math.max(1, Number(purQty || 1)));
    const stamp = Math.floor(1000 + Math.random() * 8999);
    const list = Array.from({ length: count }, (_, idx) => `${prefix}-${stamp}-${idx + 1}`);
    setPurSerials(list.join(', '));
  }

  async function handleCreateSale() {
    if (!token) return;
    if (selectedSaleSerials.length === 0) {
      setMsg({
        text: 'Select at least one battery in Step 2 (or scan QR) to generate the bill.',
        tone: 'error',
      });
      return;
    }
    if (customerMode === 'new' && (!inlineCustName.trim() || !inlineCustPhone.trim())) {
      setMsg({
        text: 'Enter customer Full Name and Phone Number in Step 1.',
        tone: 'error',
      });
      return;
    }
    try {
      const created = await apiRequest<Sale>('/api/sales', {
        method: 'POST',
        token,
        body: {
          customerId: customerMode === 'existing' ? saleCustomerId : undefined,
          customer:
            customerMode === 'new'
              ? {
                  fullName: inlineCustName.trim(),
                  phone: inlineCustPhone.trim(),
                  vehicleNumber: inlineCustVehicle.trim() || undefined,
                  address: inlineCustAddress.trim() || undefined,
                }
              : undefined,
          serialNumbers: selectedSaleSerials,
          discount: saleDiscountVal,
          taxPercent: saleTaxPercentVal,
          paidAmount: salePaidAmount.trim() ? Number(salePaidAmount.trim()) : undefined,
          paymentMethod: saleMethod,
          paymentReference: salePaymentRef.trim() || undefined,
          soldAt: saleDate.trim() ? new Date(`${saleDate.trim()}T12:00:00`).toISOString() : undefined,
          warrantyMonths:
            isAdmin && saleWarrantyMonths.trim() ? Number(saleWarrantyMonths.trim()) : undefined,
        },
      });
      setSelectedSaleSerials([]);
      setSaleDiscount('0');
      setSaleTaxPercent('0');
      setSalePaidAmount('');
      setPaidManuallyEdited(false);
      setSalePaymentRef('');
      setSaleWarrantyMonths('');
      setWarrantyManuallyEdited(false);
      setInlineCustName('');
      setInlineCustPhone('');
      setInlineCustVehicle('');
      setInlineCustAddress('');
      setCustomerMode('existing');
      if (created.customer?.id) {
        setSaleCustomerId(created.customer.id);
      }
      setMsg({
        text: `Bill ${created.invoiceNumber} saved for ${created.customer.fullName} (${created.paymentMethod ?? saleMethod} • ${formatDate(created.soldAt)}) & warranty activated!`,
        tone: 'success',
      });
      await loadOps();
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Failed to record sale',
        tone: 'error',
      });
    }
  }

  async function handleCreateCustomer() {
    if (!token) return;
    try {
      const created = await apiRequest<Customer>('/api/customers', {
        method: 'POST',
        token,
        body: {
          fullName: custName,
          phone: custPhone,
          vehicleNumber: custVehicle,
          address: custAddress,
        },
      });
      setCustName('');
      setCustPhone('');
      setCustVehicle('');
      setCustAddress('');
      setSaleCustomerId(created.id);
      setMsg({
        text: `Customer "${created.fullName}" stored in directory.`,
        tone: 'success',
      });
      await loadOps();
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Failed to create customer',
        tone: 'error',
      });
    }
  }

  async function handleCreateDealer() {
    if (!token) return;
    try {
      await apiRequest('/api/dealers', {
        method: 'POST',
        token,
        body: { name: dealerName, code: dealerCode, phone: dealerPhone },
      });
      setDealerName('');
      setDealerCode('');
      setDealerPhone('');
      setMsg({ text: 'Dealer created.', tone: 'success' });
      await loadOps();
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Failed to create dealer',
        tone: 'error',
      });
    }
  }

  async function handleTransferStock() {
    if (!token || !transferDealerId) return;
    if (selectedTransferSerials.length === 0) {
      setMsg({ text: 'Select at least one shop battery to transfer.', tone: 'error' });
      return;
    }
    try {
      await apiRequest(`/api/dealers/${transferDealerId}/transfers`, {
        method: 'POST',
        token,
        body: { serialNumbers: selectedTransferSerials },
      });
      setSelectedTransferSerials([]);
      setMsg({
        text: 'Stock transferred to dealer (warranty stays inactive until retail sale).',
        tone: 'success',
      });
      await loadOps();
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Failed to transfer stock',
        tone: 'error',
      });
    }
  }

  async function handleCreatePurchase() {
    if (!token) return;
    const serialNumbers = purSerials
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await apiRequest('/api/purchases', {
        method: 'POST',
        token,
        body: {
          supplierId: purSupplierId,
          paidAmount: Number(purPaid || 0),
          paymentMethod: purMethod,
          paymentReference: purPaymentRef.trim() || undefined,
          purchasedAt: purDate.trim() ? new Date(`${purDate.trim()}T12:00:00`).toISOString() : undefined,
          warrantyMonths: Number(purWarrantyMonths),
          items: [
            {
              productId: purProductId,
              serialNumbers,
              warrantyMonths: Number(purWarrantyMonths),
            },
          ],
        },
      });
      setPurSerials('');
      setPurPaymentRef('');
      setMsg({
        text: `Purchase recorded (${purMethod} on ${purDate}) with ${purWarrantyMonths}-month warranty limit & permanent QR units.`,
        tone: 'success',
      });
      await loadOps();
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Failed to record purchase',
        tone: 'error',
      });
    }
  }

  async function handleOpenInvoice(saleOrInvoiceId: string) {
    if (!token) return;
    try {
      const detail = await apiRequest<InvoiceDetail>(`/api/invoices/${saleOrInvoiceId}`, { token });
      setActiveInvoice(detail);
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Unable to load invoice bill',
        tone: 'error',
      });
    }
  }

  async function handleRecordPayment() {
    if (!token) return;
    if (!payTargetId) {
      setMsg({ text: 'Select an unpaid bill, dealer, or supplier first.', tone: 'error' });
      return;
    }
    try {
      await apiRequest('/api/payments', {
        method: 'POST',
        token,
        body: {
          direction: payDirection,
          amount: Number(payAmount),
          method: payMethod,
          referenceNo: payReference.trim() || undefined,
          notes: payNotes.trim() || undefined,
          paidAt: payDate.trim() ? new Date(`${payDate.trim()}T12:00:00`).toISOString() : undefined,
          saleId: payDirection === 'CUSTOMER_PAYMENT' ? payTargetId : undefined,
          dealerId: payDirection === 'DEALER_PAYMENT' ? payTargetId : undefined,
          supplierId: payDirection === 'SUPPLIER_PAYMENT' ? payTargetId : undefined,
        },
      });
      setPayAmount('');
      setPayReference('');
      setPayNotes('');
      setMsg({ text: 'Payment recorded and balance updated.', tone: 'success' });
      await loadOps();
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Failed to record payment',
        tone: 'error',
      });
    }
  }

  const tabOptions: Array<{ value: OpsTab; label: string }> = isDealer
    ? [
        { value: 'sales', label: 'Billing & Sales' },
        { value: 'customers', label: `Customers (${customers.length})` },
        { value: 'payments', label: 'Payments' },
      ]
    : [
        { value: 'sales', label: 'Billing & Sales' },
        { value: 'customers', label: `Customers (${customers.length})` },
        { value: 'dealers', label: 'Dealers & Transfers' },
        { value: 'purchases', label: 'Purchases' },
        { value: 'payments', label: 'Payments' },
      ];

  return (
    <ErpScreen refreshing={loading} onRefresh={() => void loadOps()}>
      <SegmentedBar value={tab} onChange={setTab} options={tabOptions} />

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
        </View>
      ) : null}

      {tab === 'sales' ? (
        <>
          <ErpCard
            title={isDealer ? 'Create Dealer Retail Bill' : 'Create Shop Retail Bill'}
            subtitle="Follow the 3 simple steps below — enter Bill Date when making the bill"
            icon="receipt-outline"
            rightSlot={<StatusPill label={`Bill Date: ${saleDate || todayIsoDate()}`} tone="info" />}
          >
            {/* STEP 1: CUSTOMER ENTRY */}
            <View style={styles.stepBox}>
              <View style={styles.stepHeader}>
                <View style={styles.stepBadge}>
                  <Text style={styles.stepBadgeText}>1</Text>
                </View>
                <Text style={styles.stepTitle}>Customer Entry</Text>
              </View>

              <SegmentedBar
                value={customerMode}
                onChange={setCustomerMode}
                options={[
                  { value: 'existing', label: 'Select Saved Customer' },
                  { value: 'new', label: '+ New Customer Entry' },
                ]}
              />

              {customerMode === 'existing' ? (
                <View style={{ gap: 8 }}>
                  <ErpInput
                    label="Quick Search Customer"
                    value={saleCustomerSearch}
                    onChangeText={setSaleCustomerSearch}
                    placeholder="Type name, phone, or vehicle no..."
                  />
                  <View style={styles.customerChipGrid}>
                    {filteredSaleCustomers.map((c) => {
                      const active = c.id === saleCustomerId;
                      return (
                        <Pressable
                          key={c.id}
                          onPress={() => setSaleCustomerId(c.id)}
                          style={[styles.customerChip, active && styles.customerChipActive]}
                        >
                          <Text style={[styles.chipName, active && styles.textWhite]} numberOfLines={1}>
                            {c.fullName}
                          </Text>
                          <Text style={[styles.chipSub, active && styles.textIce]} numberOfLines={1}>
                            {c.phone}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  {selectedCustomerObj ? (
                    <View style={styles.selectedPill}>
                      <Ionicons name="person" size={14} color={ErpColors.primaryDark} />
                      <Text style={styles.selectedText}>
                        Billing to: {selectedCustomerObj.fullName} ({selectedCustomerObj.phone})
                        {selectedCustomerObj.vehicleNumber
                          ? ` • ${selectedCustomerObj.vehicleNumber}`
                          : ''}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : (
                <View style={{ gap: 10 }}>
                  <View style={styles.twoCol}>
                    <View style={{ flex: 1, minWidth: 160 }}>
                      <ErpInput
                        label="Customer Full Name *"
                        value={inlineCustName}
                        onChangeText={setInlineCustName}
                        placeholder="Rajesh Verma"
                      />
                    </View>
                    <View style={{ flex: 1, minWidth: 160 }}>
                      <ErpInput
                        label="Phone Number *"
                        value={inlineCustPhone}
                        onChangeText={setInlineCustPhone}
                        placeholder="+91-9876543210"
                      />
                    </View>
                  </View>
                  <View style={styles.twoCol}>
                    <View style={{ flex: 1, minWidth: 160 }}>
                      <ErpInput
                        label="Vehicle Number"
                        value={inlineCustVehicle}
                        onChangeText={setInlineCustVehicle}
                        placeholder="MH-12-AB-1234"
                      />
                    </View>
                    <View style={{ flex: 1, minWidth: 160 }}>
                      <ErpInput
                        label="Address (optional)"
                        value={inlineCustAddress}
                        onChangeText={setInlineCustAddress}
                        placeholder="City / Street"
                      />
                    </View>
                  </View>
                  <Text style={styles.hintNote}>
                    New customer is automatically stored in Customer Directory when bill is saved.
                  </Text>
                </View>
              )}
            </View>

            {/* STEP 2: SELECT BATTERIES */}
            <View style={styles.stepBox}>
              <View style={styles.stepHeader}>
                <View style={styles.stepBadge}>
                  <Text style={styles.stepBadgeText}>2</Text>
                </View>
                <Text style={styles.stepTitle}>Select Batteries (Auto Calculates Price)</Text>
              </View>
              <SerialPicker
                units={availableUnits}
                selectedSerials={selectedSaleSerials}
                onToggleSerial={(sn) => toggleSerial(selectedSaleSerials, setSelectedSaleSerials, sn)}
                onScanPress={() => setScannerFor('sale')}
                priceMode="retail"
                emptyMessage={
                  isDealer
                    ? 'No units available in your dealer stock.'
                    : 'No units currently in shop stock.'
                }
              />
            </View>

            {/* STEP 3: DISCOUNT, TAX %, PAYMENT & FINAL PAY */}
            <View style={styles.stepBox}>
              <View style={styles.stepHeader}>
                <View style={styles.stepBadge}>
                  <Text style={styles.stepBadgeText}>3</Text>
                </View>
                <Text style={styles.stepTitle}>Discount, Tax (%) & Payment</Text>
              </View>

              <View style={styles.billSummary}>
                <View style={styles.billRow}>
                  <Text style={styles.sub}>Selected Batteries ({selectedSaleSerials.length})</Text>
                  <Text style={styles.rowTitle}>{formatCurrency(saleSubtotal)}</Text>
                </View>
                <View style={styles.billRow}>
                  <Text style={styles.sub}>Owner Discount</Text>
                  <Text style={styles.rowTitle}>-{formatCurrency(saleDiscountVal)}</Text>
                </View>
                <View style={styles.billRow}>
                  <Text style={styles.sub}>Tax / GST ({saleTaxPercentVal}%)</Text>
                  <Text style={styles.rowTitle}>+{formatCurrency(saleTaxAmount)}</Text>
                </View>
                <View style={styles.billDivider} />
                <View style={styles.billRow}>
                  <Text style={styles.billTotalLabel}>Final Pay</Text>
                  <Text style={styles.billTotalVal}>{formatCurrency(saleNetTotal)}</Text>
                </View>
              </View>

              <Text style={styles.fieldGroupLbl}>Tax / GST Percentage (%)</Text>
              <SegmentedBar
                value={saleTaxPercent}
                onChange={setSaleTaxPercent}
                options={[
                  { value: '0', label: '0%' },
                  { value: '5', label: '5%' },
                  { value: '12', label: '12%' },
                  { value: '18', label: '18%' },
                  { value: '28', label: '28%' },
                ]}
              />

              <View style={styles.twoCol}>
                <View style={{ flex: 1, minWidth: 140 }}>
                  <ErpInput
                    label="Bill Date (YYYY-MM-DD)"
                    value={saleDate}
                    onChangeText={setSaleDate}
                    placeholder={todayIsoDate()}
                  />
                </View>
                <View style={{ flex: 1, minWidth: 140 }}>
                  <ErpInput
                    label="Owner Discount ₹"
                    value={saleDiscount}
                    onChangeText={setSaleDiscount}
                    keyboardType="numeric"
                  />
                </View>
                <View style={{ flex: 1, minWidth: 140 }}>
                  <ErpInput
                    label="Custom Tax (%)"
                    value={saleTaxPercent}
                    onChangeText={setSaleTaxPercent}
                    keyboardType="numeric"
                  />
                </View>
              </View>

              <Text style={styles.fieldGroupLbl}>Payment Method</Text>
              <SegmentedBar
                value={saleMethod}
                onChange={setSaleMethod}
                options={PAYMENT_METHOD_OPTIONS}
              />

              <View style={styles.twoCol}>
                <View style={{ flex: 1, minWidth: 160 }}>
                  <ErpInput
                    label="Paid Amount ₹ (auto = Final Pay)"
                    value={salePaidAmount}
                    onChangeText={(val) => {
                      setPaidManuallyEdited(true);
                      setSalePaidAmount(val);
                    }}
                    keyboardType="numeric"
                    placeholder={String(saleNetTotal)}
                  />
                </View>
                <View style={{ flex: 1, minWidth: 160 }}>
                  <ErpInput
                    label="Payment Ref / UPI ID"
                    value={salePaymentRef}
                    onChangeText={setSalePaymentRef}
                    placeholder="UPI / Txn Ref"
                  />
                </View>
              </View>

              {paidManuallyEdited ? (
                <ErpButton
                  title={`Reset Paid Amount to Final Pay (${formatCurrency(saleNetTotal)})`}
                  variant="outline"
                  style={styles.miniBtn}
                  onPress={() => {
                    setPaidManuallyEdited(false);
                    setSalePaidAmount(saleNetTotal > 0 ? String(saleNetTotal) : '');
                  }}
                />
              ) : null}

              {isAdmin ? (
                <View style={{ gap: 8 }}>
                  <View style={styles.twoCol}>
                    <View style={{ flex: 1, minWidth: 180 }}>
                      <ErpInput
                        label="Warranty Time Limit (in Months — enter number)"
                        value={saleWarrantyMonths}
                        onChangeText={(val) => {
                          setWarrantyManuallyEdited(true);
                          setSaleWarrantyMonths(val.replace(/[^0-9]/g, ''));
                        }}
                        keyboardType="numeric"
                        placeholder="e.g. 24 or 36 or 48"
                      />
                    </View>
                    <View style={{ justifyContent: 'flex-end', paddingBottom: 4 }}>
                      <StatusPill
                        label={`${saleWarrantyMonths || '0'} Months`}
                        tone="info"
                      />
                    </View>
                  </View>
                  <SegmentedBar
                    value={saleWarrantyMonths || '36'}
                    onChange={(m) => {
                      setWarrantyManuallyEdited(true);
                      setSaleWarrantyMonths(m);
                    }}
                    options={[
                      { value: '12', label: '12 Months' },
                      { value: '18', label: '18 Months' },
                      { value: '24', label: '24 Months' },
                      { value: '36', label: '36 Months' },
                      { value: '48', label: '48 Months' },
                      { value: '60', label: '60 Months' },
                    ]}
                  />
                </View>
              ) : selectedSaleSerials.length > 0 ? (
                <View style={styles.selectedPill}>
                  <Ionicons name="shield-checkmark-outline" size={15} color={ErpColors.primaryDark} />
                  <Text style={styles.selectedText}>
                    Battery Warranty: {defaultSelectedWarrantyMonths || '—'} Months (starts on Bill Date)
                  </Text>
                </View>
              ) : null}
            </View>

            <ErpButton
              title={
                saleNetTotal > 0
                  ? `Generate Bill & Activate Warranty (${formatCurrency(saleNetTotal)})`
                  : 'Generate Bill & Activate Warranty'
              }
              icon="checkmark-circle-outline"
              onPress={() => void handleCreateSale()}
            />
          </ErpCard>

          <ErpCard
            title={`Saved Bills & Invoices (${sales.length})`}
            subtitle="Tap Bill to view or print • Tap Pay Due to collect balance"
            icon="document-text-outline"
          >
            {sales.map((s) => {
              const due = Math.max(0, Number(s.totalAmount) - Number(s.paidAmount));
              return (
                <View key={s.id} style={styles.rowCard}>
                  <View style={{ flex: 1, gap: 3 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <Text style={styles.rowTitle}>{s.invoiceNumber}</Text>
                      <StatusPill
                        label={s.paymentStatus}
                        tone={s.paymentStatus === 'PAID' ? 'success' : 'warning'}
                      />
                    </View>
                    <Text style={styles.sub}>
                      {s.customer.fullName} ({s.customer.phone}) • {formatDate(s.soldAt)}
                    </Text>
                    <Text style={styles.sub}>
                      {s.paymentMethod ?? 'CASH'} • Paid {formatCurrency(s.paidAmount)} /{' '}
                      {formatCurrency(s.totalAmount)}
                      {due > 0 ? ` • Due ${formatCurrency(due)}` : ''}
                      {s.paymentReference ? ` • Ref: ${s.paymentReference}` : ''}
                    </Text>
                    {s.warranties.length > 0 ? (
                      <Text style={styles.warrantyTag}>
                        Warranty: {s.warranties.map((w) => `${w.warrantyNumber} (${w.durationMonths ?? ''} Months)`).join(', ')}
                      </Text>
                    ) : null}
                  </View>

                  <View style={{ alignItems: 'flex-end', gap: 6 }}>
                    <Text style={styles.amount}>{formatCurrency(s.totalAmount)}</Text>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <ErpButton
                        title="Bill"
                        icon="document-text-outline"
                        variant="secondary"
                        style={styles.miniBtn}
                        onPress={() => void handleOpenInvoice(s.id)}
                      />
                      {due > 0 ? (
                        <ErpButton
                          title="Pay Due"
                          variant="primary"
                          style={styles.miniBtn}
                          onPress={() => {
                            setPayDirection('CUSTOMER_PAYMENT');
                            setPayTargetId(s.id);
                            setPayAmount(String(due));
                            setTab('payments');
                          }}
                        />
                      ) : null}
                    </View>
                  </View>
                </View>
              );
            })}
          </ErpCard>
        </>
      ) : null}

      {tab === 'customers' ? (
        <>
          <ErpCard
            title="Add / Update Customer Entry"
            subtitle="Customers saved during billing also appear here automatically"
            icon="person-add-outline"
          >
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
            <View style={styles.twoCol}>
              <View style={{ flex: 1, minWidth: 160 }}>
                <ErpInput
                  label="Vehicle Number"
                  value={custVehicle}
                  onChangeText={setCustVehicle}
                  placeholder="MH-12-CD-1122"
                />
              </View>
              <View style={{ flex: 1, minWidth: 160 }}>
                <ErpInput
                  label="Address"
                  value={custAddress}
                  onChangeText={setCustAddress}
                  placeholder="City / Street"
                />
              </View>
            </View>
            <ErpButton
              title="Store Customer Entry"
              icon="checkmark-outline"
              onPress={() => void handleCreateCustomer()}
            />
          </ErpCard>

          <ErpCard
            title={`Customer Directory (${filteredDirectoryCustomers.length})`}
            subtitle="Tap New Bill on any customer to start billing immediately"
            icon="people-outline"
          >
            <ErpInput
              label="Search Directory"
              value={custDirSearch}
              onChangeText={setCustDirSearch}
              placeholder="Search name, phone, or vehicle number..."
            />
            {filteredDirectoryCustomers.map((c) => (
              <View key={c.id} style={styles.rowCard}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{getInitials(c.fullName)}</Text>
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.rowTitle}>{c.fullName}</Text>
                  <Text style={styles.sub}>
                    {c.phone}
                    {c.vehicleNumber ? ` • ${c.vehicleNumber}` : ''}
                  </Text>
                  {c.address ? <Text style={styles.sub}>{c.address}</Text> : null}
                  {c._count ? (
                    <Text style={styles.warrantyTag}>
                      {c._count.sales} bills • {c._count.warranties} warranties
                    </Text>
                  ) : null}
                </View>
                <ErpButton
                  title="New Bill"
                  icon="add-circle-outline"
                  variant="secondary"
                  style={styles.miniBtn}
                  onPress={() => {
                    setCustomerMode('existing');
                    setSaleCustomerId(c.id);
                    setTab('sales');
                  }}
                />
              </View>
            ))}
          </ErpCard>
        </>
      ) : null}

      {tab === 'dealers' && !isDealer ? (
        <>
          <ErpCard
            title="Transfer Shop Stock to Dealer"
            subtitle="Dealer transfers NEVER start warranty"
            icon="swap-horizontal-outline"
          >
            <SegmentedBar
              value={transferDealerId}
              onChange={setTransferDealerId}
              options={dealers.map((d) => ({ value: d.id, label: d.name }))}
            />

            <SerialPicker
              units={availableUnits}
              selectedSerials={selectedTransferSerials}
              onToggleSerial={(sn) =>
                toggleSerial(selectedTransferSerials, setSelectedTransferSerials, sn)
              }
              onScanPress={() => setScannerFor('transfer')}
              priceMode="wholesale"
              emptyMessage="No shop units available for dealer transfer."
            />

            <ErpButton
              title="Transfer Selected Units to Dealer"
              icon="send-outline"
              onPress={() => void handleTransferStock()}
            />
          </ErpCard>

          {isAdmin ? (
            <ErpCard title="Add New Dealer" icon="storefront-outline">
              <ErpInput label="Dealer Name" value={dealerName} onChangeText={setDealerName} />
              <ErpInput label="Dealer Code" value={dealerCode} onChangeText={setDealerCode} placeholder="DLR-WEST" />
              <ErpInput label="Phone" value={dealerPhone} onChangeText={setDealerPhone} />
              <ErpButton title="Create Dealer" variant="secondary" onPress={() => void handleCreateDealer()} />
            </ErpCard>
          ) : null}

          <ErpCard title={`Dealers (${dealers.length})`} icon="business-outline">
            {dealers.map((d) => (
              <View key={d.id} style={styles.rowCard}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>
                    {d.name} ({d.code})
                  </Text>
                  <Text style={styles.sub}>{d.phone}</Text>
                </View>
                <StatusPill
                  label={`Due ${formatCurrency(d.outstandingBalance)}`}
                  tone={Number(d.outstandingBalance) > 0 ? 'warning' : 'success'}
                />
              </View>
            ))}
          </ErpCard>
        </>
      ) : null}

      {tab === 'purchases' && !isDealer ? (
        <>
          {isAdmin ? (
            <ErpCard
              title="Record Stock Purchase"
              subtitle="Creates unique serial units, permanent QR codes, and owner warranty limit"
              icon="cube-outline"
            >
              <Text style={styles.fieldGroupLbl}>Supplier</Text>
              <SegmentedBar
                value={purSupplierId}
                onChange={setPurSupplierId}
                options={suppliers.map((s) => ({ value: s.id, label: s.name }))}
              />
              <Text style={styles.fieldGroupLbl}>Battery Model</Text>
              <SegmentedBar
                value={purProductId}
                onChange={(nextId) => {
                  setPurProductId(nextId);
                  const found = products.find((p) => p.id === nextId);
                  if (found) setPurWarrantyMonths(String(found.warrantyMonths));
                }}
                options={products.map((p) => ({ value: p.id, label: p.name }))}
              />
              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <ErpInput label="Quantity" value={purQty} onChangeText={setPurQty} keyboardType="numeric" />
                </View>
                <View style={{ flex: 1 }}>
                  <ErpInput
                    label="Warranty Limit (Months)"
                    value={purWarrantyMonths}
                    onChangeText={setPurWarrantyMonths}
                    keyboardType="numeric"
                    placeholder="e.g. 36 or 48"
                  />
                </View>
              </View>
              <ErpButton
                title="Auto-Generate Serials"
                icon="sparkles-outline"
                variant="secondary"
                onPress={handleGenerateSerials}
              />
              <ErpInput
                label="Unique Serial Numbers (comma separated)"
                value={purSerials}
                onChangeText={setPurSerials}
                autoCapitalize="characters"
                placeholder="EXD55-2026-010, EXD55-2026-011"
              />
              <Text style={styles.fieldGroupLbl}>Payment Method</Text>
              <SegmentedBar
                value={purMethod}
                onChange={setPurMethod}
                options={PAYMENT_METHOD_OPTIONS}
              />
              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <ErpInput label="Paid Amount ₹" value={purPaid} onChangeText={setPurPaid} keyboardType="numeric" />
                </View>
                <View style={{ flex: 1 }}>
                  <ErpInput label="Record Date (YYYY-MM-DD)" value={purDate} onChangeText={setPurDate} />
                </View>
              </View>
              <ErpInput label="Payment Reference (optional)" value={purPaymentRef} onChangeText={setPurPaymentRef} placeholder="RTGS / UTR / Invoice Ref" />
              <ErpButton title="Record Purchase & Add Stock" icon="checkmark-outline" onPress={() => void handleCreatePurchase()} />
            </ErpCard>
          ) : null}

          <ErpCard title={`Purchase History (${purchases.length})`} icon="document-text-outline">
            {purchases.map((p) => (
              <View key={p.id} style={styles.rowCard}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.rowTitle}>{p.purchaseNumber}</Text>
                  <Text style={styles.sub}>
                    {p.supplier.name} • {formatDate(p.purchasedAt)}
                  </Text>
                  <Text style={styles.sub}>
                    Paid {formatCurrency(p.paidAmount)} via {p.paymentMethod ?? 'BANK_TRANSFER'}
                    {p.paymentReference ? ` • Ref: ${p.paymentReference}` : ''}
                  </Text>
                </View>
                <Text style={styles.amount}>{formatCurrency(p.totalAmount)}</Text>
              </View>
            ))}
          </ErpCard>
        </>
      ) : null}

      {tab === 'payments' ? (
        <>
          <View style={styles.twoCol}>
            <KpiTile
              label="Total Recorded Payments"
              value={formatCurrency(payments.reduce((sum, p) => sum + Number(p.amount), 0))}
              hint={`${payments.length} transactions`}
              icon="cash-outline"
              tone="emerald"
            />
            <KpiTile
              label="Unpaid Customer Bills"
              value={unpaidSales.length}
              hint={formatCurrency(
                unpaidSales.reduce(
                  (sum, s) => sum + Math.max(0, Number(s.totalAmount) - Number(s.paidAmount)),
                  0,
                ),
              )}
              icon="receipt-outline"
              tone="amber"
            />
          </View>

          <ErpCard
            title="Record Payment"
            subtitle="Collect customer dues, dealer settlements, or supplier payments"
            icon="wallet-outline"
          >
            <SegmentedBar
              value={payDirection}
              onChange={(next) => {
                setPayDirection(next);
                if (next === 'CUSTOMER_PAYMENT') {
                  const first = unpaidSales[0];
                  setPayTargetId(first?.id ?? '');
                  setPayAmount(
                    first ? String(Math.max(0, Number(first.totalAmount) - Number(first.paidAmount))) : '',
                  );
                } else if (next === 'DEALER_PAYMENT') {
                  const first = dealers[0];
                  setPayTargetId(first?.id ?? '');
                  setPayAmount(first ? String(first.outstandingBalance) : '');
                } else {
                  const first = suppliers[0];
                  setPayTargetId(first?.id ?? '');
                  setPayAmount(first ? String(first.outstandingPayable) : '');
                }
              }}
              options={
                isDealer
                  ? [{ value: 'CUSTOMER_PAYMENT', label: 'Customer Bill Due' }]
                  : [
                      { value: 'CUSTOMER_PAYMENT', label: 'Customer Bill Due' },
                      { value: 'DEALER_PAYMENT', label: 'Dealer Payment' },
                      { value: 'SUPPLIER_PAYMENT', label: 'Supplier Payment' },
                    ]
              }
            />

            {payDirection === 'CUSTOMER_PAYMENT' && unpaidSales.length === 0 ? (
              <Text style={styles.sub}>All customer bills are paid in full.</Text>
            ) : (
              <SegmentedBar
                value={payTargetId}
                onChange={(nextId) => {
                  setPayTargetId(nextId);
                  if (payDirection === 'CUSTOMER_PAYMENT') {
                    const s = unpaidSales.find((item) => item.id === nextId);
                    if (s) setPayAmount(String(Math.max(0, Number(s.totalAmount) - Number(s.paidAmount))));
                  } else if (payDirection === 'DEALER_PAYMENT') {
                    const d = dealers.find((item) => item.id === nextId);
                    if (d) setPayAmount(String(d.outstandingBalance));
                  } else {
                    const sup = suppliers.find((item) => item.id === nextId);
                    if (sup) setPayAmount(String(sup.outstandingPayable));
                  }
                }}
                options={
                  payDirection === 'CUSTOMER_PAYMENT'
                    ? unpaidSales.map((s) => ({
                        value: s.id,
                        label: `${s.invoiceNumber} (${formatCurrency(Math.max(0, Number(s.totalAmount) - Number(s.paidAmount)))})`,
                      }))
                    : payDirection === 'DEALER_PAYMENT'
                      ? dealers.map((d) => ({
                          value: d.id,
                          label: `${d.name} (${formatCurrency(d.outstandingBalance)})`,
                        }))
                      : suppliers.map((s) => ({
                          value: s.id,
                          label: `${s.name} (${formatCurrency(s.outstandingPayable)})`,
                        }))
                }
              />
            )}

            <Text style={styles.fieldGroupLbl}>Payment Method</Text>
            <SegmentedBar
              value={payMethod}
              onChange={setPayMethod}
              options={PAYMENT_METHOD_OPTIONS}
            />

            <View style={styles.twoCol}>
              <View style={{ flex: 1 }}>
                <ErpInput label="Amount ₹" value={payAmount} onChangeText={setPayAmount} keyboardType="numeric" />
              </View>
              <View style={{ flex: 1 }}>
                <ErpInput label="Payment Date (YYYY-MM-DD)" value={payDate} onChangeText={setPayDate} />
              </View>
            </View>

            <View style={styles.twoCol}>
              <View style={{ flex: 1 }}>
                <ErpInput label="Reference / UPI / UTR" value={payReference} onChangeText={setPayReference} placeholder="Txn reference" />
              </View>
              <View style={{ flex: 1 }}>
                <ErpInput label="Notes (optional)" value={payNotes} onChangeText={setPayNotes} placeholder="Settlement note" />
              </View>
            </View>

            <ErpButton title="Record Payment" icon="checkmark-outline" onPress={() => void handleRecordPayment()} />
          </ErpCard>

          <ErpCard title={`Payment Ledger (${payments.length})`} icon="cash-outline">
            {payments.map((p) => (
              <View key={p.id} style={styles.rowCard}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.rowTitle}>
                    {p.paymentNumber} • {p.direction}
                  </Text>
                  <Text style={styles.sub}>
                    {p.method} • {formatDate(p.paidAt)}
                    {p.referenceNo ? ` • Ref: ${p.referenceNo}` : ''}
                    {p.dealer ? ` • ${p.dealer.name}` : ''}
                    {p.supplier ? ` • ${p.supplier.name}` : ''}
                    {p.sale ? ` • ${p.sale.invoiceNumber}` : ''}
                  </Text>
                </View>
                <Text style={styles.amount}>{formatCurrency(p.amount)}</Text>
              </View>
            ))}
          </ErpCard>
        </>
      ) : null}

      <InvoiceModal
        invoice={activeInvoice}
        onClose={() => setActiveInvoice(null)}
        onCollectDue={(saleId, remaining) => {
          setActiveInvoice(null);
          setPayDirection('CUSTOMER_PAYMENT');
          setPayTargetId(saleId);
          setPayAmount(String(remaining));
          setTab('payments');
        }}
      />

      <QrScannerModal
        visible={scannerFor !== null}
        title="Scan Battery QR to Select"
        onClose={() => setScannerFor(null)}
        onScanned={(code) => {
          const match = availableUnits.find(
            (u) =>
              u.serialNumber.toUpperCase() === code.toUpperCase() ||
              u.qrCodeId.toUpperCase() === code.toUpperCase(),
          );
          if (!match) {
            setMsg({
              text: `Unit "${code}" is not currently available in your stock.`,
              tone: 'error',
            });
            return;
          }
          if (scannerFor === 'sale') {
            if (!selectedSaleSerials.includes(match.serialNumber)) {
              setSelectedSaleSerials((prev) => [...prev, match.serialNumber]);
            }
          } else if (scannerFor === 'transfer') {
            if (!selectedTransferSerials.includes(match.serialNumber)) {
              setSelectedTransferSerials((prev) => [...prev, match.serialNumber]);
            }
          }
        }}
      />
    </ErpScreen>
  );
}

const styles = StyleSheet.create({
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
  alertText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
  },
  stepBox: {
    backgroundColor: ErpColors.surfaceMuted,
    borderWidth: 1,
    borderColor: ErpColors.border,
    borderRadius: 16,
    padding: 14,
    gap: 12,
  },
  stepHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepBadge: {
    width: 26,
    height: 26,
    borderRadius: 999,
    backgroundColor: ErpColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBadgeText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  stepTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: ErpColors.textPrimary,
  },
  customerChipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  customerChip: {
    minWidth: 150,
    flexGrow: 1,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: ErpColors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 2,
  },
  customerChipActive: {
    backgroundColor: ErpColors.primary,
    borderColor: ErpColors.primaryDark,
  },
  chipName: {
    fontSize: 13,
    fontWeight: '700',
    color: ErpColors.textPrimary,
  },
  chipSub: {
    fontSize: 11,
    color: ErpColors.textMuted,
  },
  textWhite: { color: '#FFFFFF' },
  textIce: { color: '#DBEAFE' },
  selectedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: ErpColors.primarySoft,
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  selectedText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: ErpColors.primaryDark,
  },
  hintNote: {
    fontSize: 12,
    color: ErpColors.primaryDark,
    fontWeight: '600',
  },
  fieldGroupLbl: {
    fontSize: 12,
    fontWeight: '700',
    color: ErpColors.textSecondary,
  },
  sub: { fontSize: 12, color: ErpColors.textSecondary },
  warrantyTag: { fontSize: 12, color: ErpColors.primaryDark, fontWeight: '600' },
  twoCol: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  billSummary: {
    backgroundColor: ErpColors.primarySoft,
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
    borderRadius: 14,
    padding: 14,
    gap: 7,
  },
  billRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  billDivider: {
    height: 1,
    backgroundColor: ErpColors.primaryBorder,
    marginVertical: 2,
  },
  billTotalLabel: { fontSize: 15, fontWeight: '800', color: ErpColors.textPrimary },
  billTotalVal: { fontSize: 20, fontWeight: '800', color: ErpColors.primaryDark },
  rowCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: ErpColors.surfaceMuted,
    borderWidth: 1,
    borderColor: ErpColors.border,
    borderRadius: 14,
    padding: 12,
    gap: 10,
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
  avatarText: {
    fontSize: 14,
    fontWeight: '800',
    color: ErpColors.primaryDark,
  },
  rowTitle: { fontSize: 14, fontWeight: '700', color: ErpColors.textPrimary },
  amount: { fontSize: 15, fontWeight: '800', color: ErpColors.primaryDark },
  miniBtn: { paddingVertical: 6, paddingHorizontal: 11 },
});
