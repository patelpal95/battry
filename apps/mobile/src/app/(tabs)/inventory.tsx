import { Ionicons } from '@expo/vector-icons';
import { USER_ROLES } from '@batterypro/shared';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Image, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { ErpButton } from '@/components/ErpButton';
import { ErpCard } from '@/components/ErpCard';
import { ErpInput } from '@/components/ErpInput';
import { ErpScreen, KpiTile } from '@/components/ErpScreen';
import { QrScannerModal } from '@/components/QrScannerModal';
import { SegmentedBar, formatCurrency, formatDateTime } from '@/components/SegmentedBar';
import { StatusPill } from '@/components/StatusPill';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/services/api';
import { ErpColors } from '@/theme/colors';

type Section = 'stock' | 'units' | 'products' | 'companies';
type StockFilter = 'ALL' | 'IN_STOCK' | 'LOW';
type UnitStatusFilter = 'ALL' | 'IN_SHOP_STOCK' | 'WITH_DEALER' | 'SOLD_TO_CUSTOMER';

interface Company {
  id: string;
  name: string;
  code: string;
  _count?: { products: number };
}

interface Supplier {
  id: string;
  name: string;
  code: string;
}

interface Product {
  id: string;
  name: string;
  sku: string;
  modelCode: string;
  capacityAh: number;
  voltage: number;
  warrantyMonths: number;
  purchasePrice: string | number;
  wholesalePrice: string | number;
  retailPrice: string | number;
  shopStockQty: number;
  lowStockThreshold?: number;
  dealerStockQty?: number;
  soldQty?: number;
  company: { id: string; name: string };
}

interface DealerStockRow {
  id: string;
  quantity: number;
  dealer?: { id: string; name: string; code: string };
  product: { id: string; name: string; sku: string; company: { name: string } };
}

interface InventorySummary {
  totalShopUnits: number;
  totalDealerUnits: number;
  totalSoldUnits: number;
  lowStockCount: number;
  stockPurchaseValue: number;
  stockRetailValue: number;
}

interface StockMovementRow {
  id: string;
  type: 'PURCHASE_IN' | 'SALE_OUT' | 'DEALER_TRANSFER';
  qtyChange: number;
  productName: string;
  docNumber: string;
  partyName: string;
  date: string;
}

interface UnitRow {
  id: string;
  serialNumber: string;
  barcode?: string | null;
  qrCodeId: string;
  status: string;
  locationType: string;
  product: { name: string; company: { name: string } };
  dealer?: { name: string } | null;
}

interface BarcodeLabelPayload {
  serialNumber: string;
  barcode: string;
  qrCodeId: string;
  publicWarrantyUrl: string;
  printUrl?: string;
  barcodeDataUrl: string;
  productName: string;
  companyName?: string;
  warrantyMonths?: number;
}

interface GeneratedBarcodeSticker {
  code: string;
  serialNumber: string;
  barcode: string;
  barcodeDataUrl: string;
  productName: string;
  companyName: string;
  warrantyMonths: number;
}

type PaymentMethodOption = 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER' | 'CREDIT';
const PAYMENT_METHOD_OPTIONS: Array<{ value: PaymentMethodOption; label: string }> = [
  { value: 'BANK_TRANSFER', label: 'Bank' },
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CARD', label: 'Card' },
  { value: 'CREDIT', label: 'Credit' },
];

