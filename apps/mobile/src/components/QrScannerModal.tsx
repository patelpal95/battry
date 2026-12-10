import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import jsQR from 'jsqr';
import { useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { ErpButton } from '@/components/ErpButton';
import { ErpColors } from '@/theme/colors';

/**
 * Extracts a BatteryPro QR ID or Serial Number from either a full public URL
 * (e.g. http://localhost:4000/warranty/BPRO-QR-EXD55-006) or a plain code string.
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
  onClose: () => void;
  onScanned: (code: string) => void;
}

export function QrScannerModal({
  visible,
  title = 'Scan Battery QR Code',
  onClose,
  onScanned,
}: QrScannerModalProps) {
  const [permission, requestPermission] = useCameraPermissions();
  const [cameraActive, setCameraActive] = useState(true);
  const [scanError, setScanError] = useState<string | null>(null);

  function handleDecoded(raw: string) {
    const code = extractWarrantyCode(raw);
    if (!code) {
      setScanError('Scanned QR code did not contain a valid BatteryPro serial or QR ID.');
      return;
    }
    setScanError(null);
    onScanned(code);
    onClose();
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
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = img.width;
          canvas.height = img.height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            setScanError('Unable to read QR image in browser.');
            return;
          }
          ctx.drawImage(img, 0, 0);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const decoded = jsQR(imageData.data, imageData.width, imageData.height);
          if (decoded?.data) {
            handleDecoded(decoded.data);
          } else {
            setScanError('No QR code detected in the selected image. Try a clearer QR PNG.');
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
                <Ionicons name="qr-code-outline" size={20} color={ErpColors.primary} />
              </View>
              <View>
                <Text style={styles.title}>{title}</Text>
                <Text style={styles.subtitle}>Point camera at battery QR sticker</Text>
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
                  Allow camera access to scan battery QR codes live, or upload a QR image below.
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
                  barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                  onBarcodeScanned={(result) => {
                    if (result?.data) {
                      setCameraActive(false);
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

          {scanError ? <Text style={styles.errorBox}>{scanError}</Text> : null}

          <View style={styles.footer}>
            {Platform.OS === 'web' ? (
              <ErpButton
                title="Upload QR Image (PNG/JPG)"
                icon="image-outline"
                variant="secondary"
                onPress={handleWebFileUpload}
              />
            ) : null}
            <ErpButton title="Cancel" variant="outline" onPress={onClose} />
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
    width: 170,
    height: 170,
    borderRadius: 18,
    borderWidth: 3,
    borderColor: '#60A5FA',
    backgroundColor: 'rgba(29, 78, 216, 0.08)',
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
  footer: {
    gap: 8,
  },
});
