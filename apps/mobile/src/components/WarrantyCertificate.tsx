import { Ionicons } from '@expo/vector-icons';
import type { PublicWarrantyLookup } from '@batterypro/shared';
import { Linking, StyleSheet, Text, View } from 'react-native';

import { ErpButton } from '@/components/ErpButton';
import { ErpCard } from '@/components/ErpCard';
import { KpiTile } from '@/components/ErpScreen';
import { StatusPill } from '@/components/StatusPill';
import { API_BASE_URL } from '@/services/api';
import { ErpColors } from '@/theme/colors';

export function WarrantyCertificate({ data }: { data: PublicWarrantyLookup }) {
  const warranty = data.warranty;
  const totalDays = warranty ? Math.max(1, warranty.durationMonths * 30) : 1;
  const remainingPct = warranty
    ? Math.min(100, Math.max(0, Math.round((warranty.daysRemaining / totalDays) * 100)))
    : 0;

  return (
    <ErpCard style={styles.card}>
      <View style={styles.certHeader}>
        <View style={styles.shieldBox}>
          <Ionicons
            name={warranty?.isCurrentlyValid ? 'shield-checkmark' : 'shield-half-outline'}
            size={26}
            color={warranty?.isCurrentlyValid ? ErpColors.successText : ErpColors.primary}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.productName}>{data.product.name}</Text>
          <Text style={styles.meta}>
            {data.product.companyName} • {data.product.capacityAh}Ah / {data.product.voltage}V
          </Text>
        </View>
        <StatusPill
          label={
            warranty
              ? warranty.isCurrentlyValid
                ? 'ACTIVE WARRANTY'
                : warranty.status
              : 'IN STOCK'
          }
          tone={
            warranty?.isCurrentlyValid ? 'success' : warranty ? 'danger' : 'warning'
          }
        />
      </View>

      <View style={styles.grid}>
        <KpiTile
          label="Serial Number"
          value={data.serialNumber}
          icon="barcode-outline"
          tone="blue"
        />
        <KpiTile
          label="Battery Barcode"
          value={data.barcode || data.serialNumber}
          icon="barcode-outline"
          tone="blue"
        />
      </View>

      {warranty ? (
        <>
          <View style={styles.grid}>
            <KpiTile
              label="Warranty Certificate"
              value={warranty.warrantyNumber}
              hint={`Owner: ${warranty.customerNameMasked}`}
              icon="document-text-outline"
              tone="emerald"
            />
            <KpiTile
              label="Warranty Coverage"
              value={`${warranty.durationMonths} Months`}
              hint={
                warranty.isCurrentlyValid
                  ? `${Math.max(0, Number((warranty.daysRemaining / 30.4375).toFixed(1)))} Months remaining`
                  : `Expired (${warranty.durationMonths} Months limit)`
              }
              icon="time-outline"
              tone={warranty.isCurrentlyValid ? 'emerald' : 'rose'}
            />
          </View>

          {warranty.isReplacementWarranty ? (
            <View style={styles.pendingBox}>
              <Ionicons name="swap-horizontal-outline" size={20} color={ErpColors.primaryDark} />
              <Text style={styles.pendingText}>
                Carried-Forward Replacement Warranty (from {warranty.replacedFromSerial ?? 'original unit'}): Continues strictly on original purchase date &amp; expiry date — no fresh warranty restart.
              </Text>
            </View>
          ) : null}

          <View
            style={[
              styles.eligibilityBanner,
              warranty.isCurrentlyValid ? styles.eligibilityValid : styles.eligibilityExpired,
            ]}
          >
            <Ionicons
              name={warranty.isCurrentlyValid ? 'checkmark-circle' : 'close-circle'}
              size={20}
              color={warranty.isCurrentlyValid ? ErpColors.successText : ErpColors.dangerText}
            />
            <Text
              style={[
                styles.eligibilityText,
                { color: warranty.isCurrentlyValid ? ErpColors.successText : ErpColors.dangerText },
              ]}
            >
              {warranty.isCurrentlyValid
                ? `Eligible for Warranty Claim • Active until ${new Date(warranty.endDate).toDateString()}`
                : `Warranty Expired (${new Date(warranty.endDate).toDateString()}) • Claims are NOT allowed`}
            </Text>
          </View>

          <View style={styles.progressWrap}>
            <View style={styles.progressLabels}>
              <Text style={styles.progressDate}>
                Start: {new Date(warranty.startDate).toDateString()}
              </Text>
              <Text style={styles.progressDate}>
                Expires: {new Date(warranty.endDate).toDateString()}
              </Text>
            </View>
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${remainingPct}%`,
                    backgroundColor: warranty.isCurrentlyValid
                      ? ErpColors.successSolid
                      : ErpColors.dangerSolid,
                  },
                ]}
              />
            </View>
          </View>
        </>
      ) : (
        <View style={styles.pendingBox}>
          <Ionicons name="information-circle-outline" size={20} color={ErpColors.primaryDark} />
          <Text style={styles.pendingText}>
            This battery is currently at {data.locationType} ({data.unitStatus}). Warranty starts automatically when sold to the final customer.
          </Text>
        </View>
      )}

      {data.claims.length > 0 ? (
        <View style={styles.claimsWrap}>
          <Text style={styles.claimsTitle}>Warranty Claim History ({data.claims.length})</Text>
          {data.claims.map((claim) => (
            <View key={claim.claimNumber} style={styles.claimRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.claimNum}>{claim.claimNumber}</Text>
                <Text style={styles.meta}>{claim.issueDescription}</Text>
              </View>
              <StatusPill label={claim.status} tone="info" />
            </View>
          ))}
        </View>
      ) : null}

      <ErpButton
        title="Open Official Public Certificate Page"
        icon="open-outline"
        variant="secondary"
        onPress={() =>
          void Linking.openURL(`${API_BASE_URL}/warranty/${encodeURIComponent(data.qrCodeId)}`)
        }
      />
    </ErpCard>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 14,
  },
  certHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flexWrap: 'wrap',
  },
  shieldBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: ErpColors.primarySoft,
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  productName: {
    fontSize: 17,
    fontWeight: '800',
    color: ErpColors.textPrimary,
  },
  meta: {
    fontSize: 12,
    color: ErpColors.textSecondary,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  progressWrap: {
    gap: 6,
    backgroundColor: ErpColors.surfaceMuted,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: ErpColors.border,
  },
  progressLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  progressDate: {
    fontSize: 12,
    fontWeight: '600',
    color: ErpColors.textSecondary,
  },
  progressTrack: {
    height: 8,
    backgroundColor: ErpColors.border,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  pendingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: ErpColors.primarySoft,
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
    borderRadius: 12,
    padding: 12,
  },
  pendingText: {
    flex: 1,
    fontSize: 13,
    color: ErpColors.primaryDark,
  },
  eligibilityBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  eligibilityValid: {
    backgroundColor: ErpColors.successBg,
    borderColor: ErpColors.successBorder,
  },
  eligibilityExpired: {
    backgroundColor: ErpColors.dangerBg,
    borderColor: ErpColors.dangerBorder,
  },
  eligibilityText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
  },
  claimsWrap: {
    gap: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: ErpColors.border,
  },
  claimsTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: ErpColors.textPrimary,
  },
  claimRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: ErpColors.surfaceMuted,
    padding: 10,
    borderRadius: 10,
  },
  claimNum: {
    fontSize: 13,
    fontWeight: '700',
    color: ErpColors.textPrimary,
  },
});