export default function InventoryScreen() {
  const { token, user } = useAuth();
  const isAdmin = user?.role === USER_ROLES.ADMIN;
  const isDealer = user?.role === USER_ROLES.DEALER;

  const [section, setSection] = useState<Section>('stock');
  const [companies, setCompanies] = useState<Company[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [shopStock, setShopStock] = useState<Product[]>([]);
  const [dealerStock, setDealerStock] = useState<DealerStockRow[]>([]);
  const [summary, setSummary] = useState<InventorySummary>({
    totalShopUnits: 0,
    totalDealerUnits: 0,
    totalSoldUnits: 0,
    lowStockCount: 0,
    stockPurchaseValue: 0,
    stockRetailValue: 0,
  });
  const [movements, setMovements] = useState<StockMovementRow[]>([]);
  const [stockSearch, setStockSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<StockFilter>('ALL');

  const [units, setUnits] = useState<UnitRow[]>([]);
  const [unitSearch, setUnitSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<UnitStatusFilter>('ALL');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [selectedBarcode, setSelectedBarcode] = useState<BarcodeLabelPayload | null>(null);
  const [showBarcodeGen, setShowBarcodeGen] = useState(true);
  const [genProductId, setGenProductId] = useState('');
  const [genPrefix, setGenPrefix] = useState('MFG');
  const [genQty, setGenQty] = useState('5');
  const [genCustomCodes, setGenCustomCodes] = useState('');
  const [generatedStickers, setGeneratedStickers] = useState<GeneratedBarcodeSticker[]>([]);
  const [generatedPrintUrl, setGeneratedPrintUrl] = useState<string | null>(null);
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [showAddCompany, setShowAddCompany] = useState(false);
  const [showQuickPurchase, setShowQuickPurchase] = useState(false);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);

  // Quick Stock Purchase form right inside Inventory
  const [qpSupplierId, setQpSupplierId] = useState('');
  const [qpProductId, setQpProductId] = useState('');
  const [qpQty, setQpQty] = useState('5');
  const [qpUnitCost, setQpUnitCost] = useState('');
  const [qpWarrantyMonths, setQpWarrantyMonths] = useState('36');
  const [qpBarcodes, setQpBarcodes] = useState('');
  const [qpPaid, setQpPaid] = useState('0');
  const [qpMethod, setQpMethod] = useState<PaymentMethodOption>('BANK_TRANSFER');

  // Admin catalog forms
  const [compName, setCompName] = useState('');
  const [compCode, setCompCode] = useState('');
  const [prodCompanyId, setProdCompanyId] = useState('');
  const [prodName, setProdName] = useState('');
  const [prodSku, setProdSku] = useState('');
  const [prodCap, setProdCap] = useState('65');
  const [prodWarranty, setProdWarranty] = useState('48');
  const [prodPurchase, setProdPurchase] = useState('4500');
  const [prodWholesale, setProdWholesale] = useState('5100');
  const [prodRetail, setProdRetail] = useState('5900');

  const loadAll = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (unitSearch.trim()) params.set('q', unitSearch.trim());
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      const query = params.toString() ? `?${params.toString()}` : '';

      const [inv, prods, comps, unitList, supList] = await Promise.all([
        apiRequest<{
          shopInventory: Product[];
          dealerInventory: DealerStockRow[];
          summary?: InventorySummary;
          recentMovements?: StockMovementRow[];
        }>('/api/inventory', { token }),
        apiRequest<Product[]>('/api/products', { token }),
        apiRequest<Company[]>('/api/companies', { token }),
        apiRequest<UnitRow[]>(`/api/units${query}`, { token }),
        isAdmin ? apiRequest<Supplier[]>('/api/suppliers', { token }) : Promise.resolve([] as Supplier[]),
      ]);
      setShopStock(inv.shopInventory);
      setDealerStock(inv.dealerInventory);
      if (inv.summary) setSummary(inv.summary);
      if (inv.recentMovements) setMovements(inv.recentMovements);
      setProducts(prods);
      setCompanies(comps);
      setSuppliers(supList);
      if (!prodCompanyId && comps.length > 0) setProdCompanyId(comps[0].id);
      if (!qpSupplierId && supList.length > 0) setQpSupplierId(supList[0].id);
      if (!qpProductId && prods.length > 0) {
        setQpProductId(prods[0].id);
        setQpUnitCost(String(prods[0].purchasePrice));
        setQpWarrantyMonths(String(prods[0].warrantyMonths));
      }
      if (!genProductId && prods.length > 0) {
        setGenProductId(prods[0].id);
        setGenPrefix(
          (prods[0].sku || 'MFG')
            .replace(/[^A-Za-z0-9-]/g, '')
            .toUpperCase()
            .slice(0, 8),
        );
      }
      setUnits(unitList);
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Failed to load inventory',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [token, isAdmin, unitSearch, statusFilter, prodCompanyId, qpSupplierId, qpProductId, genProductId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useFocusEffect(
    useCallback(() => {
      void loadAll();
    }, [loadAll]),
  );

  const filteredShopStock = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return shopStock.filter((item) => {
      const matchesSearch =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        item.company.name.toLowerCase().includes(q);
      if (!matchesSearch) return false;
      if (stockFilter === 'IN_STOCK') return item.shopStockQty > 0;
      if (stockFilter === 'LOW') {
        const threshold = item.lowStockThreshold ?? 2;
        return item.shopStockQty <= threshold;
      }
      return true;
    });
  }, [shopStock, stockSearch, stockFilter]);

  function openPurchaseForProduct(product: Product) {
    setQpProductId(product.id);
    setQpUnitCost(String(product.purchasePrice));
    setQpWarrantyMonths(String(product.warrantyMonths));
    setShowQuickPurchase(true);
    setSection('stock');
  }

  async function handleQuickPurchase() {
    if (!token) return;
    if (!qpSupplierId || !qpProductId) {
      setMsg({ text: 'Select Supplier and Battery Model to purchase stock.', tone: 'error' });
      return;
    }
    const qty = Math.floor(Number(qpQty || 0));
    if (qty <= 0) {
      setMsg({ text: 'Enter a valid purchase quantity (1 or more).', tone: 'error' });
      return;
    }

    const enteredCodes = qpBarcodes
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      const purchaseItem: Record<string, unknown> = {
        productId: qpProductId,
        quantity: enteredCodes.length > 0 ? enteredCodes.length : qty,
        unitCost: qpUnitCost.trim() ? Number(qpUnitCost.trim()) : undefined,
        warrantyMonths: qpWarrantyMonths.trim() ? Number(qpWarrantyMonths.trim()) : undefined,
      };
      if (enteredCodes.length > 0) {
        purchaseItem.serialNumbers = enteredCodes;
        purchaseItem.barcodes = enteredCodes;
      }

      const purchased = await apiRequest<{ purchaseNumber: string }>('/api/purchases', {
        method: 'POST',
        token,
        body: {
          supplierId: qpSupplierId,
          paidAmount: qpEffectivePaid,
          paymentMethod: qpMethod,
          items: [purchaseItem],
        },
      });

      const addedCount = enteredCodes.length > 0 ? enteredCodes.length : qty;
      const modelName = products.find((p) => p.id === qpProductId)?.name ?? 'Battery';
      setQpBarcodes('');
      setQpPaid('0');
      setShowQuickPurchase(false);
      setMsg({
        text: `Purchase ${purchased.purchaseNumber} saved! +${addedCount} ${modelName} added to Live Shop Stock.`,
        tone: 'success',
      });
      await loadAll();
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Failed to purchase stock',
        tone: 'error',
      });
    }
  }

  async function handleCreateCompany() {
    if (!token) return;
    try {
      await apiRequest('/api/companies', {
        method: 'POST',
        token,
        body: { name: compName, code: compCode },
      });
      setCompName('');
      setCompCode('');
      setShowAddCompany(false);
      setMsg({ text: 'Battery company added.', tone: 'success' });
      await loadAll();
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Failed to create company',
        tone: 'error',
      });
    }
  }

  async function handleCreateProduct() {
    if (!token) return;
    try {
      await apiRequest('/api/products', {
        method: 'POST',
        token,
        body: {
          companyId: prodCompanyId,
          name: prodName,
          sku: prodSku,
          modelCode: prodSku,
          capacityAh: Number(prodCap),
          warrantyMonths: Number(prodWarranty),
          purchasePrice: Number(prodPurchase),
          wholesalePrice: Number(prodWholesale),
          retailPrice: Number(prodRetail),
        },
      });
      setProdName('');
      setProdSku('');
      setShowAddProduct(false);
      setMsg({ text: 'Battery product added to catalog.', tone: 'success' });
      await loadAll();
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Failed to create product',
        tone: 'error',
      });
    }
  }

  async function handleShowBarcode(code: string) {
    if (!token) return;
    try {
      const label = await apiRequest<BarcodeLabelPayload>(
        `/api/units/${encodeURIComponent(code)}/barcode`,
        { token },
      );
      setSelectedBarcode(label);
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Failed to load barcode sticker',
        tone: 'error',
      });
    }
  }

  function handleDownloadBarcodePng(code: string, dataUrl: string) {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${code}-barcode.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  async function handleGenerateManufacturerBarcodes(saveToStock: boolean) {
    if (!token) return;
    const customCodes = genCustomCodes
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const qty = Math.floor(Number(genQty || 0));
    if (customCodes.length === 0 && (qty <= 0 || qty > 50)) {
      setMsg({ text: 'Enter quantity between 1 and 50 to generate barcodes.', tone: 'error' });
      return;
    }

    try {
      const res = await apiRequest<{
        labels: GeneratedBarcodeSticker[];
        savedToStockCount: number;
        printUrl: string;
      }>('/api/barcodes/generate', {
        method: 'POST',
        token,
        body: {
          productId: genProductId || undefined,
          prefix: genPrefix.trim() || undefined,
          quantity: qty,
          customCodes: customCodes.length > 0 ? customCodes : undefined,
          saveToStock,
        },
      });
      setGeneratedStickers(res.labels);
      setGeneratedPrintUrl(res.printUrl);
      setGenCustomCodes('');
      setMsg({
        text: saveToStock
          ? `Generated ${res.labels.length} barcodes & added +${res.savedToStockCount} manufactured units to Live Shop Stock!`
          : `Generated ${res.labels.length} manufacturer battery barcodes ready to print/download.`,
        tone: 'success',
      });
      if (saveToStock) {
        await loadAll();
      }
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Failed to generate barcodes',
        tone: 'error',
      });
    }
  }

  const qpSelectedProduct = products.find((p) => p.id === qpProductId);
  const qpEstimatedCost =
    Math.max(1, Number(qpQty || 1)) * Number(qpUnitCost || qpSelectedProduct?.purchasePrice || 0);
  const qpEffectivePaid = Math.min(qpEstimatedCost, Math.max(0, Number(qpPaid || 0)));
  const qpCreditDue = Math.max(0, Number((qpEstimatedCost - qpEffectivePaid).toFixed(2)));

  return (
    <ErpScreen refreshing={loading} onRefresh={() => void loadAll()}>
      <SegmentedBar
        value={section}
        onChange={setSection}
        options={[
          { value: 'stock', label: isDealer ? 'My Live Stock' : 'Live Stock & In/Out' },
          { value: 'units', label: 'Barcodes & Serials' },
          { value: 'products', label: `Models (${products.length})` },
          { value: 'companies', label: `Brands (${companies.length})` },
        ]}
      />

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
              styles.msg,
              { color: msg.tone === 'error' ? ErpColors.dangerText : ErpColors.successText },
            ]}
          >
            {msg.text}
          </Text>
        </View>
      ) : null}

      {section === 'stock' ? (
        <>
          <View style={styles.kpiRow}>
            {!isDealer ? (
              <KpiTile
                label="Live Shop Stock"
                value={summary.totalShopUnits}
                hint={`${summary.lowStockCount} low/out of stock`}
                icon="storefront-outline"
                tone="blue"
              />
            ) : null}
            <KpiTile
              label={isDealer ? 'My Live Stock' : 'With Dealers'}
              value={summary.totalDealerUnits}
              hint="Allocated dealer stock"
              icon="git-network-outline"
              tone="emerald"
            />
            <KpiTile
              label="Total Sold"
              value={summary.totalSoldUnits}
              hint="Deducted on bills"
              icon="checkmark-done-outline"
              tone="blue"
            />
            <KpiTile
              label="Stock Retail Value"
              value={formatCurrency(summary.stockRetailValue)}
              hint={!isDealer ? `Cost ${formatCurrency(summary.stockPurchaseValue)}` : 'Live valuation'}
              icon="cash-outline"
              tone={summary.lowStockCount > 0 ? 'amber' : 'emerald'}
            />
          </View>

          {!isDealer && isAdmin ? (
            <ErpCard
              title="Purchase / Add New Stock (Updates Live Stock)"
              subtitle="Adding purchase increases Shop Stock immediately • Selling in Billing decreases it"
              icon="add-circle-outline"
              rightSlot={
                <ErpButton
                  title={showQuickPurchase ? 'Close' : '+ Purchase Stock'}
                  icon={showQuickPurchase ? 'close-outline' : 'add-outline'}
                  variant={showQuickPurchase ? 'outline' : 'primary'}
                  style={styles.smallBtn}
                  onPress={() => setShowQuickPurchase((v) => !v)}
                />
              }
            >
              {showQuickPurchase ? (
                <View style={styles.formWrap}>
                  <Text style={styles.fieldLbl}>1) Select Supplier</Text>
                  <SegmentedBar
                    value={qpSupplierId}
                    onChange={setQpSupplierId}
                    options={suppliers.map((s) => ({ value: s.id, label: s.name }))}
                  />

                  <Text style={styles.fieldLbl}>2) Select Battery Model</Text>
                  <SegmentedBar
                    value={qpProductId}
                    onChange={(nextId) => {
                      setQpProductId(nextId);
                      const found = products.find((p) => p.id === nextId);
                      if (found) {
                        setQpUnitCost(String(found.purchasePrice));
                        setQpWarrantyMonths(String(found.warrantyMonths));
                      }
                    }}
                    options={products.map((p) => ({
                      value: p.id,
                      label: `${p.name} (${p.shopStockQty})`,
                    }))}
                  />

                  <View style={styles.twoCol}>
                    <View style={{ flex: 1 }}>
                      <ErpInput
                        label="Purchase Quantity *"
                        value={qpQty}
                        onChangeText={(v) => setQpQty(v.replace(/[^0-9]/g, ''))}
                        keyboardType="numeric"
                        placeholder="e.g. 10 or 50"
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <ErpInput
                        label="Unit Cost ₹"
                        value={qpUnitCost}
                        onChangeText={setQpUnitCost}
                        keyboardType="numeric"
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <ErpInput
                        label="Warranty (Months)"
                        value={qpWarrantyMonths}
                        onChangeText={(v) => setQpWarrantyMonths(v.replace(/[^0-9]/g, ''))}
                        keyboardType="numeric"
                      />
                    </View>
                  </View>

                  <ErpInput
                    label="Serials / Barcodes (optional — leave blank to auto-generate)"
                    value={qpBarcodes}
                    onChangeText={setQpBarcodes}
                    autoCapitalize="characters"
                    placeholder="Leave empty for auto-serials, or comma-separated barcodes"
                  />

                  <Text style={styles.fieldLbl}>Payment Method &amp; Paid Amount</Text>
                  <SegmentedBar
                    value={qpMethod}
                    onChange={(nextMethod) => {
                      setQpMethod(nextMethod);
                      if (nextMethod === 'CREDIT') {
                        setQpPaid('0');
                      } else {
                        setQpPaid(String(qpEstimatedCost));
                      }
                    }}
                    options={PAYMENT_METHOD_OPTIONS}
                  />
                  <View style={styles.twoCol}>
                    <View style={{ flex: 1 }}>
                      <ErpInput
                        label={`Paid Now ₹ (Bill: ${formatCurrency(qpEstimatedCost)})`}
                        value={qpPaid}
                        onChangeText={setQpPaid}
                        keyboardType="numeric"
                      />
                    </View>
                    {qpCreditDue > 0 ? (
                      <View style={{ justifyContent: 'flex-end', paddingBottom: 4 }}>
                        <StatusPill
                          label={`Credit Due: ${formatCurrency(qpCreditDue)}`}
                          tone="warning"
                        />
                      </View>
                    ) : null}
                  </View>

                  <ErpButton
                    title={`Purchase +${qpQty || 0} Units & Add to Live Stock`}
                    icon="checkmark-circle-outline"
                    onPress={() => void handleQuickPurchase()}
                  />
                </View>
              ) : null}
            </ErpCard>
          ) : null}

          {!isDealer ? (
            <ErpCard
              title={`Main Shop Live Stock (${filteredShopStock.length})`}
              subtitle="Live available units per model • automatically increments on purchase and deducts on sale"
              icon="storefront-outline"
            >
              <ErpInput
                label="Search Stock"
                value={stockSearch}
                onChangeText={setStockSearch}
                placeholder="Search battery name, SKU, or brand..."
              />
              <SegmentedBar
                value={stockFilter}
                onChange={setStockFilter}
                options={[
                  { value: 'ALL', label: `All (${shopStock.length})` },
                  { value: 'IN_STOCK', label: 'In Stock' },
                  { value: 'LOW', label: `Low / Out (${summary.lowStockCount})` },
                ]}
              />

              {filteredShopStock.map((item) => {
                const threshold = item.lowStockThreshold ?? 2;
                const tone =
                  item.shopStockQty <= 0
                    ? 'danger'
                    : item.shopStockQty <= threshold
                      ? 'warning'
                      : 'success';
                return (
                  <View key={item.id} style={styles.row}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={styles.rowTitle}>{item.name}</Text>
                      <Text style={styles.rowSub}>
                        {item.company.name} • {item.capacityAh}Ah • {item.warrantyMonths}m warranty • Retail{' '}
                        {formatCurrency(item.retailPrice)}
                      </Text>
                      <Text style={styles.stockMeta}>
                        Dealer Stock: {item.dealerStockQty ?? 0} • Sold: {item.soldQty ?? 0}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 6 }}>
                      <StatusPill
                        label={`${item.shopStockQty} in shop`}
                        tone={tone}
                      />
                      {isAdmin ? (
                        <ErpButton
                          title="+ Buy Stock"
                          variant="secondary"
                          style={styles.smallBtn}
                          onPress={() => openPurchaseForProduct(item)}
                        />
                      ) : null}
                    </View>
                  </View>
                );
              })}
            </ErpCard>
          ) : null}

          <ErpCard
            title={isDealer ? 'My Allocated Live Dealer Stock' : 'Per-Dealer Stock Tracking'}
            subtitle="Separate stock ledger per dealer • deducts when dealer bills a customer"
            icon="git-network-outline"
          >
            {dealerStock.length === 0 ? (
              <Text style={styles.rowSub}>No dealer stock records yet.</Text>
            ) : (
              dealerStock.map((row) => (
                <View key={row.id} style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>{row.product.name}</Text>
                    <Text style={styles.rowSub}>
                      {row.dealer ? `${row.dealer.name} (${row.dealer.code})` : row.product.company.name}
                    </Text>
                  </View>
                  <StatusPill
                    label={`${row.quantity} units`}
                    tone={row.quantity > 0 ? 'info' : 'danger'}
                  />
                </View>
              ))
            )}
          </ErpCard>

          <ErpCard
            title={`Live Stock Movements (${movements.length})`}
            subtitle="+ Added by Purchase • - Deducted by Retail Bill / Dealer Transfer"
            icon="swap-vertical-outline"
          >
            {movements.length === 0 ? (
              <Text style={styles.rowSub}>No stock movements recorded yet.</Text>
            ) : (
              movements.map((m) => (
                <View key={m.id} style={styles.row}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.rowTitle}>{m.productName}</Text>
                    <Text style={styles.rowSub}>
                      {m.docNumber} • {m.partyName} • {formatDateTime(m.date)}
                    </Text>
                  </View>
                  <StatusPill
                    label={
                      m.qtyChange > 0
                        ? `+${m.qtyChange} IN`
                        : `${m.qtyChange} ${m.type === 'DEALER_TRANSFER' ? 'TRF' : 'SOLD'}`
                    }
                    tone={m.qtyChange > 0 ? 'success' : m.type === 'DEALER_TRANSFER' ? 'info' : 'warning'}
                  />
                </View>
              ))
            )}
          </ErpCard>
        </>
      ) : null}

      {section === 'units' ? (
        <>
          <ErpCard
            title="Manufacturer Barcode Generator"
            subtitle="Create barcodes for manufactured batteries — print stickers & optionally add straight to stock"
            icon="barcode-outline"
            rightSlot={
              <ErpButton
                title={showBarcodeGen ? 'Hide' : '+ Generate'}
                variant={showBarcodeGen ? 'outline' : 'primary'}
                style={styles.smallBtn}
                onPress={() => setShowBarcodeGen((v) => !v)}
              />
            }
          >
            {showBarcodeGen ? (
              <View style={styles.formWrap}>
                <Text style={styles.fieldLbl}>1) Battery Model (for label &amp; stock)</Text>
                <SegmentedBar
                  value={genProductId}
                  onChange={(nextId) => {
                    setGenProductId(nextId);
                    const found = products.find((p) => p.id === nextId);
                    if (found) {
                      setGenPrefix(
                        (found.sku || 'MFG')
                          .replace(/[^A-Za-z0-9-]/g, '')
                          .toUpperCase()
                          .slice(0, 8),
                      );
                    }
                  }}
                  options={products.map((p) => ({ value: p.id, label: p.name }))}
                />

                <View style={styles.twoCol}>
                  <View style={{ flex: 1, minWidth: 140 }}>
                    <ErpInput
                      label="Barcode Prefix"
                      value={genPrefix}
                      onChangeText={setGenPrefix}
                      autoCapitalize="characters"
                      placeholder="EXD55 or MFG"
                    />
                  </View>
                  <View style={{ flex: 1, minWidth: 140 }}>
                    <ErpInput
                      label="Quantity (1 - 50)"
                      value={genQty}
                      onChangeText={(v) => setGenQty(v.replace(/[^0-9]/g, ''))}
                      keyboardType="numeric"
                      placeholder="5"
                    />
                  </View>
                </View>

                <ErpInput
                  label="Custom Barcodes (optional, comma-separated)"
                  value={genCustomCodes}
                  onChangeText={setGenCustomCodes}
                  autoCapitalize="characters"
                  placeholder="Leave blank to auto-generate, or enter custom codes..."
                />

                <View style={styles.twoCol}>
                  <ErpButton
                    title="Generate Stickers Only"
                    icon="barcode-outline"
                    variant="secondary"
                    style={{ flex: 1, minWidth: 170 }}
                    onPress={() => void handleGenerateManufacturerBarcodes(false)}
                  />
                  {isAdmin ? (
                    <ErpButton
                      title="Generate & Add to Stock"
                      icon="add-circle-outline"
                      style={{ flex: 1, minWidth: 170 }}
                      onPress={() => void handleGenerateManufacturerBarcodes(true)}
                    />
                  ) : null}
                </View>
              </View>
            ) : null}

            {generatedStickers.length > 0 ? (
              <View style={{ gap: 10, marginTop: 4 }}>
                <View style={styles.genHeaderRow}>
                  <Text style={styles.rowTitle}>
                    Generated Barcode Stickers ({generatedStickers.length})
                  </Text>
                  {generatedPrintUrl ? (
                    <ErpButton
                      title={`Print All (${generatedStickers.length})`}
                      icon="print-outline"
                      style={styles.smallBtn}
                      onPress={() => void Linking.openURL(generatedPrintUrl)}
                    />
                  ) : null}
                </View>
                <View style={styles.stickerGrid}>
                  {generatedStickers.map((st) => (
                    <View key={st.code} style={styles.stickerCard}>
                      <Text style={styles.stickerBrand} numberOfLines={1}>
                        {st.companyName} • {st.warrantyMonths}m
                      </Text>
                      <Text style={styles.rowSub} numberOfLines={1}>
                        {st.productName}
                      </Text>
                      <Image
                        source={{ uri: st.barcodeDataUrl }}
                        style={styles.barcodeLabelImg}
                        resizeMode="contain"
                      />
                      {Platform.OS === 'web' ? (
                        <ErpButton
                          title="Download PNG"
                          icon="download-outline"
                          variant="outline"
                          style={styles.smallBtn}
                          onPress={() => handleDownloadBarcodePng(st.code, st.barcodeDataUrl)}
                        />
                      ) : null}
                    </View>
                  ))}
                </View>
              </View>
            ) : null}
          </ErpCard>

          <ErpCard
            title="Find Battery by Barcode or Serial"
            subtitle="Track every battery across Shop Stock, Dealer Stock & Sold Customers"
            icon="search-outline"
            rightSlot={
              <ErpButton
                title="Scan Barcode"
                icon="scan-outline"
                variant="secondary"
                style={styles.smallBtn}
                onPress={() => setScannerOpen(true)}
              />
            }
          >
            <ErpInput
              label="Search Battery Barcode or Serial Number"
              value={unitSearch}
              onChangeText={setUnitSearch}
              placeholder="Scan barcode or type serial (e.g. EXD55)"
            />
            <SegmentedBar
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: 'ALL', label: 'All Units' },
                { value: 'IN_SHOP_STOCK', label: 'In Shop' },
                { value: 'WITH_DEALER', label: 'With Dealer' },
                { value: 'SOLD_TO_CUSTOMER', label: 'Sold' },
              ]}
            />
          </ErpCard>

          {selectedBarcode ? (
            <ErpCard
              title="Battery Barcode Sticker"
              subtitle={`${selectedBarcode.companyName ?? ''} • ${selectedBarcode.productName}`}
              icon="barcode-outline"
              style={styles.qrCard}
            >
              <Image
                source={{ uri: selectedBarcode.barcodeDataUrl }}
                style={styles.barcodeLabelImg}
                resizeMode="contain"
              />
              <Text style={styles.rowSub}>
                Barcode: {selectedBarcode.barcode} • Serial: {selectedBarcode.serialNumber}
              </Text>
              <View style={styles.qrActions}>
                {Platform.OS === 'web' ? (
                  <ErpButton
                    title="Download PNG"
                    icon="download-outline"
                    style={{ flex: 1 }}
                    onPress={() =>
                      handleDownloadBarcodePng(selectedBarcode.barcode, selectedBarcode.barcodeDataUrl)
                    }
                  />
                ) : null}
                {selectedBarcode.printUrl ? (
                  <ErpButton
                    title="Print Sticker"
                    icon="print-outline"
                    variant="secondary"
                    style={{ flex: 1 }}
                    onPress={() => void Linking.openURL(selectedBarcode.printUrl!)}
                  />
                ) : null}
                <ErpButton
                  title="Close"
                  variant="outline"
                  onPress={() => setSelectedBarcode(null)}
                />
              </View>
            </ErpCard>
          ) : null}

          <ErpCard title={`Battery Units (${units.length})`} icon="cube-outline">
            {units.map((u) => (
              <View key={u.id} style={styles.row}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.rowTitle}>
                    {u.barcode || u.serialNumber}
                  </Text>
                  <Text style={styles.rowSub}>
                    {u.product.name} • Serial: {u.serialNumber}
                  </Text>
                  <Text style={styles.rowSub}>
                    Location: {u.locationType}
                    {u.dealer ? ` (${u.dealer.name})` : ''}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 6 }}>
                  <StatusPill
                    label={u.status}
                    tone={
                      u.status === 'IN_SHOP_STOCK'
                        ? 'success'
                        : u.status === 'WITH_DEALER'
                          ? 'info'
                          : 'warning'
                    }
                  />
                  <ErpButton
                    title="Barcode"
                    icon="barcode-outline"
                    variant="secondary"
                    style={styles.smallBtn}
                    onPress={() => void handleShowBarcode(u.serialNumber)}
                  />
                </View>
              </View>
            ))}
          </ErpCard>
        </>
      ) : null}

      {section === 'products' ? (
        <>
          {isAdmin ? (
            <ErpCard
              title="Battery Product Catalog"
              subtitle="Add battery models with purchase, wholesale, retail prices & warranty"
              icon="layers-outline"
              rightSlot={
                <ErpButton
                  title={showAddProduct ? 'Close' : '+ Add Model'}
                  variant={showAddProduct ? 'outline' : 'primary'}
                  style={styles.smallBtn}
                  onPress={() => setShowAddProduct((v) => !v)}
                />
              }
            >
              {showAddProduct ? (
                <View style={styles.formWrap}>
                  <Text style={styles.rowSub}>
                    Select Company: {companies.find((c) => c.id === prodCompanyId)?.name ?? ''}
                  </Text>
                  <SegmentedBar
                    value={prodCompanyId}
                    onChange={setProdCompanyId}
                    options={companies.map((c) => ({ value: c.id, label: c.name }))}
                  />
                  <ErpInput label="Product Name" value={prodName} onChangeText={setProdName} placeholder="Exide Xpress XP800" />
                  <ErpInput label="SKU / Model Code" value={prodSku} onChangeText={setProdSku} placeholder="EXD-XP800" />
                  <View style={styles.twoCol}>
                    <View style={{ flex: 1 }}>
                      <ErpInput label="Capacity (Ah)" value={prodCap} onChangeText={setProdCap} keyboardType="numeric" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <ErpInput label="Warranty (Months)" value={prodWarranty} onChangeText={setProdWarranty} keyboardType="numeric" />
                    </View>
                  </View>
                  <View style={styles.twoCol}>
                    <View style={{ flex: 1 }}>
                      <ErpInput label="Purchase ₹" value={prodPurchase} onChangeText={setProdPurchase} keyboardType="numeric" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <ErpInput label="Wholesale ₹" value={prodWholesale} onChangeText={setProdWholesale} keyboardType="numeric" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <ErpInput label="Retail ₹" value={prodRetail} onChangeText={setProdRetail} keyboardType="numeric" />
                    </View>
                  </View>
                  <ErpButton title="Save Battery Product" icon="checkmark-outline" onPress={() => void handleCreateProduct()} />
                </View>
              ) : null}

              {products.map((p) => (
                <View key={p.id} style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>{p.name}</Text>
                    <Text style={styles.rowSub}>
                      {p.company.name} • {p.capacityAh}Ah/{p.voltage}V • {p.warrantyMonths}m warranty
                    </Text>
                    <Text style={styles.rowSub}>
                      Buy {formatCurrency(p.purchasePrice)} • Wholesale {formatCurrency(p.wholesalePrice)} • Retail {formatCurrency(p.retailPrice)}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 6 }}>
                    <StatusPill label={`${p.shopStockQty} shop`} tone={p.shopStockQty > 0 ? 'success' : 'danger'} />
                    <ErpButton
                      title="+ Stock"
                      variant="secondary"
                      style={styles.smallBtn}
                      onPress={() => openPurchaseForProduct(p)}
                    />
                  </View>
                </View>
              ))}
            </ErpCard>
          ) : (
            <ErpCard title="Battery Catalog" icon="layers-outline">
              {products.map((p) => (
                <View key={p.id} style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>{p.name}</Text>
                    <Text style={styles.rowSub}>
                      {p.company.name} • {p.capacityAh}Ah/{p.voltage}V • {p.warrantyMonths}m warranty
                    </Text>
                    <Text style={styles.rowSub}>Retail {formatCurrency(p.retailPrice)}</Text>
                  </View>
                </View>
              ))}
            </ErpCard>
          )}
        </>
      ) : null}

      {section === 'companies' ? (
        <ErpCard
          title="Battery Manufacturers"
          icon="business-outline"
          rightSlot={
            isAdmin ? (
              <ErpButton
                title={showAddCompany ? 'Close' : '+ Add Company'}
                variant={showAddCompany ? 'outline' : 'primary'}
                style={styles.smallBtn}
                onPress={() => setShowAddCompany((v) => !v)}
              />
            ) : undefined
          }
        >
          {isAdmin && showAddCompany ? (
            <View style={styles.formWrap}>
              <ErpInput label="Company Name" value={compName} onChangeText={setCompName} placeholder="SF Sonic" />
              <ErpInput label="Short Code" value={compCode} onChangeText={setCompCode} placeholder="SFS" />
              <ErpButton title="Save Company" icon="checkmark-outline" onPress={() => void handleCreateCompany()} />
            </View>
          ) : null}

          {companies.map((c) => (
            <View key={c.id} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{c.name}</Text>
                <Text style={styles.rowSub}>Code: {c.code}</Text>
              </View>
              <StatusPill label={`${c._count?.products ?? 0} models`} tone="info" />
            </View>
          ))}
        </ErpCard>
      ) : null}

      <QrScannerModal
        visible={scannerOpen}
        title="Scan Battery Barcode"
        onClose={() => setScannerOpen(false)}
        onScanned={(code) => {
          setUnitSearch(code);
          void handleShowBarcode(code);
        }}
      />
    </ErpScreen>
  );
}

