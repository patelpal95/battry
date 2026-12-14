import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import jsQR from 'jsqr';
import { useRef, useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ErpButton } from '@/components/ErpButton';
import { ErpColors } from '@/theme/colors';

const SUPPORTED_BARCODE_TYPES = [
  'code128',
  'code39',
  'code93',
  'ean13',
  'ean8',
  'upc_a',
  'upc_e',
  'itf14',
  'codabar',
  'datamatrix',
  'pdf417',
  'aztec',
  'qr',
] as const;

/**
 * Extracts a BatteryPro Barcode, Serial Number, or Invoice Number from either
 * a full URL or a plain physical barcode string.
 */
export function extractWarrantyCode(rawValue: string): string {
  const trimmed = rawValue.trim();
  if (!trimmed) return '';
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const url = new URL(trimmed);
      const qCode = url.searchParams.get('code');
      if (qCode) return qCode.trim();
      const parts = url.pathname.split('/').filter(Boolean);
      const last = parts[parts.length - 1];
      if (last && last.toLowerCase() !== 'warranty') {
        return decodeURIComponent(last).trim();
      }
    }
  } catch {
    // Fall back to plain string
  }
  return trimmed;
}

interface QrScannerModalProps {
  visible: boolean;
  title?: string;
  multiScan?: boolean;
  scannedCount?: number;
  targetCount?: number;
  onClose: () => void;
  onScanned: (code: string) => void;
}

