import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ErpButton } from '@/components/ErpButton';
import { ErpCard } from '@/components/ErpCard';
import { ErpInput } from '@/components/ErpInput';
import { StatusPill } from '@/components/StatusPill';
import { useAuth } from '@/context/AuthContext';
import { API_BASE_URL, fetchApiHealth } from '@/services/api';
import { ErpColors } from '@/theme/colors';

const DEMO_ACCOUNTS = [
  {
    label: 'Admin',
    subtitle: 'Full ERP Control',
    icon: 'shield-checkmark-outline' as const,
    email: 'admin@batterypro.com',
    pass: 'Admin@123',
  },
  {
    label: 'Staff',
    subtitle: 'POS & Warranty',
    icon: 'person-outline' as const,
    email: 'staff@batterypro.com',
    pass: 'Staff@123',
  },
  {
    label: 'Dealer',
    subtitle: 'Stock & Retail',
    icon: 'storefront-outline' as const,
    email: 'dealer@batterypro.com',
    pass: 'Dealer@123',
  },
] as const;

export default function LoginScreen() {
  const { login, token } = useAuth();
  const [email, setEmail] = useState('admin@batterypro.com');
  const [password, setPassword] = useState('Admin@123');
  const [selectedRole, setSelectedRole] = useState<'Admin' | 'Staff' | 'Dealer'>('Admin');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [apiHealthy, setApiHealthy] = useState<boolean | null>(null);

  useEffect(() => {
    if (token) {
      router.replace('/(tabs)');
    }
  }, [token]);

  useEffect(() => {
    void fetchApiHealth()
      .then((res) => setApiHealthy(Boolean(res.success)))
      .catch(() => setApiHealthy(false));
  }, []);

  async function handleLogin() {
    setError(null);
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      router.replace('/(tabs)');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.hero}>
          <View style={styles.brandRow}>
            <View style={styles.logoCircle}>
              <Ionicons name="battery-charging" size={30} color={ErpColors.primary} />
            </View>
            <View style={styles.brandText}>
              <Text style={styles.heroTitle}>BatteryPro ERP</Text>
              <Text style={styles.heroSub}>
                Wholesale & Retail Battery Shop, Dealer Stock & QR Warranty Platform
              </Text>
            </View>
          </View>

          <View style={styles.statusRow}>
            <StatusPill
              label={
                apiHealthy === null
                  ? 'Connecting to API...'
                  : apiHealthy
                    ? 'PostgreSQL & API Live'
                    : 'Backend Offline'
              }
              tone={apiHealthy === null ? 'info' : apiHealthy ? 'success' : 'danger'}
            />
            <Text style={styles.endpointText}>{API_BASE_URL}</Text>
          </View>
        </View>

        <ErpCard
          title="Portal Sign In"
          subtitle="Select a role or enter your credentials"
          icon="lock-closed-outline"
        >
          <View style={styles.roleGrid}>
            {DEMO_ACCOUNTS.map((acc) => {
              const active = selectedRole === acc.label;
              return (
                <Pressable
                  key={acc.label}
                  onPress={() => {
                    setSelectedRole(acc.label);
                    setEmail(acc.email);
                    setPassword(acc.pass);
                    setError(null);
                  }}
                  style={[styles.roleTile, active && styles.roleTileActive]}
                >
                  <Ionicons
                    name={acc.icon}
                    size={20}
                    color={active ? '#FFFFFF' : ErpColors.primary}
                  />
                  <Text style={[styles.roleTitle, active && styles.textWhite]}>
                    {acc.label}
                  </Text>
                  <Text style={[styles.roleSub, active && styles.textIce]}>
                    {acc.subtitle}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <ErpInput
            label="Email Address"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            placeholder="admin@batterypro.com"
          />

          <ErpInput
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            placeholder="Enter password"
          />

          {error ? <Text style={styles.errorBox}>{error}</Text> : null}

          <ErpButton
            title={`Sign In as ${selectedRole}`}
            icon="log-in-outline"
            onPress={() => void handleLogin()}
            loading={submitting}
          />
        </ErpCard>

        <ErpCard
          title="Customer QR Warranty Verification"
          subtitle="No login required — scan battery QR code or enter serial number"
          icon="qr-code-outline"
        >
          <ErpButton
            title="Scan QR / Check Warranty Now"
            icon="scan-outline"
            variant="secondary"
            onPress={() => router.push('/warranty')}
          />
        </ErpCard>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: ErpColors.background,
  },
  scrollContent: {
    padding: 16,
    gap: 16,
    maxWidth: 580,
    width: '100%',
    alignSelf: 'center',
  },
  hero: {
    backgroundColor: ErpColors.navy,
    borderRadius: 24,
    padding: 22,
    gap: 16,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 16,
    elevation: 4,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  logoCircle: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandText: {
    flex: 1,
    gap: 3,
  },
  heroTitle: {
    fontSize: 25,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  heroSub: {
    fontSize: 13,
    lineHeight: 18,
    color: '#BFDBFE',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  endpointText: {
    fontSize: 11,
    color: '#93C5FD',
  },
  roleGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  roleTile: {
    flex: 1,
    backgroundColor: ErpColors.surfaceMuted,
    borderWidth: 1,
    borderColor: ErpColors.border,
    borderRadius: 14,
    padding: 10,
    alignItems: 'center',
    gap: 4,
  },
  roleTileActive: {
    backgroundColor: ErpColors.primary,
    borderColor: ErpColors.primaryDark,
  },
  roleTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: ErpColors.textPrimary,
  },
  roleSub: {
    fontSize: 10,
    color: ErpColors.textMuted,
    textAlign: 'center',
  },
  textWhite: {
    color: '#FFFFFF',
  },
  textIce: {
    color: '#DBEAFE',
  },
  errorBox: {
    backgroundColor: ErpColors.dangerBg,
    borderColor: ErpColors.dangerBorder,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    color: ErpColors.dangerText,
    fontSize: 13,
  },
});
