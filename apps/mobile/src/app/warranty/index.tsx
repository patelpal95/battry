import type { PublicWarrantyLookup } from '@batterypro/shared';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ErpButton } from '@/components/ErpButton';
import { ErpCard } from '@/components/ErpCard';
import { ErpInput } from '@/components/ErpInput';
import { ErpScreen } from '@/components/ErpScreen';
import {
  BarcodeScanBar,
  QrScannerModal,
  pickAndDecodeBarcodeImage,
} from '@/components/QrScannerModal';
import { StatusPill } from '@/components/StatusPill';
import { WarrantyCertificate } from '@/components/WarrantyCertificate';
import { fetchPublicWarranty } from '@/services/api';
import { ErpColors } from '@/theme/colors';

const SAMPLE_CODES = [
  { label: 'Active Car Warranty', code: 'EXD55-2026-006' },
  { label: 'Active Bike Warranty', code: 'AMR05-2026-005' },
  { label: 'Expired Warranty', code: 'EXD55-2026-EXP1' },
  { label: 'Dealer Stock (Not Sold)', code: 'EXD55-2026-005' },
];

export default function PublicWarrantyScreen() {
  const [code, setCode] = useState('EXD55-2026-006');
  const [loading, setLoading] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [galleryLoading, setGalleryLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PublicWarrantyLookup | null>(null);

  async function handleGalleryPick() {
    setError(null);
    setGalleryLoading(true);
    try {
      const picked = await pickAndDecodeBarcodeImage();
      if (picked.status === 'canceled') return;
      if (picked.status === 'error') {
        setError(picked.message);
        return;
      }
      setCode(picked.code);
      await handleLookup(picked.code);
    } finally {
      setGalleryLoading(false);
    }
  }

  async function handleLookup(targetCode = code) {
    const clean = targetCode.trim();
    if (!clean) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchPublicWarranty(clean);
      setResult(data);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : 'Lookup failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <ErpScreen>
      <View style={styles.banner}>
        <StatusPill label="PUBLIC CUSTOMER PORTAL • NO LOGIN REQUIRED" tone="info" />
        <Text style={styles.title}>Battery Barcode &amp; Serial Verification</Text>
        <Text style={styles.subtitle}>
          Scan the barcode printed on your battery or enter its serial number to verify official coverage.
        </Text>
      </View>

      <ErpCard
        title="Verify Your Battery"
        subtitle="Use Camera, Gallery Photo, or enter the battery barcode / serial"
        icon="barcode-outline"
      >
        <BarcodeScanBar
          onCameraPress={() => setScannerOpen(true)}
          onGalleryPress={() => void handleGalleryPick()}
          galleryLoading={galleryLoading}
        />

        <ErpInput
          label="Or Enter Battery Barcode / Serial Number"
          value={code}
          onChangeText={setCode}
          autoCapitalize="characters"
          placeholder="EXD55-2026-006"
          returnKeyType="search"
          onSubmitEditing={() => void handleLookup()}
        />

        <ErpButton
          title="Check Warranty Status"
          icon="search-outline"
          variant="secondary"
          onPress={() => void handleLookup()}
          loading={loading}
        />

        <View style={styles.sampleSection}>
          <Text style={styles.sampleLabel}>Quick Sample Lookups:</Text>
          <View style={styles.sampleRow}>
            {SAMPLE_CODES.map((sample) => (
              <ErpButton
                key={sample.code}
                title={sample.label}
                variant="outline"
                style={styles.sampleBtn}
                onPress={() => {
                  setCode(sample.code);
                  void handleLookup(sample.code);
                }}
              />
            ))}
          </View>
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}
      </ErpCard>

      {result ? <WarrantyCertificate data={result} /> : null}

      <QrScannerModal
        visible={scannerOpen}
        title="Scan Customer Warranty QR"
        onClose={() => setScannerOpen(false)}
        onScanned={(scannedCode) => {
          setCode(scannedCode);
          void handleLookup(scannedCode);
        }}
      />
    </ErpScreen>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: ErpColors.navy,
    borderRadius: 22,
    padding: 20,
    gap: 8,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: '#BFDBFE',
  },
  sampleSection: {
    gap: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: ErpColors.border,
  },
  sampleLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: ErpColors.textMuted,
  },
  sampleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  sampleBtn: {
    paddingVertical: 7,
    paddingHorizontal: 10,
  },
  error: {
    backgroundColor: ErpColors.dangerBg,
    color: ErpColors.dangerText,
    padding: 10,
    borderRadius: 10,
    fontSize: 13,
  },
});
