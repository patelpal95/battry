import { Ionicons } from '@expo/vector-icons';
import { type ReactNode, useEffect, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { ErpColors } from '@/theme/colors';

export function ErpScreen({
  children,
  refreshing,
  onRefresh,
}: {
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    const showSub = Keyboard.addListener('keyboardDidShow', (evt) => {
      setKeyboardHeight(evt.endCoordinates?.height ?? 300);
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.root}
        contentContainerStyle={[
          styles.content,
          keyboardHeight > 0 ? { paddingBottom: keyboardHeight + 48 } : null,
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
        refreshControl={
          onRefresh ? (
            <RefreshControl refreshing={Boolean(refreshing)} onRefresh={onRefresh} />
          ) : undefined
        }
      >
        <View style={styles.inner}>{children}</View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function KpiTile({
  label,
  value,
  hint,
  icon,
  tone = 'blue',
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon: keyof typeof Ionicons.glyphMap;
  tone?: 'blue' | 'emerald' | 'amber' | 'rose';
}) {
  const palette = {
    blue: { bg: ErpColors.primarySoft, icon: ErpColors.primary, border: ErpColors.primaryBorder },
    emerald: { bg: ErpColors.successBg, icon: ErpColors.successText, border: ErpColors.successBorder },
    amber: { bg: ErpColors.warningBg, icon: ErpColors.warningText, border: ErpColors.warningBorder },
    rose: { bg: ErpColors.dangerBg, icon: ErpColors.dangerText, border: ErpColors.dangerBorder },
  }[tone];

  return (
    <View style={styles.kpiTile}>
      <View style={styles.kpiTop}>
        <Text style={styles.kpiLabel}>{label}</Text>
        <View style={[styles.kpiIcon, { backgroundColor: palette.bg, borderColor: palette.border }]}>
          <Ionicons name={icon} size={16} color={palette.icon} />
        </View>
      </View>
      <Text style={styles.kpiValue}>{value}</Text>
      {hint ? <Text style={styles.kpiHint}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: ErpColors.background,
  },
  content: {
    padding: 16,
    paddingBottom: 32,
  },
  inner: {
    width: '100%',
    maxWidth: 1080,
    alignSelf: 'center',
    gap: 16,
  },
  kpiTile: {
    flex: 1,
    minWidth: 155,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: ErpColors.border,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
    gap: 6,
  },
  kpiTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  kpiLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: ErpColors.textMuted,
    textTransform: 'uppercase',
    flex: 1,
  },
  kpiIcon: {
    width: 30,
    height: 30,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpiValue: {
    fontSize: 20,
    fontWeight: '800',
    color: ErpColors.textPrimary,
  },
  kpiHint: {
    fontSize: 11,
    color: ErpColors.textSecondary,
  },
});
