import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ErpColors } from '@/theme/colors';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
}

interface SegmentedBarProps<T extends string> {
  options: Array<SegmentOption<T>>;
  value: T;
  onChange: (next: T) => void;
  variant?: 'auto' | 'grid' | 'compact';
}

export function SegmentedBar<T extends string>({
  options,
  value,
  onChange,
  variant = 'auto',
}: SegmentedBarProps<T>) {
  const useGrid =
    variant === 'grid' ||
    (variant === 'auto' &&
      options.length >= 4 &&
      options.some((opt) => Boolean(opt.icon) || opt.label.length > 10));

  if (useGrid) {
    return (
      <View style={styles.grid}>
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <Pressable
              key={opt.value}
              onPress={() => onChange(opt.value)}
              style={({ pressed }) => [
                styles.gridTile,
                active && styles.gridTileActive,
                pressed && !active && styles.gridTilePressed,
              ]}
            >
              {opt.icon ? (
                <View style={[styles.gridIconWrap, active && styles.gridIconWrapActive]}>
                  <Ionicons
                    name={opt.icon}
                    size={15}
                    color={active ? '#FFFFFF' : ErpColors.primary}
                  />
                </View>
              ) : null}
              <Text
                style={[styles.gridLabel, active && styles.labelActive]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.85}
              >
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    );
  }

  const singleRow = options.length <= 3;

  return (
    <View style={styles.track}>
      <View style={styles.row}>
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <Pressable
              key={opt.value}
              onPress={() => onChange(opt.value)}
              style={({ pressed }) => [
                styles.chip,
                singleRow && styles.chipEqual,
                active && styles.chipActive,
                pressed && !active && styles.chipPressed,
              ]}
            >
              <Text
                style={[styles.label, active && styles.labelActive]}
                numberOfLines={1}
              >
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function formatCurrency(value: number | string | null | undefined): string {
  const num = Number(value ?? 0);
  if (num < 0) {
    return `-₹${Math.abs(num).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  }
  return `₹${num.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function KpiBox({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | number;
  hint?: string;
}) {
  return (
    <View style={styles.kpi}>
      <Text style={styles.kpiLabel}>{label}</Text>
      <Text style={styles.kpiValue}>{value}</Text>
      {hint ? <Text style={styles.kpiHint}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  gridTile: {
    flexBasis: '48%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    borderRadius: 14,
    paddingHorizontal: 11,
    paddingVertical: 9,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  gridTileActive: {
    backgroundColor: ErpColors.primary,
    borderColor: ErpColors.primaryDark,
    shadowColor: ErpColors.primary,
    shadowOpacity: 0.24,
    elevation: 3,
  },
  gridTilePressed: {
    backgroundColor: ErpColors.primarySoft,
  },
  gridIconWrap: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: ErpColors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridIconWrapActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  gridLabel: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: ErpColors.textPrimary,
  },
  track: {
    backgroundColor: ErpColors.primarySoft,
    borderRadius: 14,
    padding: 4,
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  chip: {
    flexGrow: 1,
    minWidth: 64,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  chipEqual: {
    flex: 1,
  },
  chipActive: {
    backgroundColor: ErpColors.primary,
    shadowColor: ErpColors.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 2,
  },
  chipPressed: {
    backgroundColor: 'rgba(29, 78, 216, 0.08)',
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: ErpColors.textSecondary,
    textAlign: 'center',
  },
  labelActive: {
    color: '#FFFFFF',
  },
  kpi: {
    flex: 1,
    minWidth: 140,
    backgroundColor: ErpColors.primarySoft,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
    gap: 4,
  },
  kpiLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: ErpColors.textMuted,
    textTransform: 'uppercase',
  },
  kpiValue: {
    fontSize: 18,
    fontWeight: '800',
    color: ErpColors.primaryDark,
  },
  kpiHint: {
    fontSize: 11,
    color: ErpColors.textSecondary,
  },
});
