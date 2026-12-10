import { USER_ROLES } from '@batterypro/shared';
import { useCallback, useEffect, useState } from 'react';
import { Image, Linking, Platform, StyleSheet, Text, View } from 'react-native';

import { ErpButton } from '@/components/ErpButton';
import { ErpCard } from '@/components/ErpCard';
import { ErpInput } from '@/components/ErpInput';
import { ErpScreen } from '@/components/ErpScreen';
import { QrScannerModal } from '@/components/QrScannerModal';
import { SegmentedBar, formatCurrency } from '@/components/SegmentedBar';
import { StatusPill } from '@/components/StatusPill';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/services/api';
import { ErpColors } from '@/theme/colors';

type Section = 'stock' | 'units' | 'products' | 'companies';
type UnitStatusFilter = 'ALL' | 'IN_SHOP_STOCK' | 'WITH_DEALER' | 'SOLD_TO_CUSTOMER';

interface Company {
  id: string;
  name: string;
  code: string;
  _count?: { products: number };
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
  company: { id: string; name: string };
}

interface DealerStockRow {
  id: string;
  quantity: number;
  dealer?: { id: string; name: string; code: string };
  product: { id: string; name: string; sku: string; company: { name: string } };
}

interface UnitRow {
  id: string;
  serialNumber: string;
  qrCodeId: string;
  status: string;
  locationType: string;
  product: { name: string; company: { name: string } };
  dealer?: { name: string } | null;
}

interface QrPayload {
  serialNumber: string;
  qrCodeId: string;
  publicWarrantyUrl: string;
  qrDataUrl: string;
  productName: string;
}

