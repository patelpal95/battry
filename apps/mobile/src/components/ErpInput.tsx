import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { ErpColors } from '@/theme/colors';

interface ErpInputProps extends TextInputProps {
  label: string;
}

export function ErpInput({ label, style, ...props }: ErpInputProps) {
  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        placeholderTextColor={ErpColors.textMuted}
        style={[styles.input, style]}
        {...props}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 5,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: ErpColors.textSecondary,
    letterSpacing: 0.2,
  },
  input: {
    backgroundColor: ErpColors.surfaceMuted,
    borderWidth: 1,
    borderColor: ErpColors.border,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 11,
    minHeight: 44,
    includeFontPadding: false,
    fontSize: 14,
    fontWeight: '500',
    color: ErpColors.textPrimary,
  },
});