export function QrScannerModal({
  visible,
  title = 'Scan Battery Barcode',
  multiScan = false,
  scannedCount = 0,
  targetCount = 0,
  onClose,
  onScanned,
}: QrScannerModalProps) {
  const lastScanRef = useRef<{ code: string; at: number } | null>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [cameraActive, setCameraActive] = useState(true);
  const [manualCode, setManualCode] = useState('');
  const [lastScannedLabel, setLastScannedLabel] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);

  function handleDecoded(raw: string) {
    const code = extractWarrantyCode(raw);
    if (!code) {
      setScanError('Scanned barcode did not contain a valid battery barcode or serial.');
      return;
    }
    const now = Date.now();
    if (
      multiScan &&
      lastScanRef.current &&
      lastScanRef.current.code === code.toUpperCase() &&
      now - lastScanRef.current.at < 1200
    ) {
      return;
    }
    lastScanRef.current = { code: code.toUpperCase(), at: now };
    setScanError(null);
    setManualCode('');
    setLastScannedLabel(code);
    onScanned(code);
    if (!multiScan) {
      onClose();
    }
  }

  function handleWebFileUpload() {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new window.Image();
        img.onload = async () => {
          const nativeDetector = (
            window as unknown as {
              BarcodeDetector?: new (opts?: { formats?: string[] }) => {
                detect: (source: unknown) => Promise<Array<{ rawValue?: string }>>;
              };
            }
          ).BarcodeDetector;

          if (nativeDetector) {
            try {
              const detector = new nativeDetector({
                formats: [
                  'code_128',
                  'code_39',
                  'code_93',
                  'ean_13',
                  'ean_8',
                  'upc_a',
                  'upc_e',
                  'itf',
                  'codabar',
                  'qr_code',
                ],
              });
              const detected = await detector.detect(img);
              if (detected[0]?.rawValue) {
                handleDecoded(detected[0].rawValue);
                return;
              }
            } catch {
              // Fall through to canvas / jsQR
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = img.width;
          canvas.height = img.height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            setScanError('Unable to read barcode image in browser.');
            return;
          }
          ctx.drawImage(img, 0, 0);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const decoded = jsQR(imageData.data, imageData.width, imageData.height);
          if (decoded?.data) {
            handleDecoded(decoded.data);
          } else {
            setScanError(
              'No barcode detected in that image. Use live camera or type / scan with a USB barcode gun below.',
            );
          }
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    };
    input.click();
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.iconBox}>
                <Ionicons name="barcode-outline" size={20} color={ErpColors.primary} />
              </View>
              <View>
                <Text style={styles.title}>{title}</Text>
                <Text style={styles.subtitle}>
                  Point camera at the barcode on the battery or use a USB scanner
                </Text>
              </View>
            </View>
            <Pressable onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color={ErpColors.textSecondary} />
            </Pressable>
          </View>

          <View style={styles.cameraWrap}>
            {!permission ? (
              <Text style={styles.infoText}>Checking camera permission...</Text>
            ) : !permission.granted ? (
              <View style={styles.permissionBox}>
                <Ionicons name="camera-outline" size={36} color={ErpColors.primary} />
                <Text style={styles.permissionTitle}>Camera Access Needed</Text>
                <Text style={styles.infoText}>
                  Allow camera access to scan battery barcodes live, or scan via USB scanner / image below.
                </Text>
                <ErpButton
                  title="Allow Camera"
                  icon="camera-outline"
                  onPress={() => void requestPermission()}
                />
              </View>
            ) : cameraActive ? (
              <View style={styles.cameraContainer}>
                <CameraView
                  style={styles.camera}
                  facing="back"
                  barcodeScannerSettings={{
                    barcodeTypes: [...SUPPORTED_BARCODE_TYPES],
                  }}
                  onBarcodeScanned={(result) => {
                    if (result?.data) {
                      if (!multiScan) {
                        setCameraActive(false);
                      }
                      handleDecoded(result.data);
                    }
                  }}
                />
                <View pointerEvents="none" style={styles.reticle} />
              </View>
            ) : (
              <ErpButton
                title="Tap to Resume Camera"
                icon="refresh"
                onPress={() => setCameraActive(true)}
              />
            )}
          </View>

          {multiScan ? (
            <View style={styles.multiStatus}>
              <Text style={styles.multiStatusText}>
                Barcodes Scanned: {scannedCount}
                {targetCount > 0 ? ` / ${targetCount}` : ''}
                {lastScannedLabel ? ` • Last: ${lastScannedLabel}` : ''}
              </Text>
            </View>
          ) : null}

          <View style={styles.manualRow}>
            <TextInput
              style={styles.manualInput}
              value={manualCode}
              onChangeText={setManualCode}
              placeholder="Scan with USB barcode gun or type barcode..."
              placeholderTextColor={ErpColors.textMuted}
              autoCapitalize="characters"
              returnKeyType="done"
              onSubmitEditing={() => {
                if (manualCode.trim()) handleDecoded(manualCode);
              }}
            />
            <ErpButton
              title={multiScan ? 'Add' : 'Use'}
              icon="checkmark-outline"
              style={styles.manualBtn}
              onPress={() => handleDecoded(manualCode)}
            />
          </View>

          {scanError ? <Text style={styles.errorBox}>{scanError}</Text> : null}

          <View style={styles.footer}>
            {Platform.OS === 'web' ? (
              <ErpButton
                title="Upload Barcode Image (PNG/JPG)"
                icon="image-outline"
                variant="secondary"
                onPress={handleWebFileUpload}
              />
            ) : null}
            <ErpButton
              title={multiScan ? `Done (${scannedCount} Scanned)` : 'Cancel'}
              variant={multiScan ? 'primary' : 'outline'}
              onPress={onClose}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  sheet: {
    width: '100%',
    maxWidth: 460,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 18,
    gap: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: ErpColors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: ErpColors.textPrimary,
  },
  subtitle: {
    fontSize: 12,
    color: ErpColors.textSecondary,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: ErpColors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraWrap: {
    height: 280,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: ErpColors.surfaceMuted,
    borderWidth: 1,
    borderColor: ErpColors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraContainer: {
    width: '100%',
    height: '100%',
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  camera: {
    width: '100%',
    height: '100%',
  },
  reticle: {
    position: 'absolute',
    width: 220,
    height: 110,
    borderRadius: 14,
    borderWidth: 3,
    borderColor: '#60A5FA',
    backgroundColor: 'rgba(29, 78, 216, 0.08)',
  },
  manualRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  manualInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: ErpColors.border,
    backgroundColor: ErpColors.surfaceMuted,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: ErpColors.textPrimary,
  },
  manualBtn: {
    paddingHorizontal: 14,
    minHeight: 42,
  },
  permissionBox: {
    padding: 20,
    alignItems: 'center',
    gap: 10,
  },
  permissionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: ErpColors.textPrimary,
  },
  infoText: {
    fontSize: 12,
    color: ErpColors.textSecondary,
    textAlign: 'center',
  },
  errorBox: {
    backgroundColor: ErpColors.dangerBg,
    color: ErpColors.dangerText,
    padding: 10,
    borderRadius: 10,
    fontSize: 12,
    fontWeight: '600',
  },
  multiStatus: {
    backgroundColor: ErpColors.successBg,
    borderWidth: 1,
    borderColor: ErpColors.successBorder,
    borderRadius: 10,
    padding: 10,
  },
  multiStatusText: {
    fontSize: 12,
    fontWeight: '800',
    color: ErpColors.successText,
    textAlign: 'center',
  },
  footer: {
    gap: 8,
  },
});
