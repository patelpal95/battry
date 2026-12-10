import { Ionicons } from '@expo/vector-icons';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  type ViewStyle,
} from 'react-native';

import { ErpColors } from '@/theme/colors';

interface ErpButtonProps {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'outline' | 'danger';
  icon?: keyof typeof Ionicons.glyphMap;
  loading?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
}

export function ErpButton({
  title,
  onPress,
  variant = 'primary',
  icon,
  loading = false,
  disabled = false,
  style,
}: ErpButtonProps) {
  const isDisabled = disabled || loading;
  const iconColor =
    variant === 'outline'
      ? ErpColors.textPrimary
      : variant === 'secondary'
        ? ErpColors.primaryDark
        : '#FFFFFF';

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.base,
        variant === 'primary' && styles.primary,
        variant === 'secondary' && styles.secondary,
        variant === 'outline' && styles.outline,
        variant === 'danger' && styles.danger,
        pressed && !isDisabled && styles.pressed,
        isDisabled && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={iconColor} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={17} color={iconColor} /> : null}
          <Text
            style={[
              styles.text,
              variant === 'outline' && styles.outlineText,
              variant === 'secondary' && styles.secondaryText,
            ]}
          >
            {title}
          </Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    gap: 8,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: {
    backgroundColor: ErpColors.primary,
  },
  secondary: {
    backgroundColor: ErpColors.primarySoft,
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
  },
  outline: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: ErpColors.border,
  },
  danger: {
    backgroundColor: ErpColors.dangerText,
  },
  pressed: {
    opacity: 0.85,
  },
  disabled: {
    opacity: 0.5,
  },
  text: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  outlineText: {
    color: ErpColors.textPrimary,
  },
  secondaryText: {
    color: ErpColors.primaryDark,
  },
});
