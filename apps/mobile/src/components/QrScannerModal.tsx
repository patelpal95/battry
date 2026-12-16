import { Ionicons } from '@expo/vector-icons';
import { CameraView, scanFromURLAsync, useCameraPermissions } from 'expo-camera';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import jsQR from 'jsqr';
import { useEffect, useState, useRef } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  Vibration,
  View,
} from 'react-native';

import { ErpButton } from '@/components/ErpButton';
import { ErpColors } from '@/theme/colors';

// Focused symbologies (covers all BatteryPro Code-128/QR & OEM battery stickers)
// Keeping the list compact prevents slow ML Kit frame scans and 1D false positives.
const SUPPORTED_BARCODE_TYPES = [
  'code128',
  'qr',
  'code39',
  'ean13',
  'upc_a',
  'datamatrix',
] as const;

const ZOOM_LEVELS = [
  { label: '1x', value: 0 },
  { label: '1.5x', value: 0.15 },
  { label: '2x', value: 0.32 },
] as const;

/**
 * Extracts a BatteryPro Barcode, Serial Number, or Invoice Number from either
 * a full URL or a plain physical barcode string.
 */
export function extractWarrantyCode(rawValue: string): string {
  const trimmed = rawValue.replace(/[\r\n\t\0]/g, '').trim();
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

export type BarcodeGalleryPickResult =
  | { status: 'success'; code: string }
  | { status: 'canceled' }
  | { status: 'error'; message: string };

async function decodeBarcodeFromWebFile(file: File): Promise<BarcodeGalleryPickResult> {
  return new Promise((resolve) => {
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
              const code = extractWarrantyCode(detected[0].rawValue);
              if (code) {
                resolve({ status: 'success', code });
                return;
              }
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
          resolve({ status: 'error', message: 'Unable to read barcode image in browser.' });
          return;
        }
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const decoded = jsQR(imageData.data, imageData.width, imageData.height);
        if (decoded?.data) {
          const code = extractWarrantyCode(decoded.data);
          if (code) {
            resolve({ status: 'success', code });
            return;
          }
        }
        resolve({
          status: 'error',
          message:
            'No barcode or QR detected in that image. Try a clearer photo or use Live Camera.',
        });
      };
      img.onerror = () => {
        resolve({ status: 'error', message: 'Could not open selected image file.' });
      };
      img.src = String(reader.result);
    };
    reader.onerror = () => {
      resolve({ status: 'error', message: 'Could not read selected image file.' });
    };
    reader.readAsDataURL(file);
  });
}

async function scanUriMultiType(uri: string): Promise<string> {
  try {
    const found = await scanFromURLAsync(uri, [...SUPPORTED_BARCODE_TYPES]);
    const raw = found?.find((item) => Boolean(item?.data))?.data;
    if (raw) {
      const code = extractWarrantyCode(raw);
      if (code) return code;
    }
  } catch {
    // Continue to next normalized pass
  }
  return '';
}

