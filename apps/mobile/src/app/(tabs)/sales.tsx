import { Ionicons } from '@expo/vector-icons';
import { USER_ROLES } from '@batterypro/shared';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { DealerBillModal, type DealerBillDetail } from '@/components/DealerBillModal';
import { DealerStockOrderForm } from '@/components/DealerStockOrderForm';
import {
  DealerStockRequestList,
  type ApprovedStockRequestItemInput,
  type DealerStockRequestRow,
} from '@/components/DealerStockRequestList';
import { ErpButton } from '@/components/ErpButton';
import { ErpCard } from '@/components/ErpCard';
import { ErpInput } from '@/components/ErpInput';
import { ErpScreen, KpiTile } from '@/components/ErpScreen';
import { InvoiceModal, type InvoiceDetail } from '@/components/InvoiceModal';
import { PurchaseOrderForm } from '@/components/PurchaseOrderForm';
import { QrScannerModal } from '@/components/QrScannerModal';
import { SegmentedBar, formatCurrency, formatDate } from '@/components/SegmentedBar';
import { SerialPicker, type PickableUnit } from '@/components/SerialPicker';
import { StatusPill } from '@/components/StatusPill';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/services/api';
import { ErpColors } from '@/theme/colors';

type OpsTab =
  | 'sales'
  | 'customer_bills'
  | 'dealer_bills'
  | 'customers'
  | 'dealers'
  | 'purchases'
  | 'payments';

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
    barcodePhotoUrl?: string | null;
  };
}

interface Customer {
  id: string;
  fullName: string;
  phone: string;
  address?: string | null;
  vehicleNumber?: string | null;
  _count?: { sales: number; warranties: number };
  warranties?: CustomerWarrantyRecord[];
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
  wholesalePrice: string | number;
  shopStockQty: number;
  company?: { name: string };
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
  items?: Array<{ quantity: number; product: { name: string } }>;
}