const styles = StyleSheet.create({
  kpiRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  qrCard: { alignItems: 'center' },
  qrImg: { width: 210, height: 210, borderRadius: 14, alignSelf: 'center' },
  barcodeLabelImg: { width: '100%', maxWidth: 260, height: 80, alignSelf: 'center', backgroundColor: '#FFFFFF' },
  genHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  stickerGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stickerCard: {
    minWidth: 220,
    flexGrow: 1,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: ErpColors.border,
    borderRadius: 12,
    padding: 10,
    alignItems: 'center',
    gap: 6,
  },
  stickerBrand: { fontSize: 11, fontWeight: '800', color: ErpColors.primaryDark, textTransform: 'uppercase' },
  qrActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, width: '100%' },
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
  msg: { flex: 1, fontSize: 13, fontWeight: '700' },
  fieldLbl: { fontSize: 12, fontWeight: '700', color: ErpColors.textSecondary },
  formWrap: {
    gap: 10,
    backgroundColor: ErpColors.surfaceMuted,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: ErpColors.border,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: ErpColors.border,
    gap: 8,
  },
  rowTitle: { fontSize: 14, fontWeight: '700', color: ErpColors.textPrimary },
  rowSub: { fontSize: 12, color: ErpColors.textSecondary },
  stockMeta: { fontSize: 11, fontWeight: '700', color: ErpColors.primaryDark },
  twoCol: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  smallBtn: { paddingVertical: 6, paddingHorizontal: 11 },
});
