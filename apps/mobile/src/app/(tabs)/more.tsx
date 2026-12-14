import { USER_ROLES } from '@batterypro/shared';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';

import { ErpButton } from '@/components/ErpButton';
import { ErpCard } from '@/components/ErpCard';
import { ErpInput } from '@/components/ErpInput';
import { ErpScreen, KpiTile } from '@/components/ErpScreen';
import { SegmentedBar, formatCurrency } from '@/components/SegmentedBar';
import { StatusPill } from '@/components/StatusPill';
import { useAuth } from '@/context/AuthContext';
import { API_BASE_URL, apiRequest } from '@/services/api';
import { ErpColors } from '@/theme/colors';

interface ReportsPayload {
  revenueSummary?: {
    grossSales: number;
    totalPurchases: number;
    netRevenue: number;
    salesCount: number;
    purchaseCount: number;
  };
  salesByChannel: Array<{ channel: string; count: number; totalAmount: number }>;
  stockValuation: { shopCostValue: number; shopRetailValue: number; totalShopUnits: number };
  dealerSummary: Array<{ id: string; name: string; code: string; outstandingBalance: number; stockUnits: number }>;
}

interface UserRow {
  id: string;
  fullName: string;
  email: string;
  role: string;
  isActive: boolean;
}

interface SupplierRow {
  id: string;
  name: string;
  code: string;
  phone: string;
  outstandingPayable: string | number;
}

