import { Ionicons } from '@expo/vector-icons';
import { USER_ROLES } from '@batterypro/shared';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { DealerBillModal, type DealerBillDetail } from '@/components/DealerBillModal';
import { DealerStockOrderForm } from '@/components/DealerStockOrderForm';
import {
  DealerStockRequestList,
  type ApproveStockRequestPayload,
  type DealerStockRequestRow,
} from '@/components/DealerStockRequestList';
import { ErpButton } from '@/components/ErpButton';
import { ErpCard } from '@/components/ErpCard';
import { ErpInput } from '@/components/ErpInput';
import { ErpScreen, KpiTile } from '@/components/ErpScreen';
import { InvoiceModal, type InvoiceDetail } from '@/components/InvoiceModal';
import { PurchaseOrderForm } from '@/components/PurchaseOrderForm';
import {
  BarcodeScanBar,
  QrScannerModal,
  pickAndDecodeBarcodeImage,
} from '@/components/QrScannerModal';
import { SegmentedBar, formatCurrency, formatDate } from '@/components/SegmentedBar';
import { SerialPicker, type PickableUnit } from '@/components/SerialPicker';
import { StatusPill } from '@/components/StatusPill';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/services/api';
import { ErpColors } from '@/theme/colors';

type OpsTab =
  | 'sales'
  | 'dealer_bills'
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
  stocks?: Array<{ id: string; quantity: number; product: { id: string; name: string } }>;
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
  customer: { id?: string; fullName: string; phone: string };
}

interface Payment {
  id: string;
  paymentNumber: string;
  direction: string;
  amount: string | number;
  method: string;
  referenceNo?: string | null;
  paidAt: string;
  dealer?: { id?: string; name: string; code?: string } | null;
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
  const router = useRouter();
  const params = useLocalSearchParams<{ customerId?: string }>();
  const { token, user } = useAuth();
  const isAdmin = user?.role === USER_ROLES.ADMIN;
  const isDealer = user?.role === USER_ROLES.DEALER;

