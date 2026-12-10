import { StyleSheet, Text, View } from 'react-native';

import { ErpColors } from '@/theme/colors';

type PillTone = 'success' | 'warning' | 'danger' | 'info';

interface StatusPillProps {
  label: string;
  tone?: PillTone;
}

const TONE_STYLES: Record<PillTone, { bg: string; text: string; border: string }> = {
  success: {
    bg: ErpColors.successBg,
    text: ErpColors.successText,
    border: ErpColors.successBorder,
  },
  warning: {
    bg: ErpColors.warningBg,
    text: ErpColors.warningText,
    border: ErpColors.warningBorder,
  },
  danger: {
    bg: ErpColors.dangerBg,
    text: ErpColors.dangerText,
    border: ErpColors.dangerBorder,
  },
  info: {
    bg: ErpColors.primarySoft,
    text: ErpColors.primaryDark,
    border: ErpColors.primaryBorder,
  },
};

export function StatusPill({ label, tone = 'info' }: StatusPillProps) {
  const palette = TONE_STYLES[tone];

  return (
    <View style={[styles.pill, { backgroundColor: palette.bg, borderColor: palette.border }]}>
      <Text style={[styles.text, { color: palette.text }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  text: {
    fontSize: 12,
    fontWeight: '600',
  },
});
