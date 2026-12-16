import { Ionicons } from '@expo/vector-icons';
import { USER_ROLES } from '@batterypro/shared';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { ErpCard } from '@/components/ErpCard';
import { ErpScreen, KpiTile } from '@/components/ErpScreen';
import { formatCurrency, formatDate } from '@/components/SegmentedBar';
import { StatusPill } from '@/components/StatusPill';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/services/api';
import { ErpColors } from '@/theme/colors';

interface DashboardData {
  role: string;
  dealer?: { name: string; code: string; outstandingBalance: string | number };
  kpis: Record<string, number>;
  unitStatusBreakdown?: Array<{ status: string; count: number }>;
  lowStockProducts?: Array<{
    id: string;
    name: string;
    sku: string;
    shopStockQty: number;
    lowStockThreshold: number;
  }>;
  recentSales?: Array<{
    id: string;
    invoiceNumber: string;
    totalAmount: string | number;
    paymentStatus: string;
    saleChannel: string;
    soldAt?: string;
    customer: { fullName: string };
  }>;
  creditReminders?: Array<{
    invoiceId: string;
    invoiceNumber: string;
    saleId: string;
    customer: { id: string; fullName: string; phone: string };
    totalAmount: number;
    paidAmount: number;
    balanceDue: number;
    dueDate: string | null;
    reminderStatus: 'OVERDUE' | 'DUE_SOON' | 'OPEN';
    daysLeft: number;
  }>;
}