type PaymentMethodOption = 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER' | 'CREDIT';
const PAYMENT_METHOD_OPTIONS: Array<{ value: PaymentMethodOption; label: string }> = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CARD', label: 'Card' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'CREDIT', label: 'Credit' },
];

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIsoDate(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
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
  const [dealerBills, setDealerBills] = useState<DealerBillDetail[]>([]);
  const [dealerStockRequests, setDealerStockRequests] = useState<DealerStockRequestRow[]>([]);
  const [creditReminders, setCreditReminders] = useState<CreditReminderRow[]>([]);
  const [billSearch, setBillSearch] = useState('');
  const [billFilter, setBillFilter] = useState<'ALL' | 'CREDIT'>('ALL');
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(false);
  const [actionRequestId, setActionRequestId] = useState<string | null>(null);
  const [scannerFor, setScannerFor] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);

  // Sale form (Step 1 Customer -> Step 2 Batteries -> Step 3 Discount/Tax%/Payment)
  const [customerMode, setCustomerMode] = useState<'existing' | 'new'>('existing');
  const [saleCustomerSearch, setSaleCustomerSearch] = useState('');
  const [saleCustomerId, setSaleCustomerId] = useState('');
  const [inlineCustName, setInlineCustName] = useState('');
  const [inlineCustPhone, setInlineCustPhone] = useState('');
  const [inlineCustAddress, setInlineCustAddress] = useState('');
  const [selectedSaleSerials, setSelectedSaleSerials] = useState<string[]>([]);
  const [unitBarcodes, setUnitBarcodes] = useState<Record<string, string>>({});
  const [productSearch, setProductSearch] = useState('');
  const [showManualSerialGrid, setShowManualSerialGrid] = useState(false);
  const [barcodeInput, setBarcodeInput] = useState('');
  const [pendingBarcode, setPendingBarcode] = useState<string | null>(null);
  const [saleDiscount, setSaleDiscount] = useState('0');
  const [saleTaxPercent, setSaleTaxPercent] = useState('0');
  const [salePaidAmount, setSalePaidAmount] = useState('');
  const [saleDueDate, setSaleDueDate] = useState(() => addDaysIsoDate(15));
  const [paidManuallyEdited, setPaidManuallyEdited] = useState(false);
  const [saleMethod, setSaleMethod] = useState<PaymentMethodOption>('CASH');
  const [salePaymentRef, setSalePaymentRef] = useState('');
  const [saleDate, setSaleDate] = useState(todayIsoDate);
  const [saleWarrantyMonths, setSaleWarrantyMonths] = useState('');
  const [warrantyManuallyEdited, setWarrantyManuallyEdited] = useState(false);
  const [activeInvoice, setActiveInvoice] = useState<InvoiceDetail | null>(null);
  const [activeDealerBill, setActiveDealerBill] = useState<DealerBillDetail | null>(null);

  // Customer Directory form
  const [custDirSearch, setCustDirSearch] = useState('');
  const [expandedCustomerIds, setExpandedCustomerIds] = useState<string[]>([]);
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custAddress, setCustAddress] = useState('');

  // Dealer & Transfer form
  const [dealerName, setDealerName] = useState('');
  const [dealerCode, setDealerCode] = useState('');
  const [dealerPhone, setDealerPhone] = useState('');
  const [transferDealerId, setTransferDealerId] = useState('');
  const [selectedTransferSerials, setSelectedTransferSerials] = useState<string[]>([]);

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
      const [custList, salesList, dealerList, payList, prodList, unitList, remList, dBills, dReqs] = await Promise.all([
        apiRequest<Customer[]>('/api/customers', { token }),
        apiRequest<Sale[]>('/api/sales', { token }),
        apiRequest<Dealer[]>('/api/dealers', { token }),
        apiRequest<Payment[]>('/api/payments', { token }),
        apiRequest<Product[]>('/api/products', { token }),
        apiRequest<PickableUnit[]>(`/api/units?status=${unitStatus}`, { token }),
        apiRequest<CreditReminderRow[]>('/api/credit-reminders', { token }),
        apiRequest<DealerBillDetail[]>('/api/dealer-bills', { token }),
        apiRequest<DealerStockRequestRow[]>('/api/dealer-stock-requests', { token }),
      ]);
      setCustomers(custList);
      setSaleCustomerId((prev) =>
        prev && custList.some((c) => c.id === prev) ? prev : (custList[0]?.id ?? ''),
      );
      setSales(salesList);
      setDealerBills(dBills);
      setDealerStockRequests(dReqs);
      setCreditReminders(remList);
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
      setAvailableUnits(unitList);

      if (!isDealer) {
        const [supList, purList] = await Promise.all([
          apiRequest<Supplier[]>('/api/suppliers', { token }),
          apiRequest<Purchase[]>('/api/purchases', { token }),
        ]);
        setSuppliers(supList);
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
  }, [token, isDealer, saleCustomerId, transferDealerId, payTargetId]);

  useEffect(() => {
    void loadOps();
  }, [loadOps]);

  useFocusEffect(
    useCallback(() => {
      void loadOps();
    }, [loadOps]),
  );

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
  const saleEffectivePaid = Math.min(
    saleNetTotal,
    Math.max(0, Number(salePaidAmount || (saleMethod === 'CREDIT' ? 0 : saleNetTotal))),
  );
  const saleCreditDue = Math.max(0, Number((saleNetTotal - saleEffectivePaid).toFixed(2)));

  useEffect(() => {
    if (!paidManuallyEdited) {
      if (saleMethod === 'CREDIT') {
        setSalePaidAmount('0');
      } else {
        setSalePaidAmount(saleNetTotal > 0 ? String(saleNetTotal) : '');
      }
    }
  }, [saleNetTotal, saleMethod, paidManuallyEdited]);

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

  const filteredSavedBills = useMemo(() => {
    const q = billSearch.trim().toLowerCase();
    return sales.filter((s) => {
      const due = Math.max(0, Number(s.totalAmount) - Number(s.paidAmount));
      if (billFilter === 'CREDIT' && due <= 0.01) return false;
      if (!q) return true;
      return (
        s.invoiceNumber.toLowerCase().includes(q) ||
        s.customer.fullName.toLowerCase().includes(q) ||
        s.customer.phone.toLowerCase().includes(q)
      );
    });
  }, [sales, billSearch, billFilter]);

  const filteredDealerBills = useMemo(() => {
    const q = billSearch.trim().toLowerCase();
    if (!q) return dealerBills;
    return dealerBills.filter(
      (b) =>
        b.transferNumber.toLowerCase().includes(q) ||
        b.dealer.name.toLowerCase().includes(q) ||
        b.dealer.code.toLowerCase().includes(q) ||
        Boolean(b.stockRequest?.requestNumber.toLowerCase().includes(q)) ||
        b.items.some((it) => it.product.name.toLowerCase().includes(q)),
    );
  }, [dealerBills, billSearch]);

  const pendingStockRequests = useMemo(
    () => dealerStockRequests.filter((r) => r.status === 'PENDING'),
    [dealerStockRequests],
  );

  const filteredSaleCustomers = useMemo(() => {
    const q = saleCustomerSearch.trim().toLowerCase();
    if (!q) return customers.slice(0, 12);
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
  }, [customers, saleCustomerSearch]);

  const availableByProduct = useMemo(() => {
    const map = new Map<string, { product: PickableUnit['product']; units: PickableUnit[] }>();
    for (const u of availableUnits) {
      const existing = map.get(u.product.id) ?? { product: u.product, units: [] };
      existing.units.push(u);
      map.set(u.product.id, existing);
    }
    return Array.from(map.values());
  }, [availableUnits]);

  const filteredProductOptions = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return availableByProduct;
    return availableByProduct.filter(
      ({ product, units }) =>
        product.name.toLowerCase().includes(q) ||
        units.some(
          (u) =>
            u.serialNumber.toLowerCase().includes(q) ||
            (u.barcode ?? '').toLowerCase().includes(q),
        ),
    );
  }, [availableByProduct, productSearch]);

  const selectedCartGroups = useMemo(() => {
    const map = new Map<string, { product: PickableUnit['product']; units: PickableUnit[] }>();
    for (const serial of selectedSaleSerials) {
      const unit = availableUnits.find((u) => u.serialNumber === serial);
      if (!unit) continue;
      const existing = map.get(unit.product.id) ?? { product: unit.product, units: [] };
      existing.units.push(unit);
      map.set(unit.product.id, existing);
    }
    return Array.from(map.values());
  }, [selectedSaleSerials, availableUnits]);

  const scannedBarcodeCount = useMemo(
    () =>
      selectedSaleSerials.filter((sn) => {
        const unit = availableUnits.find((u) => u.serialNumber === sn);
        return Boolean(unitBarcodes[sn]?.trim() || unit?.barcode || (isDealer && unit?.serialNumber));
      }).length,
    [selectedSaleSerials, unitBarcodes, availableUnits, isDealer],
  );

  const filteredDirectoryCustomers = useMemo(() => {
    const q = custDirSearch.trim().toLowerCase();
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
  }, [customers, custDirSearch]);

  const selectedCustomerObj = customers.find((c) => c.id === saleCustomerId);

  function clearUnitMeta(serialsToRemove: string[]) {
    if (serialsToRemove.length === 0) return;
    setUnitBarcodes((prev) => {
      const next = { ...prev };
      for (const s of serialsToRemove) delete next[s];
      return next;
    });
  }

  function setProductQuantity(productId: string, desiredQty: number) {
    const productUnits = availableUnits.filter((u) => u.product.id === productId);
    const clampedQty = Math.max(0, Math.min(productUnits.length, Math.floor(desiredQty || 0)));
    const currentForProduct = selectedSaleSerials.filter((sn) =>
      productUnits.some((u) => u.serialNumber === sn),
    );
    const otherSerials = selectedSaleSerials.filter(
      (sn) => !productUnits.some((u) => u.serialNumber === sn),
    );

    if (clampedQty <= currentForProduct.length) {
      const kept = currentForProduct.slice(0, clampedQty);
      const removed = currentForProduct.slice(clampedQty);
      clearUnitMeta(removed);
      setSelectedSaleSerials([...otherSerials, ...kept]);
      return;
    }

    const needed = clampedQty - currentForProduct.length;
    const additions = productUnits
      .filter((u) => !currentForProduct.includes(u.serialNumber))
      .slice(0, needed)
      .map((u) => u.serialNumber);

    setSelectedSaleSerials([...otherSerials, ...currentForProduct, ...additions]);
    if (pendingBarcode && additions.length > 0) {
      const targetSerial = additions[0];
      setUnitBarcodes((prev) => ({ ...prev, [targetSerial]: pendingBarcode }));
      setMsg({
        text: `Physical barcode "${pendingBarcode}" linked to battery ${targetSerial}.`,
        tone: 'success',
      });
      setPendingBarcode(null);
    }
  }

  function toggleSaleSerial(serial: string) {
    if (selectedSaleSerials.includes(serial)) {
      setSelectedSaleSerials((prev) => prev.filter((s) => s !== serial));
      clearUnitMeta([serial]);
      return;
    }

    setSelectedSaleSerials((prev) => [...prev, serial]);
    if (pendingBarcode) {
      setUnitBarcodes((prev) => ({ ...prev, [serial]: pendingBarcode }));
      setMsg({
        text: `Physical barcode "${pendingBarcode}" linked to battery ${serial} for this bill.`,
        tone: 'success',
      });
      setPendingBarcode(null);
    }
  }

  function handleSaleBarcodeScannedOrEntered(rawCode: string) {
    const code = rawCode.trim();
    if (!code) return;

    const match = availableUnits.find(
      (u) =>
        (u.barcode && u.barcode.toUpperCase() === code.toUpperCase()) ||
        u.serialNumber.toUpperCase() === code.toUpperCase() ||
        u.qrCodeId.toUpperCase() === code.toUpperCase(),
    );

    if (match) {
      if (!selectedSaleSerials.includes(match.serialNumber)) {
        setSelectedSaleSerials((prev) => [...prev, match.serialNumber]);
      }
      setUnitBarcodes((prev) => ({
        ...prev,
        [match.serialNumber]: match.barcode || code,
      }));
      setBarcodeInput('');
      setPendingBarcode(null);
      setMsg({
        text: `Battery ${match.serialNumber} added via barcode "${code}".`,
        tone: 'success',
      });
      return;
    }

    // Assign scanned barcode to next un-scanned unit slot in customer's bill cart
    const unlinkedSelected = selectedSaleSerials.find((sn) => !unitBarcodes[sn]?.trim());
    if (unlinkedSelected) {
      setUnitBarcodes((prev) => ({ ...prev, [unlinkedSelected]: code }));
      setBarcodeInput('');
      setPendingBarcode(null);
      setMsg({
        text: `Barcode "${code}" saved onto battery ${unlinkedSelected} in this bill.`,
        tone: 'success',
      });
      return;
    }

    if (availableUnits.length === 1) {
      const onlyUnit = availableUnits[0];
      if (!selectedSaleSerials.includes(onlyUnit.serialNumber)) {
        setSelectedSaleSerials((prev) => [...prev, onlyUnit.serialNumber]);
      }
      setUnitBarcodes((prev) => ({ ...prev, [onlyUnit.serialNumber]: code }));
      setBarcodeInput('');
      setPendingBarcode(null);
      setMsg({
        text: `Barcode "${code}" saved onto ${onlyUnit.serialNumber} in this bill.`,
        tone: 'success',
      });
      return;
    }

    setPendingBarcode(code);
    setBarcodeInput('');
    setMsg({
      text: `Scanned barcode "${code}" — select a battery model & quantity below to attach it.`,
      tone: 'success',
    });
  }

  function toggleSerial(list: string[], setList: (next: string[]) => void, serial: string) {
    setList(list.includes(serial) ? list.filter((s) => s !== serial) : [...list, serial]);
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
                  address: inlineCustAddress.trim() || undefined,
                }
              : undefined,
          serialNumbers: selectedSaleSerials,
          unitBarcodes,
          discount: saleDiscountVal,
          taxPercent: saleTaxPercentVal,
          paidAmount: saleEffectivePaid,
          paymentMethod: saleMethod,
          paymentReference: salePaymentRef.trim() || undefined,
          soldAt: saleDate.trim() ? new Date(`${saleDate.trim()}T12:00:00`).toISOString() : undefined,
          dueDate:
            saleCreditDue > 0 && saleDueDate.trim()
              ? new Date(`${saleDueDate.trim()}T12:00:00`).toISOString()
              : undefined,
          warrantyMonths:
            isAdmin && saleWarrantyMonths.trim() ? Number(saleWarrantyMonths.trim()) : undefined,
        },
      });
      setSelectedSaleSerials([]);
      setUnitBarcodes({});
      setProductSearch('');
      setBarcodeInput('');
      setPendingBarcode(null);
      setSaleDiscount('0');
      setSaleTaxPercent('0');
      setSalePaidAmount('');
      setSaleMethod('CASH');
      setSaleDueDate(addDaysIsoDate(15));
      setPaidManuallyEdited(false);
      setSalePaymentRef('');
      setSaleWarrantyMonths('');
      setWarrantyManuallyEdited(false);
      setInlineCustName('');
      setInlineCustPhone('');
      setInlineCustAddress('');
      setCustomerMode('existing');
      if (created.customer?.id) {
        setSaleCustomerId(created.customer.id);
      }
      setMsg({
        text: `Bill ${created.invoiceNumber} saved for ${created.customer.fullName} — battery barcode(s) saved & activated!`,
        tone: 'success',
      });
      await Promise.all([loadOps(), handleOpenInvoice(created.id)]);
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
          address: custAddress,
        },
      });
      setCustName('');
      setCustPhone('');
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

  async function handleApproveStockRequest(
    reqRow: DealerStockRequestRow,
    items: ApprovedStockRequestItemInput[],
  ) {
    if (!token) return;
    setActionRequestId(reqRow.id);
    try {
      const approved = await apiRequest<DealerStockRequestRow>(
        `/api/dealer-stock-requests/${reqRow.id}/approve`,
        { method: 'PATCH', token, body: { items } },
      );
      if (approved.transfer) {
        setActiveDealerBill(approved.transfer);
      }
      setMsg({
        text: `Approved ${reqRow.requestNumber} — stock transferred to ${reqRow.dealer.name} and bill ${approved.transfer?.transferNumber ?? ''} generated!`,
        tone: 'success',
      });
      await loadOps();
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Failed to approve dealer stock request',
        tone: 'error',
      });
    } finally {
      setActionRequestId(null);
    }
  }

  async function handleRejectStockRequest(reqRow: DealerStockRequestRow) {
    if (!token) return;
    setActionRequestId(reqRow.id);
    try {
      await apiRequest(`/api/dealer-stock-requests/${reqRow.id}/reject`, {
        method: 'PATCH',
        token,
        body: { reviewNotes: 'Rejected by Owner' },
      });
      setMsg({ text: `Rejected stock request ${reqRow.requestNumber}.`, tone: 'success' });
      await loadOps();
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Failed to reject dealer stock request',
        tone: 'error',
      });
    } finally {
      setActionRequestId(null);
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

  async function handleSnoozeDueDate(invoiceId: string) {
    if (!token) return;
    try {
      await apiRequest(`/api/invoices/${encodeURIComponent(invoiceId)}/due-date`, {
        method: 'PATCH',
        token,
        body: { snoozeDays: 7 },
      });
      setMsg({ text: 'Credit reminder snoozed by +7 days.', tone: 'success' });
      await loadOps();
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
        { value: 'sales', label: 'New Bill' },
        { value: 'customer_bills', label: `Customer Bills (${sales.length})` },
        { value: 'dealer_bills', label: `Stock Purchase Bills (${dealerBills.length})` },
        { value: 'purchases', label: 'Order Stock' },
        { value: 'customers', label: `Customers (${customers.length})` },
        { value: 'payments', label: 'Payments' },
      ]
    : [
        { value: 'sales', label: 'New Bill' },
        { value: 'customer_bills', label: `Customer Bills (${sales.length})` },
        { value: 'dealer_bills', label: `Dealer Bills (${dealerBills.length})` },
        { value: 'customers', label: `Customers (${customers.length})` },
        {
          value: 'dealers',
          label:
            pendingStockRequests.length > 0
              ? `Dealers (${pendingStockRequests.length} Req)`
              : 'Dealers & Transfers',
        },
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
                    label="Find Old Customer (Search by Name, Phone, or Battery Barcode)"
                    value={saleCustomerSearch}
                    onChangeText={setSaleCustomerSearch}
                    placeholder="Type customer name, mobile number, or barcode..."
                  />
                  {filteredSaleCustomers.length === 0 ? (
                    <Text style={styles.sub}>
                      No matching old customer found. Switch to &quot;+ New Customer Entry&quot; above.
                    </Text>
                  ) : (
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
                              {c._count ? ` • ${c._count.sales} bills` : ''}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  )}
                  {selectedCustomerObj ? (
                    <View style={styles.selectedPill}>
                      <Ionicons name="person" size={14} color={ErpColors.primaryDark} />
                      <Text style={styles.selectedText}>
                        Billing to: {selectedCustomerObj.fullName} ({selectedCustomerObj.phone})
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
                  <ErpInput
                    label="Address (optional)"
                    value={inlineCustAddress}
                    onChangeText={setInlineCustAddress}
                    placeholder="City / Street"
                  />
                  <Text style={styles.hintNote}>
                    New customer is automatically stored in Customer Directory when bill is saved.
                  </Text>
                </View>
              )}
            </View>

            {/* STEP 2: SUGGEST BATTERY -> CHOOSE QUANTITY -> SCAN & SAVE BARCODES */}
            <View style={styles.stepBox}>
              <View style={styles.stepHeader}>
                <View style={styles.stepBadge}>
                  <Text style={styles.stepBadgeText}>2</Text>
                </View>
                <Text style={styles.stepTitle}>
                  Choose Battery Model, Quantity &amp; Scan Barcodes
                </Text>
              </View>

              {/* 2A & 2B: Search / Suggest Battery Models -> Set Quantity */}
              <View style={{ gap: 8 }}>
                <ErpInput
                  label="1) Search & Suggest Battery Model"
                  value={productSearch}
                  onChangeText={setProductSearch}
                  placeholder="Type battery name (e.g. Exide, Amaron, 55Ah)..."
                />
                {filteredProductOptions.length === 0 ? (
                  <Text style={styles.sub}>
                    {isDealer
                      ? 'No batteries currently in your dealer stock.'
                      : 'No batteries currently in shop stock.'}
                  </Text>
                ) : (
                  <View style={styles.productQtyList}>
                    {filteredProductOptions.map(({ product, units }) => {
                      const selectedCount = selectedSaleSerials.filter((sn) =>
                        units.some((u) => u.serialNumber === sn),
                      ).length;
                      return (
                        <View
                          key={product.id}
                          style={[
                            styles.productQtyCard,
                            selectedCount > 0 && styles.productQtyCardActive,
                          ]}
                        >
                          <Pressable
                            style={{ flex: 1, gap: 2 }}
                            onPress={() => {
                              if (selectedCount === 0) {
                                setProductQuantity(product.id, 1);
                              }
                            }}
                          >
                            <Text style={styles.rowTitle}>{product.name}</Text>
                            <Text style={styles.sub}>
                              {formatCurrency(product.retailPrice)} / battery • In Stock: {units.length} •{' '}
                              {product.warrantyMonths}m
                            </Text>
                          </Pressable>
                          <View style={styles.qtyControl}>
                            {selectedCount === 0 ? (
                              <ErpButton
                                title="Select"
                                icon="add-circle-outline"
                                variant="secondary"
                                style={styles.miniBtn}
                                onPress={() => setProductQuantity(product.id, 1)}
                              />
                            ) : (
                              <>
                                <Pressable
                                  onPress={() => setProductQuantity(product.id, selectedCount - 1)}
                                  style={styles.qtyBtn}
                                >
                                  <Ionicons name="remove" size={16} color={ErpColors.primaryDark} />
                                </Pressable>
                                <TextInput
                                  style={styles.qtyInput}
                                  keyboardType="numeric"
                                  value={String(selectedCount)}
                                  onChangeText={(txt) => {
                                    const cleaned = txt.replace(/[^0-9]/g, '');
                                    setProductQuantity(product.id, cleaned ? Number(cleaned) : 0);
                                  }}
                                />
                                <Pressable
                                  onPress={() => setProductQuantity(product.id, selectedCount + 1)}
                                  style={[
                                    styles.qtyBtn,
                                    selectedCount >= units.length && styles.qtyBtnDisabled,
                                  ]}
                                >
                                  <Ionicons
                                    name="add"
                                    size={16}
                                    color={
                                      selectedCount >= units.length
                                        ? ErpColors.textMuted
                                        : ErpColors.primaryDark
                                    }
                                  />
                                </Pressable>
                              </>
                            )}
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>

              {/* 2C: Scan & Save All Barcodes for Selected Batteries (No Photos) */}
              {selectedCartGroups.length > 0 ? (
                <View style={styles.cartContainer}>
                  <View style={styles.billRow}>
                    <View>
                      <Text style={styles.fieldGroupLbl}>
                        2) Selected Bill Cart ({selectedCartGroups.length} Model(s) •{' '}
                        {selectedSaleSerials.length} Batteries)
                      </Text>
                      <Text style={styles.sub}>
                        Barcodes Saved: {scannedBarcodeCount} / {selectedSaleSerials.length}
                      </Text>
                    </View>
                    <Text style={styles.amount}>{formatCurrency(saleSubtotal)}</Text>
                  </View>

                  <View style={styles.twoCol}>
                    <View style={{ flex: 1, minWidth: 200 }}>
                      <ErpInput
                        label="Scan Battery Barcode (USB Gun or Type & Enter)"
                        value={barcodeInput}
                        onChangeText={setBarcodeInput}
                        placeholder="Scan next battery barcode..."
                        autoCapitalize="characters"
                        onSubmitEditing={() => handleSaleBarcodeScannedOrEntered(barcodeInput)}
                      />
                    </View>
                    <View style={{ justifyContent: 'flex-end', flexDirection: 'row', gap: 8 }}>
                      <ErpButton
                        title="Add"
                        icon="checkmark-outline"
                        variant="secondary"
                        style={styles.miniBtn}
                        onPress={() => handleSaleBarcodeScannedOrEntered(barcodeInput)}
                      />
                      <ErpButton
                        title="Multi-Scan Camera"
                        icon="barcode-outline"
                        style={styles.miniBtn}
                        onPress={() => setScannerFor('sale')}
                      />
                    </View>
                  </View>

                  {selectedCartGroups.map(({ product, units }) => (
                    <View key={product.id} style={styles.cartGroupCard}>
                      <View style={styles.billRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.rowTitle}>
                            {product.name} × {units.length}
                          </Text>
                          <Text style={styles.sub}>
                            {formatCurrency(product.retailPrice)} each ={' '}
                            {formatCurrency(Number(product.retailPrice) * units.length)}
                          </Text>
                        </View>
                      </View>

                      {units.map((u, idx) => {
                        const ownerBarcode = u.barcode || u.serialNumber;
                        const savedBarcode = isDealer
                          ? ownerBarcode
                          : unitBarcodes[u.serialNumber] ?? u.barcode ?? '';
                        return (
                          <View key={u.id} style={styles.unitSlotRow}>
                            <View style={styles.unitSlotHeader}>
                              <Text style={styles.unitSlotTitle}>
                                #{idx + 1} Barcode: {ownerBarcode} (Serial: {u.serialNumber})
                              </Text>
                              {!isDealer ? (
                                <ErpButton
                                  title="Scan"
                                  icon="barcode-outline"
                                  variant="secondary"
                                  style={styles.slotBtn}
                                  onPress={() => setScannerFor(`unit-scan:${u.serialNumber}`)}
                                />
                              ) : (
                                <StatusPill label="Owner Barcode" tone="info" />
                              )}
                            </View>
                            {isDealer ? (
                              <Text style={styles.sub}>
                                Assigned by Owner: {ownerBarcode} (Warranty starts for Customer when billed)
                              </Text>
                            ) : (
                              <TextInput
                                style={styles.slotBarcodeInput}
                                value={savedBarcode}
                                onChangeText={(val) =>
                                  setUnitBarcodes((prev) => ({ ...prev, [u.serialNumber]: val }))
                                }
                                placeholder={`Scan or type barcode for ${u.serialNumber}...`}
                                placeholderTextColor={ErpColors.textMuted}
                                autoCapitalize="characters"
                              />
                            )}
                          </View>
                        );
                      })}
                    </View>
                  ))}
                </View>
              ) : (
                <View style={styles.twoCol}>
                  <View style={{ flex: 1, minWidth: 200 }}>
                    <ErpInput
                      label="Or Scan Barcode Directly"
                      value={barcodeInput}
                      onChangeText={setBarcodeInput}
                      placeholder="Scan battery barcode..."
                      autoCapitalize="characters"
                      onSubmitEditing={() => handleSaleBarcodeScannedOrEntered(barcodeInput)}
                    />
                  </View>
                  <View style={{ justifyContent: 'flex-end', flexDirection: 'row', gap: 8 }}>
                    <ErpButton
                      title="Scan"
                      icon="barcode-outline"
                      style={styles.miniBtn}
                      onPress={() => setScannerFor('sale')}
                    />
                  </View>
                </View>
              )}

              {pendingBarcode ? (
                <View style={styles.selectedPill}>
                  <Ionicons name="barcode-outline" size={15} color={ErpColors.primaryDark} />
                  <Text style={styles.selectedText}>
                    Scanned Barcode ({pendingBarcode}) ready — tap Select / + on a battery model above
                  </Text>
                </View>
              ) : null}

              <Pressable
                onPress={() => setShowManualSerialGrid((prev) => !prev)}
                style={styles.toggleSerialLink}
              >
                <Ionicons
                  name={showManualSerialGrid ? 'chevron-up' : 'chevron-down'}
                  size={15}
                  color={ErpColors.primaryDark}
                />
                <Text style={styles.hintNote}>
                  {showManualSerialGrid
                    ? 'Hide Individual Serial Number Picker'
                    : `Pick / Swap Individual Serial Numbers (${availableUnits.length} in stock)`}
                </Text>
              </Pressable>

              {showManualSerialGrid ? (
                <SerialPicker
                  units={availableUnits}
                  selectedSerials={selectedSaleSerials}
                  unitBarcodes={unitBarcodes}
                  onToggleSerial={toggleSaleSerial}
                  onScanPress={() => setScannerFor('sale')}
                  priceMode="retail"
                  emptyMessage={
                    isDealer
                      ? 'No units available in your dealer stock.'
                      : 'No units currently in shop stock.'
                  }
                />
              ) : null}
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
                onChange={(nextMethod) => {
                  setSaleMethod(nextMethod);
                  if (nextMethod === 'CREDIT') {
                    setPaidManuallyEdited(true);
                    setSalePaidAmount('0');
                  } else {
                    setPaidManuallyEdited(false);
                    setSalePaidAmount(saleNetTotal > 0 ? String(saleNetTotal) : '');
                  }
                }}
                options={PAYMENT_METHOD_OPTIONS}
              />

              <View style={styles.twoCol}>
                <View style={{ flex: 1, minWidth: 160 }}>
                  <ErpInput
                    label={
                      saleMethod === 'CREDIT'
                        ? 'Paid Now ₹ (0 = Full Credit)'
                        : 'Paid Amount ₹ (auto = Final Pay)'
                    }
                    value={salePaidAmount}
                    onChangeText={(val) => {
                      setPaidManuallyEdited(true);
                      setSalePaidAmount(val);
                    }}
                    keyboardType="numeric"
                    placeholder={saleMethod === 'CREDIT' ? '0' : String(saleNetTotal)}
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

              {saleMethod === 'CREDIT' || saleCreditDue > 0 ? (
                <>
                  <ErpInput
                    label="Credit Reminder / Due Date (YYYY-MM-DD)"
                    value={saleDueDate}
                    onChangeText={setSaleDueDate}
                    placeholder="YYYY-MM-DD"
                  />
                  <SegmentedBar
                    value={saleDueDate}
                    onChange={setSaleDueDate}
                    options={[
                      { value: addDaysIsoDate(7), label: 'Remind +7 Days' },
                      { value: addDaysIsoDate(15), label: 'Remind +15 Days' },
                      { value: addDaysIsoDate(30), label: 'Remind +30 Days' },
                    ]}
                  />
                  <View style={styles.creditAlertBox}>
                    <Ionicons name="alarm-outline" size={18} color={ErpColors.dangerText} />
                    <Text style={[styles.selectedText, { color: ErpColors.dangerText }]}>
                      Credit / Balance Due (Baki): {formatCurrency(saleCreditDue)} • Reminder on{' '}
                      {saleDueDate || 'Due Date'}
                    </Text>
                  </View>
                </>
              ) : null}

              {paidManuallyEdited && saleMethod !== 'CREDIT' ? (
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
        </>
      ) : null}

      {tab === 'customer_bills' ? (
        <>
          {creditReminders.length > 0 ? (
            <ErpCard
              title={`Credit / Baki Reminders (${creditReminders.length})`}
              subtitle="Pending customer credit bills — collect due, remind on WhatsApp, or snooze"
              icon="alarm-outline"
            >
              {creditReminders.map((rem) => (
                <View key={rem.invoiceId} style={styles.rowCard}>
                  <View style={{ flex: 1, gap: 3 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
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
                  <View style={{ alignItems: 'flex-end', gap: 6 }}>
                    <Text style={[styles.amount, { color: ErpColors.dangerText }]}>
                      Baki {formatCurrency(rem.balanceDue)}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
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
                          setPayDirection('CUSTOMER_PAYMENT');
                          setPayTargetId(rem.saleId);
                          setPayAmount(String(rem.balanceDue));
                          setTab('payments');
                        }}
                      />
                    </View>
                  </View>
                </View>
              ))}
            </ErpCard>
          ) : null}

          <ErpCard
            title={`Customer Bills (${filteredSavedBills.length})`}
            subtitle="Retail customer invoices, warranty status, and Credit / Baki dues"
            icon="document-text-outline"
            rightSlot={
              <ErpButton
                title="Scan Barcode"
                icon="barcode-outline"
                variant="outline"
                style={styles.miniBtn}
                onPress={() => setScannerFor('invoice')}
              />
            }
          >
            <ErpInput
              label="Search Customer Bills (Name, Phone, or Bill #)"
              value={billSearch}
              onChangeText={setBillSearch}
              placeholder="Search Rajesh, 98765, INV-2026..."
            />
            <SegmentedBar
              value={billFilter}
              onChange={setBillFilter}
              options={[
                { value: 'ALL', label: `All Bills (${sales.length})` },
                { value: 'CREDIT', label: `Credit / Baki (${unpaidSales.length})` },
              ]}
            />
            {filteredSavedBills.length === 0 ? (
              <Text style={styles.sub}>No customer bills found yet.</Text>
            ) : null}
            {filteredSavedBills.map((s) => {
              const due = Math.max(0, Number(s.totalAmount) - Number(s.paidAmount));
              return (
                <View key={s.id} style={styles.rowCard}>
                  <View style={{ flex: 1, gap: 3 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <Text style={styles.rowTitle}>{s.invoiceNumber}</Text>
                      <StatusPill
                        label={due > 0 ? `CREDIT DUE ${formatCurrency(due)}` : s.paymentStatus}
                        tone={due > 0 ? 'warning' : 'success'}
                      />
                    </View>
                    <Text style={styles.sub}>
                      {s.customer.fullName} ({s.customer.phone}) • {formatDate(s.soldAt)}
                    </Text>
                    <Text style={styles.sub}>
                      {s.paymentMethod ?? 'CASH'} • Paid {formatCurrency(s.paidAmount)} /{' '}
                      {formatCurrency(s.totalAmount)}
                      {due > 0 && s.invoice?.dueDate ? ` • Reminder: ${formatDate(s.invoice.dueDate)}` : ''}
                      {s.paymentReference ? ` • Ref: ${s.paymentReference}` : ''}
                    </Text>
                    {s.warranties.length > 0 ? (
                      <Text style={styles.warrantyTag}>
                        {s.warranties.length} {s.warranties.length === 1 ? 'Battery' : 'Batteries'} •{' '}
                        {s.warranties[0].durationMonths ?? 36} Months warranty
                      </Text>
                    ) : null}
                    {s.items && s.items.some((it) => it.units.length > 0) ? (
                      <Text style={styles.sub}>
                        Barcodes:{' '}
                        {(() => {
                          const allCodes = s.items!.flatMap((it) =>
                            it.units.map((u) => u.barcode || u.serialNumber),
                          );
                          return allCodes.length <= 3
                            ? allCodes.join(', ')
                            : `${allCodes.slice(0, 3).join(', ')} (+${allCodes.length - 3} more)`;
                        })()}
                      </Text>
                    ) : null}
                  </View>

                  <View style={{ alignItems: 'flex-end', gap: 6 }}>
                    <Text style={styles.amount}>{formatCurrency(s.totalAmount)}</Text>
                    <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      <ErpButton
                        title="View Bill"
                        icon="document-text-outline"
                        variant="secondary"
                        style={styles.miniBtn}
                        onPress={() => void handleOpenInvoice(s.id)}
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
                                s.invoice?.dueDate,
                              )
                            }
                          />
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
                        </>
                      ) : null}
                    </View>
                  </View>
                </View>
              );
            })}
          </ErpCard>
        </>
      ) : null}

      {tab === 'dealer_bills' ? (
        <ErpCard
          title={
            isDealer
              ? `Stock Purchase Bills (${filteredDealerBills.length})`
              : `Dealer Bills (${filteredDealerBills.length})`
          }
          subtitle={
            isDealer
              ? 'Stock bills received from Owner after stock request approval'
              : 'Bills generated for Dealers on stock transfer / request approval'
          }
          icon="receipt-outline"
        >
          <ErpInput
            label={
              isDealer
                ? 'Search Stock Purchase Bills (Bill #, Order #, Model)'
                : 'Search Dealer Bills (Bill #, Dealer Name, Order #)'
            }
            value={billSearch}
            onChangeText={setBillSearch}
            placeholder="Search TRF-2026, REQ-2026, Apex..."
          />
          {filteredDealerBills.length === 0 ? (
            <Text style={styles.sub}>
              {isDealer
                ? 'No stock purchase bills from Owner yet. Go to Order Stock to request batteries.'
                : 'No dealer bills generated yet. Approve a dealer stock request or transfer stock.'}
            </Text>
          ) : (
            filteredDealerBills.map((b) => {
              const totalQty = b.items.reduce((sum, it) => sum + it.quantity, 0);
              return (
                <View key={b.id} style={styles.rowCard}>
                  <View style={{ flex: 1, gap: 3 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <Text style={styles.rowTitle}>{b.transferNumber}</Text>
                      <StatusPill
                        label={
                          b.stockRequest
                            ? `Order ${b.stockRequest.requestNumber}`
                            : 'STOCK BILL'
                        }
                        tone="info"
                      />
                    </View>
                    <Text style={styles.sub}>
                      {b.dealer.name} ({b.dealer.code}) • {formatDate(b.transferredAt)} • {totalQty}{' '}
                      {totalQty === 1 ? 'battery' : 'batteries'}
                    </Text>
                    <Text style={styles.warrantyTag}>
                      {b.items.map((it) => `${it.product.name} × ${it.quantity}`).join(' • ')}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 6 }}>
                    <Text style={styles.amount}>{formatCurrency(b.totalAmount)}</Text>
                    <ErpButton
                      title="View Bill"
                      icon="document-text-outline"
                      variant="secondary"
                      style={styles.miniBtn}
                      onPress={() => setActiveDealerBill(b)}
                    />
                  </View>
                </View>
              );
            })
          )}
        </ErpCard>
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
              placeholder="Search name, phone, or battery barcode..."
            />
            {filteredDirectoryCustomers.map((c) => {
              const savedUnits = c.warranties ?? [];
              const isExpanded = expandedCustomerIds.includes(c.id);
              return (
                <View key={c.id} style={styles.custDirCard}>
                  <View style={styles.rowCardTop}>
                    <View style={styles.avatar}>
                      <Text style={styles.avatarText}>{getInitials(c.fullName)}</Text>
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={styles.rowTitle}>{c.fullName}</Text>
                      <Text style={styles.sub}>{c.phone}</Text>
                      {c.address ? <Text style={styles.sub}>{c.address}</Text> : null}
                      {c._count ? (
                        <Text style={styles.warrantyTag}>
                          {c._count.sales} bills • {c._count.warranties} batteries
                        </Text>
                      ) : null}
                    </View>
                    <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      {savedUnits.length > 0 ? (
                        <ErpButton
                          title={isExpanded ? 'Hide' : `View (${savedUnits.length})`}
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
                        onPress={() => {
                          setCustomerMode('existing');
                          setSaleCustomerId(c.id);
                          setTab('sales');
                        }}
                      />
                    </View>
                  </View>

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
        </>
      ) : null}

      {tab === 'dealers' && !isDealer ? (
        <>
          <ErpCard
            title={`Dealer Stock Requests (${pendingStockRequests.length} Pending)`}
            subtitle={
              isAdmin
                ? 'Approve dealer orders against Shop Stock to auto-transfer & generate Dealer Bill'
                : 'View only — Only Owner (Admin) can approve or reject dealer stock orders'
            }
            icon="notifications-outline"
          >
            <DealerStockRequestList
              requests={dealerStockRequests}
              canApprove={isAdmin}
              actionRequestId={actionRequestId}
              onApprove={(r, items) => void handleApproveStockRequest(r, items)}
              onReject={(r) => void handleRejectStockRequest(r)}
              onOpenBill={setActiveDealerBill}
              emptyMessage="No stock requests from dealers yet."
            />
          </ErpCard>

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

      {tab === 'purchases' && isDealer ? (
        <>
          <ErpCard
            title="Order Stock from Owner"
            subtitle="Request multiple battery models & quantities when your dealer stock runs low"
            icon="cart-outline"
          >
            <DealerStockOrderForm
              token={token}
              products={products}
              onSuccess={async (message) => {
                setMsg({ text: message, tone: 'success' });
                await loadOps();
              }}
              onError={(errMsg) => setMsg({ text: errMsg, tone: 'error' })}
            />
          </ErpCard>

          <ErpCard
            title={`My Stock Orders & Bills (${dealerStockRequests.length})`}
            subtitle="Track approval status and open generated Stock Purchase Bills"
            icon="document-text-outline"
          >
            <DealerStockRequestList
              requests={dealerStockRequests}
              canApprove={false}
              onOpenBill={setActiveDealerBill}
              emptyMessage="No stock orders sent to Owner yet."
            />
          </ErpCard>
        </>
      ) : null}

      {tab === 'purchases' && !isDealer ? (
        <>
          {isAdmin ? (
            <ErpCard
              title="Create Multi-Battery Purchase Bill"
              subtitle="Order multiple battery models together with different quantities in one bill"
              icon="cube-outline"
            >
              <PurchaseOrderForm
                token={token}
                suppliers={suppliers}
                products={products}
                onSuccess={async (message) => {
                  setMsg({ text: message, tone: 'success' });
                  await loadOps();
                }}
                onError={(errMsg) => setMsg({ text: errMsg, tone: 'error' })}
              />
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
                  {p.items && p.items.length > 0 ? (
                    <Text style={styles.warrantyTag}>
                      {p.items.map((it) => `${it.product.name} × ${it.quantity}`).join(' • ')}
                    </Text>
                  ) : null}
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
        onSnoozeDue={(invoiceId) => void handleSnoozeDueDate(invoiceId)}
        onCollectDue={(saleId, remaining) => {
          setActiveInvoice(null);
          setPayDirection('CUSTOMER_PAYMENT');
          setPayTargetId(saleId);
          setPayAmount(String(remaining));
          setTab('payments');
        }}
      />

      <DealerBillModal bill={activeDealerBill} onClose={() => setActiveDealerBill(null)} />

      <QrScannerModal
        visible={scannerFor !== null}
        multiScan={scannerFor === 'sale'}
        scannedCount={scannedBarcodeCount}
        targetCount={selectedSaleSerials.length}
        title={
          scannerFor === 'invoice'
            ? 'Scan Battery Barcode to View Bill'
            : scannerFor?.startsWith('unit-scan:')
              ? `Scan Barcode for ${scannerFor.replace('unit-scan:', '')}`
              : scannerFor === 'sale'
                ? 'Multi-Scan Battery Barcodes for Bill'
                : 'Scan Battery Barcode'
        }
        onClose={() => setScannerFor(null)}
        onScanned={(code) => {
          if (scannerFor === 'invoice') {
            void handleOpenInvoice(code);
            return;
          }
          if (scannerFor?.startsWith('unit-scan:')) {
            const targetSerial = scannerFor.replace('unit-scan:', '');
            setUnitBarcodes((prev) => ({ ...prev, [targetSerial]: code }));
            setMsg({
              text: `Barcode "${code}" saved onto battery ${targetSerial}.`,
              tone: 'success',
            });
            return;
          }
          if (scannerFor === 'sale') {
            handleSaleBarcodeScannedOrEntered(code);
            return;
          }
          const match = availableUnits.find(
            (u) =>
              (u.barcode && u.barcode.toUpperCase() === code.toUpperCase()) ||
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
          if (!selectedTransferSerials.includes(match.serialNumber)) {
            setSelectedTransferSerials((prev) => [...prev, match.serialNumber]);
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
  productQtyList: { gap: 8 },
  productQtyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: ErpColors.border,
    borderRadius: 12,
    padding: 10,
  },
  productQtyCardActive: {
    backgroundColor: ErpColors.primarySoft,
    borderColor: ErpColors.primaryBorder,
  },
  qtyControl: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  qtyBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyBtnDisabled: {
    opacity: 0.45,
    borderColor: ErpColors.border,
  },
  qtyInput: {
    width: 42,
    height: 32,
    borderWidth: 1,
    borderColor: ErpColors.border,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '800',
    color: ErpColors.textPrimary,
  },
  cartContainer: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
    borderRadius: 14,
    padding: 12,
    gap: 10,
  },
  cartGroupCard: {
    backgroundColor: ErpColors.surfaceMuted,
    borderWidth: 1,
    borderColor: ErpColors.border,
    borderRadius: 12,
    padding: 10,
    gap: 8,
  },
  unitSlotRow: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: ErpColors.border,
    borderRadius: 10,
    padding: 8,
    gap: 6,
  },
  unitSlotHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  unitSlotTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: ErpColors.textPrimary,
  },
  slotBtn: {
    paddingVertical: 4,
    paddingHorizontal: 8,
    minHeight: 30,
  },
  unitSlotInputs: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  slotBarcodeInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: ErpColors.border,
    backgroundColor: ErpColors.surfaceMuted,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 12,
    fontWeight: '700',
    color: ErpColors.textPrimary,
  },
  slotPhotoThumb: {
    width: 44,
    height: 44,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: ErpColors.border,
  },
  toggleSerialLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  custDirCard: {
    backgroundColor: ErpColors.surfaceMuted,
    borderWidth: 1,
    borderColor: ErpColors.border,
    borderRadius: 14,
    padding: 12,
    gap: 10,
  },
  rowCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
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
  custBarcodeThumb: {
    width: 40,
    height: 40,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: ErpColors.border,
  },
  creditAlertBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: ErpColors.dangerBg,
    borderWidth: 1,
    borderColor: ErpColors.dangerBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
});