export default function ReportsAndAdminScreen() {
  const { token, user, logout } = useAuth();
  const isAdmin = user?.role === USER_ROLES.ADMIN;
  const isDealer = user?.role === USER_ROLES.DEALER;

  const [reports, setReports] = useState<ReportsPayload | null>(null);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPass, setNewPass] = useState('');
  const [newAdminPin, setNewAdminPin] = useState('');
  const [newRole, setNewRole] = useState<'STAFF' | 'ADMIN'>('STAFF');

  const [curPass, setCurPass] = useState('');
  const [curPin, setCurPin] = useState('');
  const [nextAdminPass, setNextAdminPass] = useState('');
  const [nextAdminPin, setNextAdminPin] = useState('');

  const [supName, setSupName] = useState('');
  const [supCode, setSupCode] = useState('');
  const [supPhone, setSupPhone] = useState('');

  const loadData = useCallback(async () => {
    if (!token || isDealer) return;
    setLoading(true);
    try {
      const [rep, supList] = await Promise.all([
        apiRequest<ReportsPayload>('/api/reports', { token }),
        apiRequest<SupplierRow[]>('/api/suppliers', { token }),
      ]);
      setReports(rep);
      setSuppliers(supList);
      if (isAdmin) {
        const userList = await apiRequest<UserRow[]>('/api/auth/users', { token });
        setUsers(userList);
      }
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Failed to load reports');
    } finally {
      setLoading(false);
    }
  }, [token, isAdmin, isDealer]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useFocusEffect(
    useCallback(() => {
      void loadData();
    }, [loadData]),
  );

  async function handleCreateUser() {
    if (!token) return;
    try {
      await apiRequest('/api/auth/users', {
        method: 'POST',
        token,
        body: {
          fullName: newName,
          email: newEmail,
          password: newPass,
          role: newRole,
          adminPin: newRole === 'ADMIN' ? newAdminPin : undefined,
        },
      });
      setNewName('');
      setNewEmail('');
      setNewPass('');
      setNewAdminPin('');
      setMsg(`Created ${newRole} user account.`);
      await loadData();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Failed to create user');
    }
  }

  async function handleUpdateAdminSecurity() {
    if (!token) return;
    try {
      await apiRequest('/api/auth/admin-security', {
        method: 'PATCH',
        token,
        body: {
          currentPassword: curPass,
          currentPin: curPin,
          newPassword: nextAdminPass || undefined,
          newPin: nextAdminPin || undefined,
        },
      });
      setCurPass('');
      setCurPin('');
      setNextAdminPass('');
      setNextAdminPin('');
      setMsg('Admin password & security PIN updated successfully.');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Failed to update Admin security');
    }
  }

  async function handleCreateSupplier() {
    if (!token) return;
    try {
      await apiRequest('/api/suppliers', {
        method: 'POST',
        token,
        body: { name: supName, code: supCode, phone: supPhone },
      });
      setSupName('');
      setSupCode('');
      setSupPhone('');
      setMsg('Supplier added.');
      await loadData();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Failed to add supplier');
    }
  }

  async function handleLogout() {
    await logout();
    router.replace('/login');
  }

  return (
    <ErpScreen refreshing={loading} onRefresh={() => void loadData()}>
      <ErpCard
        title={user?.fullName ?? 'Account'}
        subtitle={user?.email}
        icon="person-circle-outline"
        rightSlot={<StatusPill label={user?.role ?? ''} tone="info" />}
      >
        <View style={styles.actionRow}>
          <ErpButton
            title="Public Warranty Page"
            icon="globe-outline"
            variant="secondary"
            style={{ flex: 1 }}
            onPress={() => void Linking.openURL(`${API_BASE_URL}/warranty`)}
          />
          <ErpButton
            title="Sign Out"
            icon="log-out-outline"
            variant="danger"
            onPress={() => void handleLogout()}
          />
        </View>
      </ErpCard>

      {msg ? (
        <ErpCard>
          <Text style={styles.msg}>{msg}</Text>
        </ErpCard>
      ) : null}

      {!isDealer && reports ? (
        <ErpCard title="Reports & Analytics" subtitle="Live shop valuation & net revenue (Sales − Purchases)" icon="bar-chart-outline">
          {reports.revenueSummary ? (
            <View style={styles.kpiGrid}>
              <KpiTile
                label="Total Revenue (Net)"
                value={formatCurrency(reports.revenueSummary.netRevenue)}
                hint={`Sales ${formatCurrency(reports.revenueSummary.grossSales)} - Purchases ${formatCurrency(reports.revenueSummary.totalPurchases)}`}
                icon="cash-outline"
                tone={reports.revenueSummary.netRevenue >= 0 ? 'emerald' : 'rose'}
              />
            </View>
          ) : null}
          <View style={styles.kpiGrid}>
            <KpiTile
              label="Shop Cost Value"
              value={formatCurrency(reports.stockValuation.shopCostValue)}
              hint={`${reports.stockValuation.totalShopUnits} shop units`}
              icon="cash-outline"
              tone="blue"
            />
            <KpiTile
              label="Shop Retail Value"
              value={formatCurrency(reports.stockValuation.shopRetailValue)}
              hint="Potential retail revenue"
              icon="trending-up-outline"
              tone="emerald"
            />
          </View>
          {reports.salesByChannel.map((c) => (
            <View key={c.channel} style={styles.row}>
              <Text style={styles.rowTitle}>{c.channel}</Text>
              <Text style={styles.amount}>
                {c.count} sales • {formatCurrency(c.totalAmount)}
              </Text>
            </View>
          ))}
        </ErpCard>
      ) : null}

      {!isDealer ? (
        <ErpCard title={`Suppliers (${suppliers.length})`} icon="cube-outline">
          {isAdmin ? (
            <>
              <ErpInput label="Supplier Name" value={supName} onChangeText={setSupName} />
              <ErpInput label="Supplier Code" value={supCode} onChangeText={setSupCode} placeholder="SUP-EXD" />
              <ErpInput label="Phone" value={supPhone} onChangeText={setSupPhone} />
              <ErpButton title="Add Supplier" variant="secondary" onPress={() => void handleCreateSupplier()} />
            </>
          ) : null}
          {suppliers.map((s) => (
            <View key={s.id} style={styles.row}>
              <View>
                <Text style={styles.rowTitle}>
                  {s.name} ({s.code})
                </Text>
                <Text style={styles.sub}>{s.phone}</Text>
              </View>
              <StatusPill label={`Due ${formatCurrency(s.outstandingPayable)}`} tone="warning" />
            </View>
          ))}
        </ErpCard>
      ) : null}

      {isAdmin ? (
        <ErpCard
          title="Admin Security Settings"
          subtitle="Change your Admin password or 4-8 digit secret Security PIN"
          icon="shield-checkmark-outline"
        >
          <ErpInput
            label="Current Admin Password"
            value={curPass}
            onChangeText={setCurPass}
            secureTextEntry
          />
          <ErpInput
            label="Current Admin Security PIN"
            value={curPin}
            onChangeText={(v) => setCurPin(v.replace(/[^0-9]/g, ''))}
            secureTextEntry
            keyboardType="numeric"
          />
          <ErpInput
            label="New Admin Password (min 8 chars, optional)"
            value={nextAdminPass}
            onChangeText={setNextAdminPass}
            secureTextEntry
          />
          <ErpInput
            label="New Admin Security PIN (4-8 digits, optional)"
            value={nextAdminPin}
            onChangeText={(v) => setNextAdminPin(v.replace(/[^0-9]/g, ''))}
            secureTextEntry
            keyboardType="numeric"
          />
          <ErpButton
            title="Update Admin Password & PIN"
            icon="lock-closed-outline"
            onPress={() => void handleUpdateAdminSecurity()}
          />
        </ErpCard>
      ) : null}

      {isAdmin ? (
        <ErpCard title={`Staff & Admin Accounts (${users.length})`} icon="people-outline">
          <SegmentedBar
            value={newRole}
            onChange={setNewRole}
            options={[
              { value: 'STAFF', label: 'Create STAFF' },
              { value: 'ADMIN', label: 'Create ADMIN' },
            ]}
          />
          <ErpInput label="Full Name" value={newName} onChangeText={setNewName} />
          <ErpInput label="Email" value={newEmail} onChangeText={setNewEmail} autoCapitalize="none" />
          <ErpInput label="Password (min 6 chars)" value={newPass} onChangeText={setNewPass} secureTextEntry />
          {newRole === 'ADMIN' ? (
            <ErpInput
              label="Admin Security PIN (4-8 digits)"
              value={newAdminPin}
              onChangeText={(v) => setNewAdminPin(v.replace(/[^0-9]/g, ''))}
              secureTextEntry
              keyboardType="numeric"
            />
          ) : null}
          <ErpButton title="Create User Account" icon="person-add-outline" onPress={() => void handleCreateUser()} />
          {users.map((u) => (
            <View key={u.id} style={styles.row}>
              <View>
                <Text style={styles.rowTitle}>{u.fullName}</Text>
                <Text style={styles.sub}>{u.email}</Text>
              </View>
              <StatusPill label={u.role} tone="info" />
            </View>
          ))}
        </ErpCard>
      ) : null}
    </ErpScreen>
  );
}

const styles = StyleSheet.create({
  actionRow: { flexDirection: 'row', gap: 10 },
  msg: { fontSize: 13, fontWeight: '600', color: ErpColors.primaryDark },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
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
  sub: { fontSize: 12, color: ErpColors.textSecondary },
  amount: { fontSize: 13, fontWeight: '700', color: ErpColors.primaryDark },
});