export default function DashboardScreen() {
  const { token, user } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<DashboardData>('/api/dashboard', { token });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useFocusEffect(
    useCallback(() => {
      void loadDashboard();
    }, [loadDashboard]),
  );

  const isDealer = user?.role === USER_ROLES.DEALER;
  const shopQty = data?.kpis.totalShopStock ?? 0;
  const dealerQty = data?.kpis.totalDealerStock ?? 0;
  const totalStock = Math.max(1, shopQty + dealerQty);
  const shopPct = Math.round((shopQty / totalStock) * 100);

  const quickActions = [
    {
      label: 'New Retail Sale',
      sub: 'Bill & activate warranty',
      icon: 'cart-outline' as const,
      route: '/(tabs)/sales',
    },
    {
      label: 'Customers & Bills',
      sub: 'Directory, bills & dues',
      icon: 'people-outline' as const,
      route: '/(tabs)/customers',
    },
    {
      label: 'Scan QR Warranty',
      sub: 'Camera or serial check',
      icon: 'qr-code-outline' as const,
      route: '/(tabs)/warranty',
    },
    {
      label: isDealer ? 'My Stock' : 'Inventory & QR',
      sub: 'Serials & labels',
      icon: 'battery-charging-outline' as const,
      route: '/(tabs)/inventory',
    },
    {
      label: isDealer ? 'Account' : 'Reports & Admin',
      sub: 'Analytics & staff',
      icon: 'bar-chart-outline' as const,
      route: '/(tabs)/more',
    },
  ] as const;

  return (
    <ErpScreen refreshing={loading} onRefresh={() => void loadDashboard()}>
      <View style={styles.hero}>
        <View style={styles.heroTop}>
          <StatusPill label={`${user?.role ?? 'USER'} PORTAL`} tone="info" />
          <Text style={styles.dateText}>{formatDate(new Date())}</Text>
        </View>
        <Text style={styles.heroTitle}>Welcome back, {user?.fullName}</Text>
        <Text style={styles.heroSub}>
          {isDealer && data?.dealer
            ? `${data.dealer.name} (${data.dealer.code}) • Retail Dealer Workspace`
            : 'Real-time Battery Shop Inventory, Dealer Stock, Sales & QR Warranty Overview'}
        </Text>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {loading && !data ? (
        <ActivityIndicator size="large" color={ErpColors.primary} style={{ marginTop: 24 }} />
      ) : data ? (
        <>
          {isDealer ? (
            <View style={styles.kpiGrid}>
              <KpiTile
                label="My Stock Units"
                value={data.kpis.dealerStockQty ?? 0}
                hint="Ready for retail sale"
                icon="battery-full-outline"
                tone="blue"
              />
              <KpiTile
                label="Outstanding Balance"
                value={formatCurrency(data.kpis.outstandingBalance)}
                hint="Payable to main shop"
                icon="wallet-outline"
                tone="amber"
              />
              <KpiTile
                label="Retail Sales"
                value={data.kpis.recentSalesCount ?? 0}
                hint="Invoices issued"
                icon="receipt-outline"
                tone="emerald"
              />
              <KpiTile
                label="Sales Revenue"
                value={formatCurrency(data.kpis.recentSalesAmount)}
                hint="Retail total"
                icon="trending-up-outline"
                tone="blue"
              />
            </View>
          ) : (
            <View style={styles.kpiGrid}>
              <KpiTile
                label="Shop Stock"
                value={`${shopQty} units`}
                hint="In main shop"
                icon="storefront-outline"
                tone="blue"
              />
              <KpiTile
                label="Dealer Stock"
                value={`${dealerQty} units`}
                hint={`Across ${data.kpis.totalDealers ?? 0} dealers`}
                icon="git-network-outline"
                tone="blue"
              />
              <KpiTile
                label="Active Warranties"
                value={data.kpis.activeWarranties ?? 0}
                hint="Customer coverage"
                icon="shield-checkmark-outline"
                tone="emerald"
              />
              <KpiTile
                label="Open Claims"
                value={data.kpis.openClaims ?? 0}
                hint="Pending inspection"
                icon="alert-circle-outline"
                tone="amber"
              />
              <KpiTile
                label="Total Revenue"
                value={formatCurrency(data.kpis.totalRevenue)}
                hint={`Sales ${formatCurrency(data.kpis.grossSales ?? 0)} - Purchases ${formatCurrency(data.kpis.totalPurchases ?? 0)}`}
                icon="cash-outline"
                tone={(data.kpis.totalRevenue ?? 0) >= 0 ? 'emerald' : 'rose'}
              />
              <KpiTile
                label="Dealer Receivables"
                value={formatCurrency(data.kpis.dealerReceivables)}
                hint={`Payables: ${formatCurrency(data.kpis.supplierPayables)}`}
                icon="card-outline"
                tone="rose"
              />
            </View>
          )}

          {!isDealer ? (
            <ErpCard
              title="Stock Split: Shop vs Dealer Network"
              subtitle={`${shopQty} shop units (${shopPct}%) • ${dealerQty} dealer units (${100 - shopPct}%)`}
              icon="pie-chart-outline"
            >
              <View style={styles.splitTrack}>
                <View style={[styles.splitShop, { width: `${shopPct}%` }]} />
              </View>
              <View style={styles.legendRow}>
                <View style={styles.legendItem}>
                  <View style={[styles.dot, { backgroundColor: ErpColors.primary }]} />
                  <Text style={styles.legendText}>Shop Stock ({shopQty})</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={[styles.dot, { backgroundColor: '#93C5FD' }]} />
                  <Text style={styles.legendText}>Dealer Stock ({dealerQty})</Text>
                </View>
              </View>
            </ErpCard>
          ) : null}

          <ErpCard title="Quick Actions" subtitle="Jump straight to frequent workflows" icon="flash-outline">
            <View style={styles.actionsGrid}>
              {quickActions.map((act) => (
                <Pressable
                  key={act.label}
                  onPress={() => router.push(act.route as never)}
                  style={({ pressed }) => [styles.actionTile, pressed && styles.actionPressed]}
                >
                  <View style={styles.actionIcon}>
                    <Ionicons name={act.icon} size={20} color={ErpColors.primary} />
                  </View>
                  <Text style={styles.actionTitle}>{act.label}</Text>
                  <Text style={styles.actionSub}>{act.sub}</Text>
                </Pressable>
              ))}
            </View>
          </ErpCard>

          {data.creditReminders && data.creditReminders.length > 0 ? (
            <ErpCard
              title={`Customer Credit Reminders (${data.creditReminders.length})`}
              subtitle={`Pending Customer Credit: ${formatCurrency(data.kpis.customerCreditDue ?? 0)}`}
              icon="alarm-outline"
            >
              {data.creditReminders.map((rem) => {
                const digits = rem.customer.phone.replace(/[^0-9]/g, '');
                const waPhone = digits.length === 10 ? `91${digits}` : digits;
                const waText = `Hello ${rem.customer.fullName}, payment reminder for Bill ${rem.invoiceNumber}. Credit Balance Due: ₹${rem.balanceDue.toFixed(2)}${rem.dueDate ? ` (Due: ${formatDate(rem.dueDate)})` : ''}.`;
                return (
                  <View key={rem.invoiceId} style={styles.listRow}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={styles.rowTitle}>
                        {rem.customer.fullName} ({rem.invoiceNumber})
                      </Text>
                      <Text style={styles.rowSub}>
                        {rem.customer.phone}
                        {rem.dueDate ? ` • Due ${formatDate(rem.dueDate)}` : ''}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 4 }}>
                      <Text style={[styles.amount, { color: ErpColors.dangerText }]}>
                        {formatCurrency(rem.balanceDue)}
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                        <StatusPill
                          label={
                            rem.reminderStatus === 'OVERDUE'
                              ? 'OVERDUE'
                              : rem.reminderStatus === 'DUE_SOON'
                                ? 'DUE SOON'
                                : 'CREDIT'
                          }
                          tone={rem.reminderStatus === 'OVERDUE' ? 'danger' : 'warning'}
                        />
                        <Pressable
                          onPress={() =>
                            void Linking.openURL(
                              `https://wa.me/${waPhone}?text=${encodeURIComponent(waText)}`,
                            )
                          }
                        >
                          <Ionicons name="logo-whatsapp" size={18} color={ErpColors.successText} />
                        </Pressable>
                      </View>
                    </View>
                  </View>
                );
              })}
            </ErpCard>
          ) : null}

          {!isDealer && data.lowStockProducts && data.lowStockProducts.length > 0 ? (
            <ErpCard
              title="Low Shop Stock Alerts"
              subtitle="Models at or below minimum threshold"
              icon="warning-outline"
            >
              {data.lowStockProducts.map((p) => (
                <View key={p.id} style={styles.listRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>{p.name}</Text>
                    <Text style={styles.rowSub}>SKU: {p.sku}</Text>
                  </View>
                  <StatusPill
                    label={`${p.shopStockQty} left (min ${p.lowStockThreshold})`}
                    tone={p.shopStockQty === 0 ? 'danger' : 'warning'}
                  />
                </View>
              ))}
            </ErpCard>
          ) : null}

          <ErpCard
            title="Business Analytics • Monthly Selling Ratio"
            subtitle="Monthly sales share (%) & revenue trend"
            icon="bar-chart-outline"
          >
            {(() => {
              const salesList = data.recentSales ?? [];
              if (salesList.length === 0) {
                return <Text style={styles.rowSub}>No monthly sales data recorded yet.</Text>;
              }
              const monthMap = new Map<string, { label: string; sortKey: string; total: number; count: number }>();
              for (const sale of salesList) {
                const d = new Date(sale.soldAt ?? Date.now());
                if (Number.isNaN(d.getTime())) continue;
                const y = d.getFullYear();
                const m = d.getMonth();
                const key = `${y}-${String(m + 1).padStart(2, '0')}`;
                const label = d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
                const prev = monthMap.get(key) ?? { label, sortKey: key, total: 0, count: 0 };
                prev.total += Number(sale.totalAmount ?? 0);
                prev.count += 1;
                monthMap.set(key, prev);
              }
              const months = Array.from(monthMap.values())
                .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
                .slice(-6);
              if (months.length === 0) {
                return <Text style={styles.rowSub}>No dated sales available for chart.</Text>;
              }
              const maxTotal = Math.max(1, ...months.map((m) => m.total));
              const grandTotal = Math.max(
                1,
                months.reduce((sum, m) => sum + m.total, 0),
              );
              return (
                <View style={styles.chartWrap}>
                  <View style={styles.chartBarsRow}>
                    {months.map((m) => {
                      const barPct = Math.max(12, Math.round((m.total / maxTotal) * 100));
                      const sharePct = Math.round((m.total / grandTotal) * 100);
                      return (
                        <View key={m.sortKey} style={styles.chartCol}>
                          <Text style={styles.chartPct}>{sharePct}%</Text>
                          <View style={styles.chartTrack}>
                            <View style={[styles.chartFill, { height: `${barPct}%` }]} />
                          </View>
                          <Text style={styles.chartMonth}>{m.label}</Text>
                          <Text style={styles.chartAmt}>{formatCurrency(m.total)}</Text>
                          <Text style={styles.chartCount}>{m.count} bills</Text>
                        </View>
                      );
                    })}
                  </View>
                </View>
              );
            })()}
          </ErpCard>
        </>
      ) : null}
    </ErpScreen>
  );
}