  const [tab, setTab] = useState<OpsTab>('sales');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [availableUnits, setAvailableUnits] = useState<PickableUnit[]>([]);
  const [dealerBills, setDealerBills] = useState<DealerBillDetail[]>([]);
  const [dealerStockRequests, setDealerStockRequests] = useState<DealerStockRequestRow[]>([]);
  const [billSearch, setBillSearch] = useState('');
  const [selectedDealerIdForRecords, setSelectedDealerIdForRecords] = useState<string | null>(null);
  const [dealerDirSearch, setDealerDirSearch] = useState('');
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(false);
  const [actionRequestId, setActionRequestId] = useState<string | null>(null);
  const [scannerFor, setScannerFor] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);

  // Sale form (Paged 3-Step Wizard: 1 Customer -> 2 Scan Batteries -> 3 Discount/Tax%/Payment)
  const [billStep, setBillStep] = useState<1 | 2 | 3>(1);
  const [customerMode, setCustomerMode] = useState<'existing' | 'new'>('existing');
  const [saleCustomerSearch, setSaleCustomerSearch] = useState('');
  const [saleCustomerId, setSaleCustomerId] = useState('');
  const [inlineCustName, setInlineCustName] = useState('');
  const [inlineCustPhone, setInlineCustPhone] = useState('');
  const [inlineCustAddress, setInlineCustAddress] = useState('');
  const [selectedSaleSerials, setSelectedSaleSerials] = useState<string[]>([]);
  const [unitBarcodes, setUnitBarcodes] = useState<Record<string, string>>({});
  const [barcodeInput, setBarcodeInput] = useState('');
  const [saleGalleryLoading, setSaleGalleryLoading] = useState(false);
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

  // Dealer & Transfer form
  const [dealerName, setDealerName] = useState('');
  const [dealerCode, setDealerCode] = useState('');
  const [dealerPhone, setDealerPhone] = useState('');
  const [transferDealerId, setTransferDealerId] = useState('');
  const [selectedTransferSerials, setSelectedTransferSerials] = useState<string[]>([]);

  // Payment form (Dealer & Supplier settlements)
  const [payDirection, setPayDirection] = useState<'DEALER_PAYMENT' | 'SUPPLIER_PAYMENT'>(
    'DEALER_PAYMENT',
  );
  const [payTargetId, setPayTargetId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethodOption>('UPI');
  const [payReference, setPayReference] = useState('');
  const [payDate, setPayDate] = useState(todayIsoDate);
  const [payNotes, setPayNotes] = useState('');

  useEffect(() => {
    if (params.customerId) {
      setCustomerMode('existing');
      setSaleCustomerId(String(params.customerId));
      setBillStep(2);
      setTab('sales');
    }
  }, [params.customerId]);

  const loadOps = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const unitStatus = isDealer ? 'WITH_DEALER' : 'IN_SHOP_STOCK';
      const [custList, dealerList, payList, prodList, unitList, dBills, dReqs] = await Promise.all([
        apiRequest<Customer[]>('/api/customers', { token }),
        apiRequest<Dealer[]>('/api/dealers', { token }),
        apiRequest<Payment[]>('/api/payments', { token }),
        apiRequest<Product[]>('/api/products', { token }),
        apiRequest<PickableUnit[]>(`/api/units?status=${unitStatus}`, { token }),
        apiRequest<DealerBillDetail[]>('/api/dealer-bills', { token }),
        apiRequest<DealerStockRequestRow[]>('/api/dealer-stock-requests', { token }),
      ]);
      setCustomers(custList);
      setSaleCustomerId((prev) =>
        prev && custList.some((c) => c.id === prev) ? prev : params.customerId ? String(params.customerId) : '',
      );
      setDealerBills(dBills);
      setDealerStockRequests(dReqs);
      setDealers(dealerList);
      if (!transferDealerId && dealerList.length > 0) setTransferDealerId(dealerList[0].id);
      if (!payTargetId && !isDealer && dealerList.length > 0) {
        setPayDirection('DEALER_PAYMENT');
        setPayTargetId(dealerList[0].id);
        setPayAmount(String(dealerList[0].outstandingBalance));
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
  }, [token, isDealer, params.customerId, transferDealerId, payTargetId]);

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

  const saleDiscountRaw = saleDiscount.trim() === '' ? 0 : Number(saleDiscount);
  const saleDiscountVal = Number.isNaN(saleDiscountRaw) ? 0 : Math.max(0, saleDiscountRaw);
  const saleTaxable = Math.max(0, saleSubtotal - saleDiscountVal);
  const saleTaxPercentRaw = saleTaxPercent.trim() === '' ? 0 : Number(saleTaxPercent);
  const saleTaxPercentVal = Number.isNaN(saleTaxPercentRaw)
    ? 0
    : Math.min(100, Math.max(0, saleTaxPercentRaw));
  const saleTaxAmount = Number(((saleTaxable * saleTaxPercentVal) / 100).toFixed(2));
  const saleNetTotal = Number((saleTaxable + saleTaxAmount).toFixed(2));
  const salePaidRaw =
    salePaidAmount.trim() === ''
      ? saleMethod === 'CREDIT'
        ? 0
        : saleNetTotal
      : Number(salePaidAmount);
  const saleEffectivePaid = Number.isNaN(salePaidRaw)
    ? 0
    : Math.min(saleNetTotal, Math.max(0, salePaidRaw));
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
    if (!q) return [];
    return customers
      .filter(
        (c) =>
          c.fullName.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          (c.warranties ?? []).some(
            (w) =>
              (w.batteryUnit.barcode ?? '').toLowerCase().includes(q) ||
              w.batteryUnit.serialNumber.toLowerCase().includes(q),
          ),
      )
      .slice(0, 10);
  }, [customers, saleCustomerSearch]);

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

  const selectedCustomerObj = customers.find((c) => c.id === saleCustomerId);

  const step1ValidationError = useMemo(() => {
    if (customerMode === 'existing') {
      if (!saleCustomerId || !selectedCustomerObj) {
        return 'Search and select an Existing Customer (or switch to New Customer).';
      }
      return null;
    }
    if (!inlineCustName.trim()) {
      return 'Enter Customer Full Name.';
    }
    if (inlineCustPhone.replace(/\D/g, '').length < 7) {
      return 'Enter a valid Customer Phone Number (at least 7 digits).';
    }
    return null;
  }, [customerMode, saleCustomerId, selectedCustomerObj, inlineCustName, inlineCustPhone]);

  const step2ValidationError = useMemo(() => {
    if (selectedSaleSerials.length === 0) {
      return 'Scan at least one battery barcode to continue.';
    }
    if (barcodeInput.trim().length > 0) {
      return 'Tap "Add Battery" for the typed barcode or clear the input box first.';
    }
    const missingUnit = selectedSaleSerials.find(
      (sn) => !availableUnits.some((u) => u.serialNumber === sn),
    );
    if (missingUnit) {
      return `Battery ${missingUnit} is no longer in available stock. Remove it and re-scan.`;
    }
    if (scannedBarcodeCount < selectedSaleSerials.length) {
      return 'Every battery in the cart must have a valid barcode.';
    }
    return null;
  }, [selectedSaleSerials, barcodeInput, availableUnits, scannedBarcodeCount]);

  const step3ValidationError = useMemo(() => {
    const cleanDate = saleDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate) || Number.isNaN(new Date(`${cleanDate}T12:00:00`).getTime())) {
      return 'Invalid Bill Date. Please enter YYYY-MM-DD.';
    }
    if (saleDiscount.trim() !== '' && (Number.isNaN(saleDiscountRaw) || saleDiscountRaw < 0)) {
      return 'Discount must be a valid non-negative amount.';
    }
    if (saleDiscountRaw > saleSubtotal) {
      return `Discount (${formatCurrency(saleDiscountRaw)}) cannot exceed subtotal (${formatCurrency(saleSubtotal)}).`;
    }
    if (
      saleTaxPercent.trim() !== '' &&
      (Number.isNaN(saleTaxPercentRaw) || saleTaxPercentRaw < 0 || saleTaxPercentRaw > 100)
    ) {
      return 'Tax percentage must be between 0% and 100%.';
    }
    if (Number.isNaN(salePaidRaw) || salePaidRaw < 0) {
      return 'Paid Amount must be a valid non-negative number.';
    }
    if (salePaidRaw > saleNetTotal + 0.01) {
      return `Paid Amount (${formatCurrency(salePaidRaw)}) cannot exceed Final Pay (${formatCurrency(saleNetTotal)}).`;
    }
    if (saleMethod === 'CREDIT' && saleNetTotal > 0 && salePaidRaw >= saleNetTotal) {
      return 'Paid Now matches Final Pay — switch Payment Method to Cash/UPI or reduce Paid Now for Credit.';
    }
    if (saleMethod === 'CREDIT' || saleCreditDue > 0) {
      const cleanDue = saleDueDate.trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDue) || Number.isNaN(new Date(`${cleanDue}T12:00:00`).getTime())) {
        return 'Invalid Credit Reminder / Due Date (use YYYY-MM-DD).';
      }
      if (cleanDue < cleanDate) {
        return 'Credit Due Date cannot be earlier than the Bill Date.';
      }
    }
    if (isAdmin) {
      const wm = Number(saleWarrantyMonths);
      if (!saleWarrantyMonths.trim() || !Number.isInteger(wm) || wm <= 0 || wm > 120) {
        return 'Warranty time limit must be between 1 and 120 months.';
      }
    }
    return null;
  }, [
    saleDate,
    saleDiscount,
    saleDiscountRaw,
    saleSubtotal,
    saleTaxPercent,
    saleTaxPercentRaw,
    salePaidRaw,
    saleNetTotal,
    saleMethod,
    saleCreditDue,
    saleDueDate,
    isAdmin,
    saleWarrantyMonths,
  ]);

  const billBlockingError =
    (msg?.tone === 'error' ? msg.text : null) ??
    step1ValidationError ??
    step2ValidationError ??
    step3ValidationError;

  function clearUnitMeta(serialsToRemove: string[]) {
    if (serialsToRemove.length === 0) return;
    setUnitBarcodes((prev) => {
      const next = { ...prev };
      for (const s of serialsToRemove) delete next[s];
      return next;
    });
  }

  function removeScannedUnit(serial: string) {
    setSelectedSaleSerials((prev) => prev.filter((s) => s !== serial));
    clearUnitMeta([serial]);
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
      const alreadyInCart = selectedSaleSerials.includes(match.serialNumber);
      if (!alreadyInCart) {
        setSelectedSaleSerials((prev) => [...prev, match.serialNumber]);
      }
      setUnitBarcodes((prev) => ({
        ...prev,
        [match.serialNumber]: match.barcode || code,
      }));
      setBarcodeInput('');
      setMsg({
        text: alreadyInCart
          ? `Battery ${match.serialNumber} (${match.product.name}) is already in this bill.`
          : `Added ${match.product.name} (${match.serialNumber}) — ${formatCurrency(match.product.retailPrice)}`,
        tone: 'success',
      });
      return;
    }

    if (isDealer) {
      const blockedMsg =
        `Cannot sell barcode "${code}"! Only Owner can sell or activate Shop barcodes. Please scan only battery barcodes assigned to your Dealer Stock by Owner.`;
      setBarcodeInput('');
      setMsg({ text: blockedMsg, tone: 'error' });
      Alert.alert('Barcode Not Assigned to Dealer', blockedMsg);
      return;
    }

    const notFoundMsg = `Barcode "${code}" was not found in available Shop Stock. Please scan an in-stock battery barcode.`;
    setBarcodeInput('');
    setMsg({ text: notFoundMsg, tone: 'error' });
    Alert.alert('Barcode Not in Shop Stock', notFoundMsg);
  }

  async function handleSaleGalleryScan(allowCrop = false) {
    setSaleGalleryLoading(true);
    try {
      const picked = await pickAndDecodeBarcodeImage({ allowCrop });
      if (picked.status === 'canceled') return;
      if (picked.status === 'error') {
        setMsg({ text: picked.message, tone: 'error' });
        return;
      }
      handleSaleBarcodeScannedOrEntered(picked.code);
    } finally {
      setSaleGalleryLoading(false);
    }
  }

  function toggleSerial(list: string[], setList: (next: string[]) => void, serial: string) {
    setList(list.includes(serial) ? list.filter((s) => s !== serial) : [...list, serial]);
  }

  async function handleCreateSale() {
    if (!token) return;
    if (billBlockingError) {
      setMsg({
        text: billBlockingError,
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
      setBarcodeInput('');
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
      setSaleCustomerId('');
      setSaleCustomerSearch('');
      setBillStep(1);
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
    payload: ApproveStockRequestPayload,
  ) {
    if (!token) return;
    setActionRequestId(reqRow.id);
    try {
      const approved = await apiRequest<DealerStockRequestRow>(
        `/api/dealer-stock-requests/${reqRow.id}/approve`,
        { method: 'PATCH', token, body: payload },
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

  async function handleRecordPayment() {
    if (!token) return;
    if (!payTargetId) {
      setMsg({ text: 'Select a dealer or supplier first.', tone: 'error' });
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

  const tabOptions: Array<{
    value: OpsTab;
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
  }> = isDealer
    ? [
        { value: 'sales', label: 'New Bill', icon: 'add-circle-outline' },
        { value: 'dealer_bills', label: `Stock Bills (${dealerBills.length})`, icon: 'document-text-outline' },
        { value: 'purchases', label: 'Order Stock', icon: 'cart-outline' },
        { value: 'payments', label: 'Payments', icon: 'wallet-outline' },
      ]
    : [
        { value: 'sales', label: 'New Bill', icon: 'add-circle-outline' },
        { value: 'dealer_bills', label: `Dealer Bills (${dealerBills.length})`, icon: 'business-outline' },
        {
          value: 'dealers',
          label:
            pendingStockRequests.length > 0
              ? `Dealers (${pendingStockRequests.length} Req)`
              : 'Dealers & Stock',
          icon: 'swap-horizontal-outline',
        },
        { value: 'purchases', label: 'Purchases', icon: 'cube-outline' },
        { value: 'payments', label: 'Payments', icon: 'wallet-outline' },
      ];

  return (
    <ErpScreen refreshing={loading} onRefresh={() => void loadOps()}>
      <SegmentedBar value={tab} onChange={setTab} options={tabOptions} variant="grid" />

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

      {tab === 'sales' ? (
        <>
          <ErpCard
            title={isDealer ? 'Create Dealer Retail Bill' : 'Create Shop Retail Bill'}
            subtitle={`Page ${billStep} of 3 — Use Next & Previous to complete the bill`}
            icon="receipt-outline"
            rightSlot={<StatusPill label={`Bill Date: ${saleDate || todayIsoDate()}`} tone="info" />}
          >
            {/* WIZARD PAGE INDICATOR */}
            <View style={styles.wizardStepsBar}>
              {(
                [
                  { step: 1 as const, label: '1. Customer' },
                  { step: 2 as const, label: '2. Scan Batteries' },
                  { step: 3 as const, label: '3. Payment' },
                ] as const
              ).map((item) => {
                const isActive = billStep === item.step;
                const isDone = billStep > item.step;
                return (
                  <Pressable
                    key={item.step}
                    onPress={() => {
                      if (item.step === 1) {
                        setBillStep(1);
                        return;
                      }
                      if (msg?.tone === 'error') {
                        return;
                      }
                      if (step1ValidationError) {
                        setMsg({ text: step1ValidationError, tone: 'error' });
                        return;
                      }
                      if (item.step === 3 && step2ValidationError) {
                        setMsg({ text: step2ValidationError, tone: 'error' });
                        setBillStep(2);
                        return;
                      }
                      setBillStep(item.step);
                    }}
                    style={[
                      styles.wizardStepChip,
                      isActive && styles.wizardStepChipActive,
                      isDone && styles.wizardStepChipDone,
                    ]}
                  >
                    <Text
                      style={[
                        styles.wizardStepText,
                        isActive && styles.textWhite,
                        isDone && { color: ErpColors.successText },
                      ]}
                    >
                      {isDone ? `✓ ${item.label}` : item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* PAGE 1: CUSTOMER ENTRY */}
            {billStep === 1 ? (
            <View style={styles.stepBox}>
              <View style={styles.stepHeader}>
                <View style={styles.stepBadge}>
                  <Text style={styles.stepBadgeText}>1</Text>
                </View>
                <Text style={styles.stepTitle}>Customer Entry</Text>
              </View>

              <SegmentedBar
                value={customerMode}
                onChange={(nextMode) => {
                  setCustomerMode(nextMode);
                  if (msg?.tone === 'error') setMsg(null);
                }}
                options={[
                  { value: 'existing', label: 'Existing Customer' },
                  { value: 'new', label: 'New Customer' },
                ]}
              />

              {customerMode === 'existing' ? (
                <View style={{ gap: 8 }}>
                  <ErpInput
                    label="Search Existing Customer"
                    value={saleCustomerSearch}
                    onChangeText={setSaleCustomerSearch}
                    placeholder="Type customer name, mobile number, or barcode..."
                  />
                  {saleCustomerSearch.trim().length > 0 ? (
                    filteredSaleCustomers.length === 0 ? (
                      <Text style={styles.sub}>
                        No matching customer found. Switch to &quot;New Customer&quot; above.
                      </Text>
                    ) : (
                      <View style={styles.customerChipGrid}>
                        {filteredSaleCustomers.map((c) => {
                          const active = c.id === saleCustomerId;
                          return (
                            <Pressable
                              key={c.id}
                              onPress={() => {
                                setSaleCustomerId(c.id);
                                setSaleCustomerSearch('');
                                if (msg?.tone === 'error') setMsg(null);
                              }}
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
                    )
                  ) : null}
                  {selectedCustomerObj ? (
                    <View style={styles.selectedPill}>
                      <Ionicons name="person" size={14} color={ErpColors.primaryDark} />
                      <Text style={styles.selectedText}>
                        Billing to: {selectedCustomerObj.fullName} ({selectedCustomerObj.phone})
                      </Text>
                      <Pressable
                        onPress={() => {
                          setSaleCustomerId('');
                          setSaleCustomerSearch('');
                        }}
                        hitSlop={8}
                      >
                        <Ionicons name="close-circle" size={18} color={ErpColors.primaryDark} />
                      </Pressable>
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
                        onChangeText={(txt) => {
                          setInlineCustName(txt);
                          if (msg?.tone === 'error') setMsg(null);
                        }}
                        placeholder="Rajesh Verma"
                      />
                    </View>
                    <View style={{ flex: 1, minWidth: 160 }}>
                      <ErpInput
                        label="Phone Number *"
                        value={inlineCustPhone}
                        onChangeText={(txt) => {
                          setInlineCustPhone(txt);
                          if (msg?.tone === 'error') setMsg(null);
                        }}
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

              {msg?.tone === 'error' ? (
                <View style={styles.creditAlertBox}>
                  <Ionicons name="alert-circle-outline" size={18} color={ErpColors.dangerText} />
                  <Text style={[styles.selectedText, { color: ErpColors.dangerText }]}>
                    {msg.text}
                  </Text>
                </View>
              ) : null}

              <View style={styles.wizardNavRow}>
                <ErpButton
                  title="Next: Scan Batteries →"
                  icon="arrow-forward-outline"
                  style={styles.wizardNavBtn}
                  disabled={msg?.tone === 'error'}
                  onPress={() => {
                    if (step1ValidationError) {
                      setMsg({ text: step1ValidationError, tone: 'error' });
                      return;
                    }
                    setMsg(null);
                    setBillStep(2);
                  }}
                />
              </View>
            </View>
            ) : null}

            {/* PAGE 2: SCAN BATTERIES DIRECTLY FOR BILL */}
            {billStep === 2 ? (
            <View style={styles.stepBox}>
              <View style={styles.stepHeader}>
                <View style={styles.stepBadge}>
                  <Text style={styles.stepBadgeText}>2</Text>
                </View>
                <Text style={styles.stepTitle}>Scan Battery Barcodes for Bill</Text>
              </View>

              <View style={styles.selectedPill}>
                <Ionicons name="person-outline" size={14} color={ErpColors.primaryDark} />
                <Text style={styles.selectedText}>
                  Customer:{' '}
                  {customerMode === 'existing'
                    ? `${selectedCustomerObj?.fullName ?? ''} (${selectedCustomerObj?.phone ?? ''})`
                    : `${inlineCustName.trim()} (${inlineCustPhone.trim()})`}
                </Text>
              </View>

              <Text style={styles.sub}>
                {isDealer
                  ? `Scan batteries assigned by Owner to add them to this bill (${availableUnits.length} in your Dealer Stock)`
                  : `Scan in-stock battery barcodes using Camera or Gallery Photo (${availableUnits.length} in Shop Stock)`}
              </Text>

              <BarcodeScanBar
                onCameraPress={() => setScannerFor('sale')}
                onGalleryPress={() => void handleSaleGalleryScan()}
                galleryLoading={saleGalleryLoading}
              />

              <View style={styles.twoCol}>
                <View style={{ flex: 1, minWidth: 190 }}>
                  <ErpInput
                    label="Or Type Battery Barcode / Serial Number"
                    value={barcodeInput}
                    onChangeText={setBarcodeInput}
                    placeholder="Enter barcode and tap Add..."
                    autoCapitalize="characters"
                    returnKeyType="done"
                    onSubmitEditing={() => handleSaleBarcodeScannedOrEntered(barcodeInput)}
                  />
                </View>
                <View style={{ justifyContent: 'flex-end' }}>
                  <ErpButton
                    title="Add Battery"
                    icon="add-circle-outline"
                    variant="secondary"
                    style={styles.miniBtn}
                    onPress={() => handleSaleBarcodeScannedOrEntered(barcodeInput)}
                  />
                </View>
              </View>

              {selectedCartGroups.length > 0 ? (
                <View style={styles.cartContainer}>
                  <View style={styles.billRow}>
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text style={styles.fieldGroupLbl}>
                        Scanned Bill Cart ({selectedSaleSerials.length}{' '}
                        {selectedSaleSerials.length === 1 ? 'Battery' : 'Batteries'} •{' '}
                        {selectedCartGroups.length}{' '}
                        {selectedCartGroups.length === 1 ? 'Model' : 'Models'})
                      </Text>
                      <Text style={styles.sub}>
                        Barcodes Ready to Save: {scannedBarcodeCount} / {selectedSaleSerials.length}
                      </Text>
                    </View>
                    <Text style={[styles.amount, { flexShrink: 0 }]}>
                      {formatCurrency(saleSubtotal)}
                    </Text>
                  </View>

                  {selectedCartGroups.map(({ product, units }) => (
                    <View key={product.id} style={styles.cartGroupCard}>
                      <View style={styles.billRow}>
                        <View style={{ flex: 1, minWidth: 0 }}>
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
                        const unitCode = unitBarcodes[u.serialNumber] ?? u.barcode ?? u.serialNumber;
                        return (
                          <View key={u.id} style={styles.unitSlotRow}>
                            <View style={styles.unitSlotHeader}>
                              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                                <Text style={styles.unitSlotTitle}>
                                  #{idx + 1} Serial: {u.serialNumber}
                                  {unitCode !== u.serialNumber ? ` • Barcode: ${unitCode}` : ''}
                                </Text>
                                <Text style={styles.sub}>
                                  {isDealer
                                    ? 'Owner-assigned battery • Warranty starts on Bill Date'
                                    : `${product.warrantyMonths}m warranty • Ready to save on bill`}
                                </Text>
                              </View>
                              <Pressable
                                onPress={() => removeScannedUnit(u.serialNumber)}
                                hitSlop={8}
                                style={{ padding: 4 }}
                              >
                                <Ionicons name="close-circle" size={20} color={ErpColors.dangerText} />
                              </Pressable>
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  ))}
                </View>
              ) : null}

              {msg?.tone === 'error' || step2ValidationError ? (
                <View style={styles.creditAlertBox}>
                  <Ionicons name="alert-circle-outline" size={18} color={ErpColors.dangerText} />
                  <Text style={[styles.selectedText, { color: ErpColors.dangerText }]}>
                    {msg?.tone === 'error' ? msg.text : step2ValidationError}
                  </Text>
                </View>
              ) : null}

              <View style={styles.wizardNavRow}>
                <ErpButton
                  title="← Previous"
                  variant="outline"
                  style={styles.wizardNavBtn}
                  onPress={() => {
                    setMsg(null);
                    setBillStep(1);
                  }}
                />
                <ErpButton
                  title={`Next: Payment (${selectedSaleSerials.length}) →`}
                  icon="arrow-forward-outline"
                  style={styles.wizardNavBtn}
                  disabled={Boolean(step2ValidationError) || msg?.tone === 'error'}
                  onPress={() => {
                    const err = msg?.tone === 'error' ? msg.text : step2ValidationError;
                    if (err) {
                      setMsg({ text: err, tone: 'error' });
                      return;
                    }
                    setMsg(null);
                    setBillStep(3);
                  }}
                />
              </View>
            </View>
            ) : null}

            {/* PAGE 3: DISCOUNT, TAX %, PAYMENT & FINAL PAY */}
            {billStep === 3 ? (
            <View style={styles.stepBox}>
              <View style={styles.stepHeader}>
                <View style={styles.stepBadge}>
                  <Text style={styles.stepBadgeText}>3</Text>
                </View>
                <Text style={styles.stepTitle}>Discount, Tax (%) & Payment</Text>
              </View>

              <View style={styles.selectedPill}>
                <Ionicons name="receipt-outline" size={14} color={ErpColors.primaryDark} />
                <Text style={styles.selectedText}>
                  {customerMode === 'existing'
                    ? selectedCustomerObj?.fullName ?? 'Customer'
                    : inlineCustName.trim()}{' '}
                  • {selectedSaleSerials.length}{' '}
                  {selectedSaleSerials.length === 1 ? 'Battery' : 'Batteries'} Scanned
                </Text>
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
                      Credit / Balance Due: {formatCurrency(saleCreditDue)} • Reminder on{' '}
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

              {billBlockingError ? (
                <View style={styles.creditAlertBox}>
                  <Ionicons name="alert-circle-outline" size={18} color={ErpColors.dangerText} />
                  <Text style={[styles.selectedText, { color: ErpColors.dangerText }]}>
                    {billBlockingError}
                  </Text>
                </View>
              ) : null}

              <View style={styles.wizardNavRow}>
                <ErpButton
                  title="← Previous"
                  variant="outline"
                  style={styles.wizardNavBtn}
                  onPress={() => {
                    setMsg(null);
                    setBillStep(2);
                  }}
                />
                <ErpButton
                  title={
                    saleNetTotal > 0
                      ? `Generate Bill (${formatCurrency(saleNetTotal)})`
                      : 'Generate Bill & Activate Warranty'
                  }
                  icon="checkmark-circle-outline"
                  style={styles.wizardNavBtn}
                  disabled={Boolean(billBlockingError)}
                  onPress={() => void handleCreateSale()}
                />
              </View>
            </View>
            ) : null}
          </ErpCard>
        </>
      ) : null}

      {tab === 'dealer_bills' ? (
        isDealer ? (
          <ErpCard
            title={`Stock Purchase Bills (${filteredDealerBills.length})`}
            subtitle="Stock bills received from Owner after stock request approval"
            icon="receipt-outline"
          >
            <ErpInput
              label="Search Stock Purchase Bills (Bill #, Order #, Model)"
              value={billSearch}
              onChangeText={setBillSearch}
              placeholder="Search TRF-2026, REQ-2026, Luminous..."
            />
            {filteredDealerBills.length === 0 ? (
              <Text style={styles.sub}>
                No stock purchase bills from Owner yet. Go to Order Stock to request batteries.
              </Text>
            ) : (
              filteredDealerBills.map((b) => {
                const totalQty = b.items.reduce((sum, it) => sum + it.quantity, 0);
                return (
                  <View key={b.id} style={styles.custDirCard}>
                    <View style={styles.billCardTop}>
                      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <Text style={styles.rowTitle}>{b.transferNumber}</Text>
                          <StatusPill
                            label={b.stockRequest ? `Order ${b.stockRequest.requestNumber}` : 'STOCK BILL'}
                            tone="info"
                          />
                        </View>
                        <Text style={styles.sub}>
                          {formatDate(b.transferredAt)} • {totalQty}{' '}
                          {totalQty === 1 ? 'battery' : 'batteries'} • Paid{' '}
                          {formatCurrency(b.paidAmount ?? 0)} ({b.paymentMethod ?? 'CREDIT'})
                        </Text>
                        <Text style={styles.warrantyTag}>
                          {b.items.map((it) => `${it.product.name} × ${it.quantity}`).join(' • ')}
                        </Text>
                      </View>
                      <Text style={[styles.amount, { flexShrink: 0 }]}>
                        {formatCurrency(b.totalAmount)}
                      </Text>
                    </View>
                    <View style={styles.cardActionsRow}>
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
        ) : (() => {
          const activeDealerRecord = selectedDealerIdForRecords
            ? dealers.find((d) => d.id === selectedDealerIdForRecords) ?? null
            : null;

          if (!activeDealerRecord) {
            const dq = dealerDirSearch.trim().toLowerCase();
            const matchingDealers = dealers.filter((d) => {
              if (!dq) return true;
              const dBills = dealerBills.filter((b) => b.dealer.id === d.id);
              return (
                d.name.toLowerCase().includes(dq) ||
                d.code.toLowerCase().includes(dq) ||
                d.phone.toLowerCase().includes(dq) ||
                dBills.some((b) => b.transferNumber.toLowerCase().includes(dq))
              );
            });

            return (
              <ErpCard
                title={`Dealers & Bill Records (${matchingDealers.length})`}
                subtitle="Tap any Dealer name to view all of their Stock Bills, Requests, Payments & Stock"
                icon="business-outline"
              >
                <ErpInput
                  label="Search Dealer (Name, Code, Phone, or Bill #)"
                  value={dealerDirSearch}
                  onChangeText={setDealerDirSearch}
                  placeholder="Search Apex, Metro, DLR-APEX..."
                />
                {matchingDealers.length === 0 ? (
                  <Text style={styles.sub}>No matching dealers found.</Text>
                ) : (
                  matchingDealers.map((d) => {
                    const billsForD = dealerBills.filter((b) => b.dealer.id === d.id);
                    const totalBilled = billsForD.reduce((sum, b) => sum + Number(b.totalAmount), 0);
                    const totalUnits = billsForD.reduce(
                      (sum, b) => sum + b.items.reduce((s, it) => s + it.quantity, 0),
                      0,
                    );
                    const pendingCount = dealerStockRequests.filter(
                      (r) => r.dealer.id === d.id && r.status === 'PENDING',
                    ).length;

                    return (
                      <Pressable
                        key={d.id}
                        style={styles.custDirCard}
                        onPress={() => setSelectedDealerIdForRecords(d.id)}
                      >
                        <View style={styles.rowCardTop}>
                          <View style={styles.avatar}>
                            <Text style={styles.avatarText}>{getInitials(d.name)}</Text>
                          </View>
                          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <Text style={styles.rowTitle}>{d.name}</Text>
                              <StatusPill label={d.code} tone="info" />
                              {pendingCount > 0 ? (
                                <StatusPill label={`${pendingCount} Pending Req`} tone="warning" />
                              ) : null}
                            </View>
                            <Text style={styles.sub}>{d.phone}</Text>
                            <Text style={styles.warrantyTag}>
                              {billsForD.length} {billsForD.length === 1 ? 'Bill' : 'Bills'} •{' '}
                              {totalUnits} Batteries • Billed {formatCurrency(totalBilled)}
                            </Text>
                          </View>
                        </View>
                        <View style={[styles.cardActionsRow, { justifyContent: 'space-between', alignItems: 'center' }]}>
                          <StatusPill
                            label={`Due ${formatCurrency(d.outstandingBalance)}`}
                            tone={Number(d.outstandingBalance) > 0 ? 'warning' : 'success'}
                          />
                          <ErpButton
                            title="Open Records"
                            icon="folder-open-outline"
                            variant="secondary"
                            style={styles.miniBtn}
                            onPress={() => setSelectedDealerIdForRecords(d.id)}
                          />
                        </View>
                      </Pressable>
                    );
                  })
                )}
              </ErpCard>
            );
          }

          const billsForDealer = dealerBills.filter((b) => {
            if (b.dealer.id !== activeDealerRecord.id) return false;
            const q = billSearch.trim().toLowerCase();
            if (!q) return true;
            return (
              b.transferNumber.toLowerCase().includes(q) ||
              Boolean(b.stockRequest?.requestNumber.toLowerCase().includes(q)) ||
              b.items.some((it) => it.product.name.toLowerCase().includes(q))
            );
          });
          const reqsForDealer = dealerStockRequests.filter(
            (r) => r.dealer.id === activeDealerRecord.id,
          );
          const paysForDealer = payments.filter(
            (p) => p.direction === 'DEALER_PAYMENT' && p.dealer?.id === activeDealerRecord.id,
          );
          const totalBilledAmt = dealerBills
            .filter((b) => b.dealer.id === activeDealerRecord.id)
            .reduce((sum, b) => sum + Number(b.totalAmount), 0);
          const totalPaidAmt = paysForDealer.reduce((sum, p) => sum + Number(p.amount), 0);

          return (
            <>
              <ErpCard
                title={`${activeDealerRecord.name} (${activeDealerRecord.code})`}
                subtitle={`${activeDealerRecord.phone} • Complete bills, stock orders & payment records`}
                icon="business-outline"
                rightSlot={
                  <ErpButton
                    title="← All Dealers"
                    variant="outline"
                    style={styles.miniBtn}
                    onPress={() => {
                      setSelectedDealerIdForRecords(null);
                      setBillSearch('');
                    }}
                  />
                }
              >
                <View style={styles.twoCol}>
                  <KpiTile
                    label="Total Billed"
                    value={formatCurrency(totalBilledAmt)}
                    hint={`${billsForDealer.length} stock bills`}
                    icon="receipt-outline"
                    tone="blue"
                  />
                  <KpiTile
                    label="Dealer Paid"
                    value={formatCurrency(totalPaidAmt)}
                    hint={`${paysForDealer.length} payments`}
                    icon="checkmark-circle-outline"
                    tone="emerald"
                  />
                  <KpiTile
                    label="Balance Due"
                    value={formatCurrency(activeDealerRecord.outstandingBalance)}
                    hint="Current payable"
                    icon="wallet-outline"
                    tone={Number(activeDealerRecord.outstandingBalance) > 0 ? 'amber' : 'emerald'}
                  />
                </View>

                {Number(activeDealerRecord.outstandingBalance) > 0 ? (
                  <ErpButton
                    title={`Record Payment from ${activeDealerRecord.name} (${formatCurrency(activeDealerRecord.outstandingBalance)})`}
                    icon="cash-outline"
                    variant="secondary"
                    onPress={() => {
                      setPayDirection('DEALER_PAYMENT');
                      setPayTargetId(activeDealerRecord.id);
                      setPayAmount(String(activeDealerRecord.outstandingBalance));
                      setTab('payments');
                    }}
                  />
                ) : null}
              </ErpCard>

              <ErpCard
                title={`Stock Bills for ${activeDealerRecord.name} (${billsForDealer.length})`}
                subtitle="Tap View Bill on any bill to inspect items, wholesale totals & battery barcodes"
                icon="document-text-outline"
              >
                <ErpInput
                  label="Search This Dealer's Bills (Bill #, Order #, Model)"
                  value={billSearch}
                  onChangeText={setBillSearch}
                  placeholder="Search TRF-2026, REQ-2026..."
                />
                {billsForDealer.length === 0 ? (
                  <Text style={styles.sub}>No bills recorded for this dealer yet.</Text>
                ) : (
                  billsForDealer.map((b) => {
                    const totalQty = b.items.reduce((sum, it) => sum + it.quantity, 0);
                    return (
                      <View key={b.id} style={styles.custDirCard}>
                        <View style={styles.billCardTop}>
                          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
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
                              {formatDate(b.transferredAt)} • {totalQty}{' '}
                              {totalQty === 1 ? 'battery' : 'batteries'} • Paid{' '}
                              {formatCurrency(b.paidAmount ?? 0)} ({b.paymentMethod ?? 'CREDIT'})
                            </Text>
                            <Text style={styles.warrantyTag}>
                              {b.items.map((it) => `${it.product.name} × ${it.quantity}`).join(' • ')}
                            </Text>
                          </View>
                          <Text style={[styles.amount, { flexShrink: 0 }]}>
                            {formatCurrency(b.totalAmount)}
                          </Text>
                        </View>
                        <View style={styles.cardActionsRow}>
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

              <ErpCard
                title={`Stock Orders / Requests (${reqsForDealer.length})`}
                icon="notifications-outline"
              >
                <DealerStockRequestList
                  requests={reqsForDealer}
                  canApprove={isAdmin}
                  actionRequestId={actionRequestId}
                  onApprove={(r, items) => void handleApproveStockRequest(r, items)}
                  onReject={(r) => void handleRejectStockRequest(r)}
                  onOpenBill={setActiveDealerBill}
                  emptyMessage="No stock requests from this dealer yet."
                />
              </ErpCard>

              <ErpCard
                title={`Payment History (${paysForDealer.length})`}
                icon="cash-outline"
              >
                {paysForDealer.length === 0 ? (
                  <Text style={styles.sub}>No dealer payments recorded yet.</Text>
                ) : (
                  paysForDealer.map((p) => (
                    <View key={p.id} style={styles.rowCard}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={styles.rowTitle}>{p.paymentNumber}</Text>
                        <Text style={styles.sub}>
                          {p.method} • {formatDate(p.paidAt)}
                          {p.referenceNo ? ` • Ref: ${p.referenceNo}` : ''}
                        </Text>
                      </View>
                      <Text style={styles.amount}>{formatCurrency(p.amount)}</Text>
                    </View>
                  ))
                )}
              </ErpCard>

              {activeDealerRecord.stocks && activeDealerRecord.stocks.length > 0 ? (
                <ErpCard title="Current Stock With This Dealer" icon="cube-outline">
                  {activeDealerRecord.stocks.map((st) => (
                    <View key={st.id} style={styles.rowCard}>
                      <Text style={styles.rowTitle}>{st.product.name}</Text>
                      <StatusPill
                        label={`${st.quantity} units`}
                        tone={st.quantity > 0 ? 'info' : 'danger'}
                      />
                    </View>
                  ))}
                </ErpCard>
              ) : null}
            </>
          );
        })()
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
              onApprove={(r, payload) => void handleApproveStockRequest(r, payload)}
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
                <View style={{ flex: 1, minWidth: 160, gap: 2 }}>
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
          </View>

          {!isDealer ? (
          <ErpCard
            title="Record Dealer / Supplier Payment"
            subtitle="Dealer & Supplier settlements here — collect Customer dues inside Customers tab"
            icon="wallet-outline"
          >
            <SegmentedBar
              value={payDirection}
              onChange={(next) => {
                setPayDirection(next);
                if (next === 'DEALER_PAYMENT') {
                  const first = dealers[0];
                  setPayTargetId(first?.id ?? '');
                  setPayAmount(first ? String(first.outstandingBalance) : '');
                } else {
                  const first = suppliers[0];
                  setPayTargetId(first?.id ?? '');
                  setPayAmount(first ? String(first.outstandingPayable) : '');
                }
              }}
              options={[
                { value: 'DEALER_PAYMENT', label: 'Dealer Payment' },
                { value: 'SUPPLIER_PAYMENT', label: 'Supplier Payment' },
              ]}
            />

            <SegmentedBar
              value={payTargetId}
              onChange={(nextId) => {
                setPayTargetId(nextId);
                if (payDirection === 'DEALER_PAYMENT') {
                  const d = dealers.find((item) => item.id === nextId);
                  if (d) setPayAmount(String(d.outstandingBalance));
                } else {
                  const sup = suppliers.find((item) => item.id === nextId);
                  if (sup) setPayAmount(String(sup.outstandingPayable));
                }
              }}
              options={
                payDirection === 'DEALER_PAYMENT'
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
          ) : (
            <ErpCard
              title="Customer Bill Due Collection"
              subtitle="Manage customer bills, credit reminders, and due collections in Customers tab"
              icon="people-outline"
            >
              <ErpButton
                title="Open Customers Tab"
                icon="arrow-forward-outline"
                variant="secondary"
                onPress={() => router.push('/(tabs)/customers')}
              />
            </ErpCard>
          )}

          <ErpCard title={`Payment Ledger (${payments.length})`} icon="cash-outline">
            {payments.map((p) => (
              <View key={p.id} style={styles.rowCard}>
                <View style={{ flex: 1, minWidth: 160, gap: 2 }}>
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
        onCollectDue={() => {
          setActiveInvoice(null);
          router.push('/(tabs)/customers');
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
            if (isDealer) {
              const blockedMsg =
                'Dealers cannot assign custom barcodes. Please use batteries assigned by Owner.';
              setMsg({ text: blockedMsg, tone: 'error' });
              Alert.alert('Barcode Not Allowed', blockedMsg);
              return;
            }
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
  wizardStepsBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  wizardStepChip: {
    flexGrow: 1,
    minWidth: 96,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    backgroundColor: ErpColors.surfaceMuted,
    borderWidth: 1,
    borderColor: ErpColors.border,
    alignItems: 'center',
  },
  wizardStepChipActive: {
    backgroundColor: ErpColors.primary,
    borderColor: ErpColors.primaryDark,
  },
  wizardStepChipDone: {
    backgroundColor: ErpColors.successBg,
    borderColor: ErpColors.successBorder,
  },
  wizardStepText: {
    fontSize: 12,
    fontWeight: '800',
    color: ErpColors.textSecondary,
  },
  wizardNavRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    paddingTop: 6,
  },
  wizardNavBtn: {
    flex: 1,
    minWidth: 140,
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
    flex: 1,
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
    flexWrap: 'wrap',
    gap: 8,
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
    flexWrap: 'wrap',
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
    flexWrap: 'wrap',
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
    width: 34,
    height: 36,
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
    width: 48,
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
    alignItems: 'flex-start',
    gap: 10,
  },
  billCardTop: {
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
