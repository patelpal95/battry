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

const STANDARD_DEMO_ACCOUNTS = [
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
  const { login, adminLogin, token } = useAuth();
  const [portalMode, setPortalMode] = useState<'standard' | 'admin'>('standard');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [adminPin, setAdminPin] = useState('');
  const [showSecrets, setShowSecrets] = useState(false);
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

  function switchPortal(mode: 'standard' | 'admin') {
    setPortalMode(mode);
    setEmail('');
    setPassword('');
    setAdminPin('');
    setShowSecrets(false);
    setError(null);
  }

  async function handleLogin() {
    setError(null);
    setSubmitting(true);
    try {
      if (portalMode === 'admin') {
        await adminLogin(email.trim(), password.trim(), adminPin.trim());
      } else {
        await login(email.trim(), password);
      }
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
                Wholesale &amp; Retail Battery Shop, Dealer Stock &amp; QR Warranty Platform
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

        <View style={styles.modeSwitch}>
          <Pressable
            onPress={() => switchPortal('standard')}
            style={[styles.modeBtn, portalMode === 'standard' && styles.modeBtnActive]}
          >
            <Ionicons
              name="people-outline"
              size={16}
              color={portalMode === 'standard' ? '#FFFFFF' : ErpColors.textSecondary}
            />
            <Text style={[styles.modeText, portalMode === 'standard' && styles.textWhite]}>
              Staff &amp; Dealer Login
            </Text>
          </Pressable>
          <Pressable
            onPress={() => switchPortal('admin')}
            style={[styles.modeBtn, portalMode === 'admin' && styles.modeBtnAdmin]}
          >
            <Ionicons
              name="shield-checkmark-outline"
              size={16}
              color={portalMode === 'admin' ? '#FFFFFF' : ErpColors.primaryDark}
            />
            <Text
              style={[
                styles.modeText,
                { color: portalMode === 'admin' ? '#FFFFFF' : ErpColors.primaryDark },
              ]}
            >
              Owner / Admin (PIN)
            </Text>
          </Pressable>
        </View>

        {portalMode === 'standard' ? (
          <ErpCard
            title="Staff & Dealer Sign In"
            subtitle="Admin access is blocked here — use Owner / Admin (PIN) tab"
            icon="person-circle-outline"
          >
            <View style={styles.roleGrid}>
              {STANDARD_DEMO_ACCOUNTS.map((acc) => {
                const active = email === acc.email;
                return (
                  <Pressable
                    key={acc.label}
                    onPress={() => {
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
                      Fill {acc.label} Demo
                    </Text>
                    <Text style={[styles.roleSub, active && styles.textIce]}>
                      {acc.subtitle}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <ErpInput
              label="Staff / Dealer Email"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="staff@batterypro.com"
            />

            <ErpInput
              label="Password"
              value={password}
              onChangeText={setPassword}
              secureTextEntry={!showSecrets}
              placeholder="Enter your password"
            />

            <Pressable onPress={() => setShowSecrets((v) => !v)} style={styles.toggleRow}>
              <Ionicons
                name={showSecrets ? 'eye-off-outline' : 'eye-outline'}
                size={16}
                color={ErpColors.primaryDark}
              />
              <Text style={styles.toggleText}>
                {showSecrets ? 'Hide Password' : 'Show Password'}
              </Text>
            </Pressable>

            {error ? <Text style={styles.errorBox}>{error}</Text> : null}

            <ErpButton
              title="Sign In"
              icon="log-in-outline"
              onPress={() => void handleLogin()}
              loading={submitting}
            />
          </ErpCard>
        ) : (
          <ErpCard
            title="Secure Owner / Admin Portal"
            subtitle="Enter Admin Email, Admin Password, and Secret Security PIN"
            icon="lock-closed-outline"
          >
            <View style={styles.securityNotice}>
              <Ionicons name="shield-checkmark" size={18} color={ErpColors.primaryDark} />
              <Text style={styles.securityText}>
                Protected by 2-Step Verification (Email + Password + Secret Admin PIN). Staff and Dealers cannot access this portal.
              </Text>
            </View>

            <ErpInput
              label="Admin Email"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="Enter admin email"
            />

            <ErpInput
              label="Admin Password"
              value={password}
              onChangeText={setPassword}
              secureTextEntry={!showSecrets}
              placeholder="Enter admin password"
            />

            <ErpInput
              label="Admin Security PIN (4-8 digits)"
              value={adminPin}
              onChangeText={(val) => setAdminPin(val.replace(/[^0-9]/g, ''))}
              secureTextEntry={!showSecrets}
              keyboardType="numeric"
              placeholder="Enter secret Admin PIN"
            />

            <Pressable onPress={() => setShowSecrets((v) => !v)} style={styles.toggleRow}>
              <Ionicons
                name={showSecrets ? 'eye-off-outline' : 'eye-outline'}
                size={16}
                color={ErpColors.primaryDark}
              />
              <Text style={styles.toggleText}>
                {showSecrets ? 'Hide Password & PIN' : 'Show Password & PIN'}
              </Text>
            </Pressable>

            {error ? <Text style={styles.errorBox}>{error}</Text> : null}

            <ErpButton
              title="Verify & Sign In as Admin"
              icon="shield-checkmark-outline"
              onPress={() => void handleLogin()}
              loading={submitting}
            />
          </ErpCard>
        )}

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
  modeSwitch: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 5,
    borderWidth: 1,
    borderColor: ErpColors.border,
    gap: 6,
  },
  modeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 12,
  },
  modeBtnActive: {
    backgroundColor: ErpColors.primary,
  },
  modeBtnAdmin: {
    backgroundColor: ErpColors.navy,
  },
  modeText: {
    fontSize: 13,
    fontWeight: '700',
    color: ErpColors.textSecondary,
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
  securityNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: ErpColors.primarySoft,
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
    borderRadius: 12,
    padding: 11,
  },
  securityText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: ErpColors.primaryDark,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-end',
  },
  toggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: ErpColors.primaryDark,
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