const styles = StyleSheet.create({
  hero: {
    backgroundColor: ErpColors.navy,
    borderRadius: 22,
    padding: 20,
    gap: 8,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  dateText: {
    fontSize: 12,
    color: '#93C5FD',
    fontWeight: '600',
  },
  heroTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  chartWrap: {
    paddingTop: 8,
  },
  chartBarsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-around',
    gap: 10,
  },
  chartCol: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  chartPct: {
    fontSize: 11,
    fontWeight: '800',
    color: ErpColors.primaryDark,
  },
  chartTrack: {
    width: '100%',
    maxWidth: 42,
    height: 120,
    backgroundColor: ErpColors.primarySoft,
    borderRadius: 10,
    justifyContent: 'flex-end',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
  },
  chartFill: {
    width: '100%',
    backgroundColor: ErpColors.primary,
    borderRadius: 8,
  },
  chartMonth: {
    fontSize: 12,
    fontWeight: '700',
    color: ErpColors.textPrimary,
  },
  chartAmt: {
    fontSize: 11,
    fontWeight: '700',
    color: ErpColors.textSecondary,
  },
  chartCount: {
    fontSize: 10,
    color: ErpColors.textMuted,
  },
  heroSub: {
    fontSize: 13,
    color: '#DBEAFE',
  },
  error: {
    backgroundColor: ErpColors.dangerBg,
    color: ErpColors.dangerText,
    padding: 12,
    borderRadius: 12,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  splitTrack: {
    height: 12,
    borderRadius: 999,
    backgroundColor: '#93C5FD',
    overflow: 'hidden',
  },
  splitShop: {
    height: '100%',
    backgroundColor: ErpColors.primary,
  },
  legendRow: {
    flexDirection: 'row',
    gap: 16,
    flexWrap: 'wrap',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 999,
  },
  legendText: {
    fontSize: 12,
    fontWeight: '600',
    color: ErpColors.textSecondary,
  },
  actionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  actionTile: {
    flex: 1,
    minWidth: 145,
    backgroundColor: ErpColors.surfaceMuted,
    borderWidth: 1,
    borderColor: ErpColors.border,
    borderRadius: 14,
    padding: 12,
    gap: 5,
  },
  actionPressed: {
    backgroundColor: ErpColors.primarySoft,
    borderColor: ErpColors.primaryBorder,
  },
  actionIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: ErpColors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: ErpColors.textPrimary,
  },
  actionSub: {
    fontSize: 11,
    color: ErpColors.textMuted,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: ErpColors.border,
    gap: 10,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: ErpColors.primarySoft,
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 13,
    fontWeight: '800',
    color: ErpColors.primaryDark,
  },
  rowTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: ErpColors.textPrimary,
  },
  rowSub: {
    fontSize: 12,
    color: ErpColors.textSecondary,
  },
  amount: {
    fontSize: 14,
    fontWeight: '800',
    color: ErpColors.primaryDark,
  },
});
