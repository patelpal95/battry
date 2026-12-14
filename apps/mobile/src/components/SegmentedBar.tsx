import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ErpColors } from '@/theme/colors';

interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedBarProps<T extends string> {
  options: Array<SegmentOption<T>>;
  value: T;
  onChange: (next: T) => void;
}

export function SegmentedBar<T extends string>({
  options,
  value,
  onChange,
}: SegmentedBarProps<T>) {
  return (
    <View style={styles.track}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      >
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <Pressable
              key={opt.value}
              onPress={() => onChange(opt.value)}
              style={({ pressed }) => [
                styles.chip,
                active && styles.chipActive,
                pressed && !active && styles.chipPressed,
              ]}
            >
              <Text style={[styles.label, active && styles.labelActive]}>{opt.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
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
  track: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 5,
    borderWidth: 1,
    borderColor: ErpColors.border,
  },
  row: {
    gap: 6,
  },
  chip: {
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 9,
    backgroundColor: 'transparent',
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
    backgroundColor: ErpColors.primarySoft,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: ErpColors.textSecondary,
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
