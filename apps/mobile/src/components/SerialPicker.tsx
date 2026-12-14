import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ErpButton } from '@/components/ErpButton';
import { formatCurrency } from '@/components/SegmentedBar';
import { ErpColors } from '@/theme/colors';

export interface PickableUnit {
  id: string;
  serialNumber: string;
  barcode?: string | null;
  qrCodeId: string;
  status: string;
  warrantyMonths?: number | null;
  product: {
    id: string;
    name: string;
    retailPrice: string | number;
    wholesalePrice: string | number;
    warrantyMonths: number;
  };
}

interface SerialPickerProps {
  units: PickableUnit[];
  selectedSerials: string[];
  unitBarcodes?: Record<string, string>;
  onToggleSerial: (serial: string) => void;
  onScanPress: () => void;
  priceMode: 'retail' | 'wholesale';
  emptyMessage: string;
}

export function SerialPicker({
  units,
  selectedSerials,
  unitBarcodes,
  onToggleSerial,
  onScanPress,
  priceMode,
  emptyMessage,
}: SerialPickerProps) {
  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={styles.label}>
          Select Batteries ({selectedSerials.length} selected)
        </Text>
        <ErpButton
          title="Scan Barcode"
          icon="barcode-outline"
          variant="secondary"
          style={styles.scanBtn}
          onPress={onScanPress}
        />
      </View>

      {units.length === 0 ? (
        <View style={styles.emptyBox}>
          <Ionicons name="alert-circle-outline" size={18} color={ErpColors.warningText} />
          <Text style={styles.emptyText}>{emptyMessage}</Text>
        </View>
      ) : (
        <View style={styles.grid}>
          {units.map((unit) => {
            const active = selectedSerials.includes(unit.serialNumber);
            const assignedBarcode =
              unitBarcodes?.[unit.serialNumber] || unit.barcode || unit.serialNumber;
            const unitPrice =
              priceMode === 'retail'
                ? unit.product.retailPrice
                : unit.product.wholesalePrice;

            return (
              <Pressable
                key={unit.id}
                onPress={() => onToggleSerial(unit.serialNumber)}
                style={[styles.unitCard, active && styles.unitCardActive]}
              >
                <View style={styles.unitTop}>
                  <Text style={[styles.serial, active && styles.serialActive]}>
                    {unit.serialNumber}
                  </Text>
                  <Ionicons
                    name={active ? 'checkmark-circle' : 'ellipse-outline'}
                    size={18}
                    color={active ? '#FFFFFF' : ErpColors.textMuted}
                  />
                </View>
                <Text style={[styles.prodName, active && styles.textLight]} numberOfLines={1}>
                  {unit.product.name}
                </Text>
                <Text style={[styles.price, active && styles.textLight]}>
                  {formatCurrency(unitPrice)} • {unit.warrantyMonths ?? unit.product.warrantyMonths} Months
                </Text>
                {assignedBarcode ? (
                  <Text
                    style={[
                      styles.barcodeTag,
                      active && { color: '#DBEAFE' },
                    ]}
                    numberOfLines={1}
                  >
                    Barcode: {assignedBarcode}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: ErpColors.textSecondary,
  },
  scanBtn: {
    paddingVertical: 7,
    paddingHorizontal: 12,
  },
  emptyBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: ErpColors.warningBg,
    borderColor: ErpColors.warningBorder,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  emptyText: {
    flex: 1,
    fontSize: 12,
    color: ErpColors.warningText,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  unitCard: {
    minWidth: 170,
    flexGrow: 1,
    backgroundColor: ErpColors.surfaceMuted,
    borderWidth: 1,
    borderColor: ErpColors.border,
    borderRadius: 14,
    padding: 11,
    gap: 4,
  },
  unitCardActive: {
    backgroundColor: ErpColors.primary,
    borderColor: ErpColors.primaryDark,
  },
  unitTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  serial: {
    fontSize: 13,
    fontWeight: '800',
    color: ErpColors.textPrimary,
  },
  serialActive: {
    color: '#FFFFFF',
  },
  prodName: {
    fontSize: 12,
    color: ErpColors.textSecondary,
  },
  price: {
    fontSize: 12,
    fontWeight: '700',
    color: ErpColors.primaryDark,
  },
  barcodeTag: {
    fontSize: 11,
    fontWeight: '700',
    color: ErpColors.primaryDark,
  },
  textLight: {
    color: '#DBEAFE',
  },
});