export default function InventoryScreen() {
  const { token, user } = useAuth();
  const isAdmin = user?.role === USER_ROLES.ADMIN;
  const isDealer = user?.role === USER_ROLES.DEALER;

  const [section, setSection] = useState<Section>('stock');
  const [companies, setCompanies] = useState<Company[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [shopStock, setShopStock] = useState<Product[]>([]);
  const [dealerStock, setDealerStock] = useState<DealerStockRow[]>([]);
  const [units, setUnits] = useState<UnitRow[]>([]);
  const [unitSearch, setUnitSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<UnitStatusFilter>('ALL');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [selectedQr, setSelectedQr] = useState<QrPayload | null>(null);
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [showAddCompany, setShowAddCompany] = useState(false);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  // Admin forms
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

      const [inv, prods, comps, unitList] = await Promise.all([
        apiRequest<{ shopInventory: Product[]; dealerInventory: DealerStockRow[] }>(
          '/api/inventory',
          { token },
        ),
        apiRequest<Product[]>('/api/products', { token }),
        apiRequest<Company[]>('/api/companies', { token }),
        apiRequest<UnitRow[]>(`/api/units${query}`, { token }),
      ]);
      setShopStock(inv.shopInventory);
      setDealerStock(inv.dealerInventory);
      setProducts(prods);
      setCompanies(comps);
      if (!prodCompanyId && comps.length > 0) setProdCompanyId(comps[0].id);
      setUnits(unitList);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Failed to load inventory');
    } finally {
      setLoading(false);
    }
  }, [token, unitSearch, statusFilter, prodCompanyId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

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
      setMsg('Battery company added.');
      await loadAll();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Failed to create company');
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
      setMsg('Battery product added with configurable warranty duration.');
      await loadAll();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Failed to create product');
    }
  }

  async function handleShowQr(code: string) {
    if (!token) return;
    try {
      const qr = await apiRequest<QrPayload>(`/api/units/${encodeURIComponent(code)}/qr`, {
        token,
      });
      setSelectedQr(qr);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Failed to load QR code');
    }
  }

  function handleDownloadQr(qr: QrPayload) {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const link = document.createElement('a');
    link.href = qr.qrDataUrl;
    link.download = `${qr.serialNumber}-QR.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  return (
    <ErpScreen refreshing={loading} onRefresh={() => void loadAll()}>
      <SegmentedBar
        value={section}
        onChange={setSection}
        options={[
          { value: 'stock', label: isDealer ? 'My Dealer Stock' : 'Shop & Dealer Stock' },
          { value: 'units', label: 'Serials & QR Labels' },
          { value: 'products', label: `Products (${products.length})` },
          { value: 'companies', label: `Companies (${companies.length})` },
        ]}
      />

      {msg ? (
        <ErpCard>
          <Text style={styles.msg}>{msg}</Text>
        </ErpCard>
      ) : null}

      {section === 'stock' ? (
        <>
          {!isDealer ? (
            <ErpCard
              title="Main Shop Stock"
              subtitle="Tracked separately from all dealers • never negative"
              icon="storefront-outline"
            >
              {shopStock.map((item) => (
                <View key={item.id} style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>{item.name}</Text>
                    <Text style={styles.rowSub}>
                      {item.company.name} • {item.capacityAh}Ah • {item.warrantyMonths}m warranty
                    </Text>
                  </View>
                  <StatusPill
                    label={`${item.shopStockQty} in shop`}
                    tone={item.shopStockQty > 0 ? 'success' : 'danger'}
                  />
                </View>
              ))}
            </ErpCard>
          ) : null}

          <ErpCard
            title={isDealer ? 'My Allocated Dealer Stock' : 'Per-Dealer Stock Tracking'}
            subtitle="Separate stock ledger per dealer"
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
                  <StatusPill label={`${row.quantity} units`} tone="info" />
                </View>
              ))
            )}
          </ErpCard>
        </>
      ) : null}

      {section === 'units' ? (
        <>
          <ErpCard
            title="Find Physical Battery Unit"
            subtitle="Filter by status, search serials, or scan QR"
            icon="barcode-outline"
            rightSlot={
              <ErpButton
                title="Scan QR"
                icon="scan-outline"
                variant="secondary"
                style={styles.smallBtn}
                onPress={() => setScannerOpen(true)}
              />
            }
          >
            <ErpInput
              label="Search Serial Number or Permanent QR ID"
              value={unitSearch}
              onChangeText={setUnitSearch}
              placeholder="EXD55 or BPRO-QR"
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

          {selectedQr ? (
            <ErpCard
              title="Permanent Battery QR Sticker"
              subtitle={`${selectedQr.productName} • ${selectedQr.serialNumber}`}
              icon="qr-code-outline"
              style={styles.qrCard}
            >
              <Image source={{ uri: selectedQr.qrDataUrl }} style={styles.qrImg} />
              <Text style={styles.rowSub}>QR ID: {selectedQr.qrCodeId}</Text>
              <View style={styles.qrActions}>
                {Platform.OS === 'web' ? (
                  <ErpButton
                    title="Download QR PNG"
                    icon="download-outline"
                    style={{ flex: 1 }}
                    onPress={() => handleDownloadQr(selectedQr)}
                  />
                ) : null}
                <ErpButton
                  title="Open Public Page"
                  icon="open-outline"
                  variant="secondary"
                  style={{ flex: 1 }}
                  onPress={() => void Linking.openURL(selectedQr.publicWarrantyUrl)}
                />
                <ErpButton
                  title="Close"
                  variant="outline"
                  onPress={() => setSelectedQr(null)}
                />
              </View>
            </ErpCard>
          ) : null}

          <ErpCard title={`Battery Units (${units.length})`} icon="cube-outline">
            {units.map((u) => (
              <View key={u.id} style={styles.row}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.rowTitle}>{u.serialNumber}</Text>
                  <Text style={styles.rowSub}>
                    {u.product.name} • {u.qrCodeId}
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
                    title="QR Label"
                    icon="qr-code-outline"
                    variant="secondary"
                    style={styles.smallBtn}
                    onPress={() => void handleShowQr(u.serialNumber)}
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
              subtitle="Configurable warranty duration per model"
              icon="layers-outline"
              rightSlot={
                <ErpButton
                  title={showAddProduct ? 'Close' : '+ Add Product'}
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
                  <StatusPill label={`${p.shopStockQty} shop`} tone="info" />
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
        title="Scan Battery Unit QR"
        onClose={() => setScannerOpen(false)}
        onScanned={(code) => {
          setUnitSearch(code);
          void handleShowQr(code);
        }}
      />
    </ErpScreen>
  );
}

const styles = StyleSheet.create({
  qrCard: { alignItems: 'center' },
  qrImg: { width: 210, height: 210, borderRadius: 14, alignSelf: 'center' },
  qrActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, width: '100%' },
  msg: { fontSize: 13, fontWeight: '600', color: ErpColors.primaryDark },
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
  twoCol: { flexDirection: 'row', gap: 8 },
  smallBtn: { paddingVertical: 6, paddingHorizontal: 11 },
});