async function scanNativeBarcodeFromImage(
  uri: string,
  origWidth?: number,
  origHeight?: number,
): Promise<string> {
  // Resize oversized 12MP+ photos immediately so ML Kit decodes in ~250ms instead of 2-3s
  const needsResize = Boolean((origWidth && origWidth > 1400) || (origHeight && origHeight > 1400));

  try {
    let workingUri = uri;
    let workingW = origWidth ?? 0;
    let workingH = origHeight ?? 0;

    if (!needsResize) {
      const direct = await scanUriMultiType(uri);
      if (direct) return direct;
    }

    const resizeAction: ImageManipulator.Action[] =
      origWidth && origWidth > 1400
        ? [{ resize: { width: 1400 } }]
        : origHeight && origHeight > 1400
          ? [{ resize: { height: 1400 } }]
          : [];
    const normalized = await ImageManipulator.manipulateAsync(uri, resizeAction, {
      compress: 0.92,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    workingUri = normalized.uri;
    workingW = normalized.width;
    workingH = normalized.height;

    const normHit = await scanUriMultiType(workingUri);
    if (normHit) return normHit;

    // Rotate 90 deg for vertical/sideways 1D battery stickers
    const rotated = await ImageManipulator.manipulateAsync(workingUri, [{ rotate: 90 }], {
      compress: 0.92,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    const rotHit = await scanUriMultiType(rotated.uri);
    if (rotHit) return rotHit;

    // Center 65% crop + rotation (helps when sticker is small in frame)
    if (workingW > 240 && workingH > 240) {
      const cropW = Math.floor(workingW * 0.65);
      const cropH = Math.floor(workingH * 0.65);
      const originX = Math.floor((workingW - cropW) / 2);
      const originY = Math.floor((workingH - cropH) / 2);

      const cropped = await ImageManipulator.manipulateAsync(
        workingUri,
        [{ crop: { originX, originY, width: cropW, height: cropH } }],
        { compress: 0.92, format: ImageManipulator.SaveFormat.JPEG },
      );
      const cropHit = await scanUriMultiType(cropped.uri);
      if (cropHit) return cropHit;

      const croppedRot = await ImageManipulator.manipulateAsync(cropped.uri, [{ rotate: 90 }], {
        compress: 0.92,
        format: ImageManipulator.SaveFormat.JPEG,
      });
      const cropRotHit = await scanUriMultiType(croppedRot.uri);
      if (cropRotHit) return cropRotHit;
    }
  } catch {
    // Fall back to error with Crop & Scan prompt
  }

  return '';
}

/**
 * Opens the phone Gallery (Android / iOS) or browser file picker (Web)
 * and extracts a BatteryPro Barcode, Serial Number, or QR code from the photo.
 */
export async function pickAndDecodeBarcodeImage(options?: {
  allowCrop?: boolean;
}): Promise<BarcodeGalleryPickResult> {
  if (Platform.OS === 'web') {
    if (typeof document === 'undefined') {
      return { status: 'error', message: 'File picker is unavailable in this environment.' };
    }
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      let settled = false;
      const finish = (res: BarcodeGalleryPickResult) => {
        if (settled) return;
        settled = true;
        resolve(res);
      };
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) {
          finish({ status: 'canceled' });
          return;
        }
        finish(await decodeBarcodeFromWebFile(file));
      };
      input.oncancel = () => finish({ status: 'canceled' });
      input.click();
    });
  }

  try {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      return {
        status: 'error',
        message: 'Gallery permission is needed to upload a battery barcode or QR photo.',
      };
    }

    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: Boolean(options?.allowCrop),
      quality: 1,
    });

    if (picked.canceled || !picked.assets?.[0]?.uri) {
      return { status: 'canceled' };
    }

    const asset = picked.assets[0];
    const code = await scanNativeBarcodeFromImage(asset.uri, asset.width, asset.height);
    if (!code) {
      return {
        status: 'error',
        message:
          'No barcode or QR code detected in that photo. Tap "Crop Barcode from Photo" below to frame just the barcode, or use Camera Scan.',
      };
    }
    return { status: 'success', code };
  } catch (err) {
    return {
      status: 'error',
      message:
        err instanceof Error ? err.message : 'Unable to scan barcode from selected Gallery photo.',
    };
  }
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
  const scanLockRef = useRef(false);
  const weakFrameRef = useRef<{ code: string; at: number } | null>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [cameraActive, setCameraActive] = useState(true);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [zoomIdx, setZoomIdx] = useState(0);
  const [manualCode, setManualCode] = useState('');
  const [lastScannedLabel, setLastScannedLabel] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [pickingImage, setPickingImage] = useState(false);

  useEffect(() => {
    if (!visible) return;
    scanLockRef.current = false;
    weakFrameRef.current = null;
    setScanError(null);
    setCameraActive(true);
  }, [visible]);

  function triggerScanFeedback() {
    if (Platform.OS === 'web') return;
    try {
      Vibration.vibrate(40);
    } catch {
      // Ignore if vibration permission/hardware unavailable
    }
  }

  function handleDecoded(raw: string, barcodeType?: string) {
    if (!multiScan && scanLockRef.current) return;
    const code = extractWarrantyCode(raw);
    if (!code || code.length < 3) {
      setScanError('Scanned barcode did not contain a valid battery barcode or serial.');
      return;
    }

    const now = Date.now();
    // Code-39 has no mandatory checksum, so require 2 matching frames (~80ms) to stop 1-frame typos
    if (barcodeType === 'code39') {
      const prev = weakFrameRef.current;
      const upper = code.toUpperCase();
      if (!prev || prev.code !== upper || now - prev.at > 800) {
        weakFrameRef.current = { code: upper, at: now };
        return;
      }
      weakFrameRef.current = null;
    }

    if (
      multiScan &&
      lastScanRef.current &&
      lastScanRef.current.code === code.toUpperCase() &&
      now - lastScanRef.current.at < 1000
    ) {
      return;
    }
    if (!multiScan) {
      scanLockRef.current = true;
      setCameraActive(false);
    }
    lastScanRef.current = { code: code.toUpperCase(), at: now };
    setScanError(null);
    setManualCode('');
    setLastScannedLabel(code);
    triggerScanFeedback();
    onScanned(code);
    if (!multiScan) {
      onClose();
    }
  }

  async function handleGalleryUpload(allowCrop = false) {
    setScanError(null);
    setPickingImage(true);
    try {
      const result = await pickAndDecodeBarcodeImage({ allowCrop });
      if (result.status === 'success') {
        handleDecoded(result.code);
      } else if (result.status === 'error') {
        setScanError(result.message);
      }
    } finally {
      setPickingImage(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.backdrop}
      >
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.iconBox}>
                <Ionicons name="barcode-outline" size={20} color={ErpColors.primary} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.title}>{title}</Text>
                <Text style={styles.subtitle}>
                  Point camera at the battery barcode or upload a photo from Gallery
                </Text>
              </View>
            </View>
            <Pressable onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color={ErpColors.textSecondary} />
            </Pressable>
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollBody}
          >
            <View style={styles.modeBar}>
              <ErpButton
                title="Camera Scan"
                icon="camera-outline"
                variant="primary"
                style={styles.modeBtn}
                onPress={() => setCameraActive(true)}
              />
              <ErpButton
                title={pickingImage ? 'Reading...' : 'Gallery Photo'}
                icon="images-outline"
                variant="secondary"
                style={styles.modeBtn}
                disabled={pickingImage}
                onPress={() => void handleGalleryUpload(false)}
              />
            </View>

            <View style={styles.cameraWrap}>
              {!permission ? (
                <Text style={styles.infoText}>Checking camera permission...</Text>
              ) : !permission.granted ? (
                <View style={styles.permissionBox}>
                  <Ionicons name="camera-outline" size={34} color={ErpColors.primary} />
                  <Text style={styles.permissionTitle}>Camera Access Needed</Text>
                  <Text style={styles.infoText}>
                    Allow camera access to scan battery barcodes live, or use Gallery Photo below.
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
                    autofocus="off"
                    enableTorch={torchEnabled}
                    zoom={ZOOM_LEVELS[zoomIdx].value}
                    barcodeScannerSettings={{
                      barcodeTypes: [...SUPPORTED_BARCODE_TYPES],
                    }}
                    onBarcodeScanned={(result) => {
                      if (result?.data) {
                        handleDecoded(result.data, result.type);
                      }
                    }}
                  />
                  <View pointerEvents="none" style={styles.reticle} />
                  <View style={styles.cameraHud}>
                    <Pressable
                      onPress={() => setTorchEnabled((v) => !v)}
                      style={[styles.hudBtn, torchEnabled && styles.hudBtnActive]}
                    >
                      <Ionicons
                        name={torchEnabled ? 'flashlight' : 'flashlight-outline'}
                        size={15}
                        color="#FFFFFF"
                      />
                      <Text style={styles.hudText}>{torchEnabled ? 'Flash On' : 'Flash'}</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setZoomIdx((i) => (i + 1) % ZOOM_LEVELS.length)}
                      style={[styles.hudBtn, zoomIdx > 0 && styles.hudBtnActive]}
                    >
                      <Ionicons name="search-outline" size={15} color="#FFFFFF" />
                      <Text style={styles.hudText}>{ZOOM_LEVELS[zoomIdx].label}</Text>
                    </Pressable>
                  </View>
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

            <View style={styles.usbBlock}>
              <Text style={styles.usbLabel}>Or Type Battery Barcode / Serial Number</Text>
              <View style={styles.manualRow}>
                <TextInput
                  style={styles.manualInput}
                  value={manualCode}
                  onChangeText={setManualCode}
                  placeholder="Enter battery barcode or serial..."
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
            </View>

            {scanError ? (
              <View style={styles.errorWrap}>
                <Text style={styles.errorBox}>{scanError}</Text>
                {Platform.OS !== 'web' ? (
                  <ErpButton
                    title="Crop Barcode from Photo & Retry"
                    icon="crop-outline"
                    variant="secondary"
                    loading={pickingImage}
                    onPress={() => void handleGalleryUpload(true)}
                  />
                ) : null}
              </View>
            ) : null}

            <View style={styles.footer}>
              <ErpButton
                title={multiScan ? `Done (${scannedCount} Scanned)` : 'Cancel'}
                variant={multiScan ? 'primary' : 'outline'}
                onPress={onClose}
              />
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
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
    maxHeight: '90%',
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 18,
    gap: 12,
  },
  scrollBody: {
    gap: 12,
  },
  modeBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  modeBtn: {
    flexGrow: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerLeft: {
    flex: 1,
    minWidth: 0,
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
    height: 270,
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
    width: '86%',
    height: 114,
    borderRadius: 14,
    borderWidth: 2.5,
    borderColor: '#60A5FA',
    backgroundColor: 'rgba(29, 78, 216, 0.06)',
  },
  cameraHud: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  hudBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
  },
  hudBtnActive: {
    backgroundColor: 'rgba(29, 78, 216, 0.9)',
    borderColor: '#93C5FD',
  },
  hudText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  usbBlock: {
    gap: 5,
  },
  usbLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: ErpColors.textSecondary,
  },
  manualRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  manualInput: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderColor: ErpColors.border,
    backgroundColor: ErpColors.surfaceMuted,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    includeFontPadding: false,
    textAlignVertical: 'center',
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
  errorWrap: {
    gap: 8,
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

interface BarcodeScanBarProps {
  onCameraPress: () => void;
  onGalleryPress: () => void;
  galleryLoading?: boolean;
}

export function BarcodeScanBar({
  onCameraPress,
  onGalleryPress,
  galleryLoading = false,
}: BarcodeScanBarProps) {
  return (
    <View style={scanBarStyles.row}>
      <ErpButton
        title="Camera Scan"
        icon="camera-outline"
        style={scanBarStyles.btn}
        onPress={onCameraPress}
      />
      <ErpButton
        title={galleryLoading ? 'Reading...' : 'Gallery Photo'}
        icon="images-outline"
        variant="secondary"
        loading={galleryLoading}
        style={scanBarStyles.btn}
        onPress={onGalleryPress}
      />
    </View>
  );
}

const scanBarStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  btn: {
    flexGrow: 1,
    minWidth: 110,
    paddingVertical: 9,
    paddingHorizontal: 10,
  },
});
