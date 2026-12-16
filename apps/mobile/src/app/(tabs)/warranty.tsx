import { Ionicons } from '@expo/vector-icons';
import { USER_ROLES } from '@batterypro/shared';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ErpButton } from '@/components/ErpButton';
import { ErpCard } from '@/components/ErpCard';
import { ErpInput } from '@/components/ErpInput';
import { ErpScreen, KpiTile } from '@/components/ErpScreen';
import { InvoiceModal, type InvoiceDetail } from '@/components/InvoiceModal';
import {
  BarcodeScanBar,
  QrScannerModal,
  pickAndDecodeBarcodeImage,
} from '@/components/QrScannerModal';
import { SegmentedBar, formatCurrency, formatDate } from '@/components/SegmentedBar';
import { SerialPicker, type PickableUnit } from '@/components/SerialPicker';
import { StatusPill } from '@/components/StatusPill';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/services/api';
import { ErpColors } from '@/theme/colors';

type WarrantyTab = 'lookup' | 'warranties' | 'claims' | 'dealer_claims';

interface WarrantyRecoveryCheck {
  unit: {
    serialNumber: string;
    barcode?: string | null;
    barcodePhotoUrl?: string | null;
    qrCodeId: string;
    status: string;
    locationType: string;
    product: { name: string; capacityAh: number; voltage: number; company: { name: string } };
  };
  dealerWarranty?: {
    startDate: string;
    endDate: string;
    durationMonths: number;
    isActive: boolean;
    dealerName?: string | null;
    dealerCode?: string | null;
    transferNumber?: string | null;
    transferredAt?: string | null;
  } | null;
  customer: {
    fullName: string;
    phone: string;
    vehicleNumber?: string | null;
    address?: string | null;
  } | null;
  sale: {
    id?: string;
    invoiceId?: string | null;
    invoiceNumber: string;
    saleChannel?: string;
    soldAt: string;
    subtotal?: number;
    discount?: number;
    taxAmount?: number;
    totalAmount: number;
    paidAmount: number;
    balanceDue?: number;
    paymentStatus: string;
    paymentMethod: string;
    paymentReference?: string | null;
    totalBatteriesInBill?: number;
    items?: Array<{
      id: string;
      productName: string;
      companyName: string;
      quantity: number;
      unitPrice: number;
      lineTotal: number;
      barcodes: string[];
    }>;
  } | null;
  warranty: {
    warrantyNumber: string;
    status: string;
    startDate: string;
    endDate: string;
    durationMonths: number;
    daysRemaining: number;
    daysOverdue: number;
    monthsRemaining?: number;
    monthsOverdue?: number;
    isCurrentlyValid: boolean;
    isReplacementWarranty?: boolean;
    replacedFromSerial?: string | null;
  } | null;
  decision: {
    canProvideWarranty: boolean;
    decisionCode:
      | 'PROVIDE_WARRANTY'
      | 'WARRANTY_EXPIRED'
      | 'NOT_SOLD'
      | 'DEALER_WARRANTY_ACTIVE'
      | 'DEALER_WARRANTY_EXPIRED'
      | 'IN_SHOP_STOCK';
    message: string;
  };
}

interface WarrantyRow {
  id: string;
  warrantyNumber: string;
  status: string;
  startDate: string;
  endDate: string;
  durationMonths: number;
  batteryUnit: { serialNumber: string; qrCodeId: string };
  customer: { fullName: string; phone: string };
  product: { name: string };
  isReplacementWarranty?: boolean;
  replacedFromSerial?: string | null;
  sale?: {
    invoiceNumber: string;
    soldAt: string;
    paidAmount: string | number;
    paymentMethod: string;
    paymentStatus: string;
  };
}

interface ClaimRow {
  id: string;
  claimNumber: string;
  status: string;
  issueDescription: string;
  resolutionNotes?: string | null;
  claimedAt: string;
  batteryUnit: { serialNumber: string; product: { name: string } };
  replacementUnit?: { serialNumber: string; qrCodeId: string } | null;
  dealerClaim?: { id: string; claimNumber: string; status: string } | null;
  customer: { fullName: string };
}

interface DealerWarrantyClaimRow {
  id: string;
  claimNumber: string;
  status: string;
  issueDescription: string;
  resolutionNotes?: string | null;
  claimedAt: string;
  resolvedAt?: string | null;
  dealer: { id: string; name: string; code: string; phone: string };
  batteryUnit: {
    serialNumber: string;
    barcode?: string | null;
    qrCodeId: string;
    product: { name: string; company: { name: string } };
    transferItem?: { transfer?: { transferNumber: string; transferredAt: string } | null } | null;
  };
  replacementUnit?: {
    serialNumber: string;
    barcode?: string | null;
    qrCodeId: string;
    dealerWarrantyEndDate?: string | null;
  } | null;
  customerClaim?: { id: string; claimNumber: string; issueDescription: string } | null;
  ownerWarranty?: {
    startDate: string;
    endDate: string;
    durationMonths: number;
    daysRemaining?: number;
    monthsRemaining?: number;
    monthsOverdue?: number;
    isActive: boolean;
  } | null;
}

interface DealerOwnerWarrantyCheck {
  unit: {
    serialNumber: string;
    barcode: string;
    qrCodeId: string;
    status: string;
    product: { name: string; company: { name: string } };
  };
  dealer?: { id: string; name: string; code: string; phone: string } | null;
  transfer?: { id: string; transferNumber: string; transferredAt: string } | null;
  ownerWarranty: {
    startDate: string;
    endDate: string;
    durationMonths: number;
    daysRemaining?: number;
    monthsRemaining?: number;
    monthsOverdue?: number;
    isActive: boolean;
  } | null;
  customerWarranty?: {
    warrantyNumber: string;
    status: string;
    startDate: string;
    endDate: string;
    durationMonths: number;
    invoiceNumber: string;
  } | null;
  decision: {
    canApproveAndReplace: boolean;
    message: string;
  };
}

export default function WarrantyScreen() {
  const { token, user } = useAuth();
  const isAdmin = user?.role === USER_ROLES.ADMIN;
  const isDealer = user?.role === USER_ROLES.DEALER;

  const [tab, setTab] = useState<WarrantyTab>('lookup');
  const [scanCode, setScanCode] = useState(() => (isDealer ? '' : 'EXD55-2026-006'));
  const [scannerTarget, setScannerTarget] = useState<
    'lookup' | 'claim' | 'replace' | 'dealer_claim' | 'dealer_replace' | 'dealer_check' | null
  >(null);
  const [galleryLoadingTarget, setGalleryLoadingTarget] = useState<
    'lookup' | 'claim' | 'dealer_check' | 'dealer_claim' | null
  >(null);
  const [recoveryResult, setRecoveryResult] = useState<WarrantyRecoveryCheck | null>(null);
  const [warranties, setWarranties] = useState<WarrantyRow[]>([]);
  const [claims, setClaims] = useState<ClaimRow[]>([]);
  const [dealerClaims, setDealerClaims] = useState<DealerWarrantyClaimRow[]>([]);
  const [claimedUnitsForDealer, setClaimedUnitsForDealer] = useState<PickableUnit[]>([]);
  const [shopUnits, setShopUnits] = useState<PickableUnit[]>([]);
  const [claimSerial, setClaimSerial] = useState('');
  const [claimIssue, setClaimIssue] = useState('');
  const [selectedReplacement, setSelectedReplacement] = useState<string[]>([]);
  const [activeClaimForReplace, setActiveClaimForReplace] = useState<string | null>(null);
  const [claimEligibility, setClaimEligibility] = useState<WarrantyRecoveryCheck | null>(null);
  const [dealerClaimSerial, setDealerClaimSerial] = useState('');
  const [dealerClaimIssue, setDealerClaimIssue] = useState('');
  const [dealerClaimCustomerClaimId, setDealerClaimCustomerClaimId] = useState<string | null>(null);
  const [activeDealerClaimForReplace, setActiveDealerClaimForReplace] = useState<string | null>(null);
  const [selectedDealerReplacement, setSelectedDealerReplacement] = useState<string[]>([]);
  const [dealerCheckCode, setDealerCheckCode] = useState('');
  const [dealerCheckResult, setDealerCheckResult] = useState<DealerOwnerWarrantyCheck | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeInvoice, setActiveInvoice] = useState<InvoiceDetail | null>(null);
  const [galleryCropTarget, setGalleryCropTarget] = useState<
    'lookup' | 'claim' | 'dealer_check' | 'dealer_claim' | null
  >(null);
  const [msg, setMsg] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);

  const loadData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [wList, cList, unitsList, dClaimList, claimedDealerUnits] = await Promise.all([
        apiRequest<WarrantyRow[]>('/api/warranties', { token }),
        apiRequest<ClaimRow[]>('/api/claims', { token }),
        apiRequest<PickableUnit[]>(
          `/api/units?status=${isDealer ? 'WITH_DEALER' : 'IN_SHOP_STOCK'}`,
          { token },
        ),
        apiRequest<DealerWarrantyClaimRow[]>('/api/dealer-claims', { token }),
        isDealer
          ? apiRequest<PickableUnit[]>('/api/units?status=WARRANTY_CLAIMED', { token })
          : Promise.resolve([] as PickableUnit[]),
      ]);
      setWarranties(wList);
      setClaims(cList);
      setShopUnits(unitsList);
      setDealerClaims(dClaimList);
      setClaimedUnitsForDealer(claimedDealerUnits);
      if (isDealer) {
        setScanCode((prev) => {
          if (prev && prev !== 'EXD55-2026-006') return prev;
          return wList[0]?.batteryUnit.serialNumber ?? '';
        });
      }
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Failed to load warranties',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [token, isDealer]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useFocusEffect(
    useCallback(() => {
      void loadData();
    }, [loadData]),
  );

  async function handleOpenFullBill(invoiceKey: string) {
    if (!token || !invoiceKey) return;
    try {
      const inv = await apiRequest<InvoiceDetail>(`/api/invoices/${encodeURIComponent(invoiceKey)}`, {
        token,
      });
      setActiveInvoice(inv);
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Unable to open complete bill',
        tone: 'error',
      });
    }
  }

  async function handleLookup(target = scanCode) {
    if (!token || !target.trim()) return;
    setMsg(null);
    try {
      const data = await apiRequest<WarrantyRecoveryCheck>(
        `/api/warranties/recovery/${encodeURIComponent(target.trim())}`,
        { token },
      );
      setRecoveryResult(data);
    } catch (err) {
      setRecoveryResult(null);
      setMsg({
        text: err instanceof Error ? err.message : 'Battery or customer warranty not found',
        tone: 'error',
      });
    }
  }

  async function checkClaimEligibility(target = claimSerial) {
    if (!token || !target.trim()) return;
    setMsg(null);
    try {
      const data = await apiRequest<WarrantyRecoveryCheck>(
        `/api/warranties/recovery/${encodeURIComponent(target.trim())}`,
        { token },
      );
      setClaimEligibility(data);
    } catch (err) {
      setClaimEligibility(null);
      setMsg({
        text: err instanceof Error ? err.message : 'Unable to check battery eligibility',
        tone: 'error',
      });
    }
  }

  async function handleFileClaim(withReplacement = false) {
    if (!token) return;
    if (withReplacement && selectedReplacement.length === 0) {
      setMsg({
        text: isDealer
          ? 'Select a replacement battery from your Dealer Stock before issuing replacement.'
          : 'Select a replacement battery from Shop Stock before issuing replacement.',
        tone: 'error',
      });
      return;
    }
    try {
      await apiRequest('/api/claims', {
        method: 'POST',
        token,
        body: {
          serialOrQr: claimSerial,
          issueDescription: claimIssue || 'Warranty replacement requested by customer/dealer',
          replacementSerial: withReplacement ? selectedReplacement[0] : undefined,
        },
      });
      setClaimSerial('');
      setClaimIssue('');
      setSelectedReplacement([]);
      setClaimEligibility(null);
      setMsg({
        text: withReplacement
          ? 'Active warranty verified & replacement battery issued!'
          : 'Warranty claim submitted.',
        tone: 'success',
      });
      await loadData();
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Failed to file claim',
        tone: 'error',
      });
    }
  }

  async function handleResolveClaim(
    id: string,
    status: 'APPROVED' | 'REJECTED' | 'REPLACED',
    replacementSerial?: string,
  ) {
    if (!token) return;
    try {
      await apiRequest(`/api/claims/${id}`, {
        method: 'PATCH',
        token,
        body: {
          status,
          replacementSerial,
          resolutionNotes:
            status === 'REPLACED'
              ? `Replacement battery ${replacementSerial} issued under active warranty`
              : `Marked ${status} via BatteryPro ERP`,
        },
      });
      setActiveClaimForReplace(null);
      setSelectedReplacement([]);
      setMsg({
        text:
          status === 'REPLACED'
            ? `Replacement battery ${replacementSerial} issued successfully!`
            : `Claim ${status.toLowerCase()}.`,
        tone: 'success',
      });
      await loadData();
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Failed to update claim',
        tone: 'error',
      });
    }
  }

  async function handleFileDealerClaim() {
    if (!token) return;
    if (!dealerClaimSerial.trim() || !dealerClaimIssue.trim()) {
      setMsg({
        text: 'Enter/scan the defective battery barcode and issue description to claim from Owner.',
        tone: 'error',
      });
      return;
    }
    try {
      const created = await apiRequest<DealerWarrantyClaimRow>('/api/dealer-claims', {
        method: 'POST',
        token,
        body: {
          serialOrQr: dealerClaimSerial.trim(),
          issueDescription: dealerClaimIssue.trim(),
          customerClaimId: dealerClaimCustomerClaimId || undefined,
        },
      });
      setDealerClaimSerial('');
      setDealerClaimIssue('');
      setDealerClaimCustomerClaimId(null);
      setMsg({
        text: `Dealer warranty claim ${created.claimNumber} sent to Owner/Company!`,
        tone: 'success',
      });
      await loadData();
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Failed to submit claim to Owner',
        tone: 'error',
      });
    }
  }

  async function handleResolveDealerClaim(
    id: string,
    status: 'APPROVED' | 'REJECTED' | 'REPLACED',
    replacementSerial?: string,
  ) {
    if (!token) return;
    try {
      await apiRequest(`/api/dealer-claims/${id}`, {
        method: 'PATCH',
        token,
        body: {
          status,
          replacementSerial,
          resolutionNotes:
            status === 'REPLACED'
              ? `Owner issued replacement battery ${replacementSerial} to Dealer`
              : `Marked ${status} by Owner`,
        },
      });
      setActiveDealerClaimForReplace(null);
      setSelectedDealerReplacement([]);
      setMsg({
        text:
          status === 'REPLACED'
            ? `Replacement battery ${replacementSerial} issued to Dealer & added to Dealer Stock!`
            : `Dealer claim ${status.toLowerCase()}.`,
        tone: 'success',
      });
      await loadData();
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Failed to resolve dealer claim',
        tone: 'error',
      });
    }
  }

  function openScanner(
    target: 'lookup' | 'claim' | 'replace' | 'dealer_claim' | 'dealer_replace' | 'dealer_check',
  ) {
    setScannerTarget(target);
  }

  async function handleGalleryPickFor(
    target: 'lookup' | 'claim' | 'dealer_check' | 'dealer_claim',
    allowCrop = false,
  ) {
    setMsg(null);
    setGalleryCropTarget(null);
    setGalleryLoadingTarget(target);
    try {
      const picked = await pickAndDecodeBarcodeImage({ allowCrop });
      if (picked.status === 'canceled') return;
      if (picked.status === 'error') {
        setGalleryCropTarget(target);
        setMsg({ text: picked.message, tone: 'error' });
        return;
      }
      if (target === 'lookup') {
        setScanCode(picked.code);
        await handleLookup(picked.code);
      } else if (target === 'claim') {
        setClaimSerial(picked.code);
        await checkClaimEligibility(picked.code);
      } else if (target === 'dealer_check') {
        setDealerCheckCode(picked.code);
        await handleCheckDealerOwnerWarranty(picked.code);
      } else {
        setDealerClaimSerial(picked.code);
      }
    } finally {
      setGalleryLoadingTarget(null);
    }
  }

  async function handleCheckDealerOwnerWarranty(target = dealerCheckCode) {
    if (!token || !target.trim()) return;
    setMsg(null);
    try {
      const data = await apiRequest<DealerOwnerWarrantyCheck>(
        `/api/dealer-claims/check/${encodeURIComponent(target.trim())}`,
        { token },
      );
      setDealerCheckResult(data);
    } catch (err) {
      setDealerCheckResult(null);
      setMsg({
        text: err instanceof Error ? err.message : 'Battery not found for Owner-Dealer warranty check',
        tone: 'error',
      });
    }
  }

  const pendingDealerClaimsCount = dealerClaims.filter((dc) => dc.status === 'PENDING').length;

  return (
    <ErpScreen refreshing={loading} onRefresh={() => void loadData()}>
      <SegmentedBar
        value={tab}
        onChange={setTab}
        variant="grid"
        options={[
          { value: 'lookup', label: 'Barcode Check', icon: 'scan-outline' },
          { value: 'warranties', label: `Warranties (${warranties.length})`, icon: 'shield-checkmark-outline' },
          { value: 'claims', label: `Claims (${claims.length})`, icon: 'medkit-outline' },
          {
            value: 'dealer_claims',
            label: isDealer
              ? `Owner Claims (${dealerClaims.length})`
              : pendingDealerClaimsCount > 0
                ? `Dealer Claims (${pendingDealerClaimsCount} New)`
                : `Dealer Claims (${dealerClaims.length})`,
            icon: 'swap-horizontal-outline',
          },
        ]}
      />

      {msg ? (
        <View style={{ gap: 8 }}>
          <View
            style={[
              styles.alertBanner,
              msg.tone === 'error' ? styles.eligibilityBlocked : styles.eligibilityValid,
            ]}
          >
            <Ionicons
              name={msg.tone === 'error' ? 'alert-circle' : 'checkmark-circle'}
              size={18}
              color={msg.tone === 'error' ? ErpColors.dangerText : ErpColors.successText}
            />
            <Text
              style={[
                styles.eligibilityText,
                { flex: 1, color: msg.tone === 'error' ? ErpColors.dangerText : ErpColors.successText },
              ]}
            >
              {msg.text}
            </Text>
          </View>
          {galleryCropTarget ? (
            <ErpButton
              title="Crop Barcode from Photo & Retry"
              icon="crop-outline"
              variant="secondary"
              loading={galleryLoadingTarget === galleryCropTarget}
              onPress={() => void handleGalleryPickFor(galleryCropTarget, true)}
            />
          ) : null}
        </View>
      ) : null}

      {tab === 'lookup' ? (
        <>
          <ErpCard
            title="Scan Battery Barcode • Customer & Warranty Check"
            subtitle="Owner, Staff & Dealer can check Active / Not Active warranty on any battery via Camera, Gallery Photo, or Serial"
            icon="barcode-outline"
          >
            <BarcodeScanBar
              onCameraPress={() => openScanner('lookup')}
              onGalleryPress={() => void handleGalleryPickFor('lookup')}
              galleryLoading={galleryLoadingTarget === 'lookup'}
            />
            <ErpInput
              label="Battery Barcode or Serial Number"
              value={scanCode}
              onChangeText={setScanCode}
              placeholder="Enter battery barcode or serial..."
              autoCapitalize="characters"
              returnKeyType="search"
              onSubmitEditing={() => void handleLookup()}
            />
            <ErpButton
              title="Check Warranty Active / Not Active"
              icon="search-outline"
              variant="secondary"
              onPress={() => void handleLookup()}
            />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {isDealer ? (
                warranties.slice(0, 3).map((w) => (
                  <ErpButton
                    key={w.id}
                    title={`${w.customer.fullName} • ${w.batteryUnit.serialNumber}`}
                    variant="outline"
                    style={styles.sampleBtn}
                    onPress={() => {
                      setScanCode(w.batteryUnit.serialNumber);
                      void handleLookup(w.batteryUnit.serialNumber);
                    }}
                  />
                ))
              ) : (
                <>
                  <ErpButton
                    title="Active Sample"
                    variant="outline"
                    style={styles.sampleBtn}
                    onPress={() => {
                      setScanCode('EXD55-2026-006');
                      void handleLookup('EXD55-2026-006');
                    }}
                  />
                  <ErpButton
                    title="Expired Sample"
                    variant="outline"
                    style={styles.sampleBtn}
                    onPress={() => {
                      setScanCode('EXD55-2026-EXP1');
                      void handleLookup('EXD55-2026-EXP1');
                    }}
                  />
                </>
              )}
            </View>
          </ErpCard>

          {recoveryResult ? (
            <ErpCard
              title={recoveryResult.unit.product.name}
              subtitle={`${recoveryResult.unit.product.company.name} • ${recoveryResult.unit.product.capacityAh}Ah/${recoveryResult.unit.product.voltage}V • Barcode: ${recoveryResult.unit.barcode || recoveryResult.unit.serialNumber} • Serial: ${recoveryResult.unit.serialNumber}`}
              icon="shield-checkmark-outline"
              rightSlot={
                <StatusPill
                  label={
                    recoveryResult.warranty
                      ? recoveryResult.decision.canProvideWarranty
                        ? 'ACTIVE'
                        : 'NOT ACTIVE'
                      : recoveryResult.dealerWarranty
                        ? recoveryResult.dealerWarranty.isActive
                          ? 'OWNER→DEALER ACTIVE'
                          : 'OWNER→DEALER EXPIRED'
                        : 'IN SHOP STOCK'
                  }
                  tone={
                    recoveryResult.warranty
                      ? recoveryResult.decision.canProvideWarranty
                        ? 'success'
                        : 'danger'
                      : recoveryResult.dealerWarranty
                        ? recoveryResult.dealerWarranty.isActive
                          ? 'success'
                          : 'danger'
                        : 'info'
                  }
                />
              }
            >
              {recoveryResult.warranty ? (
                <>
                  <View
                    style={[
                      styles.decisionBanner,
                      recoveryResult.decision.canProvideWarranty
                        ? styles.eligibilityValid
                        : styles.eligibilityBlocked,
                    ]}
                  >
                    <Ionicons
                      name={
                        recoveryResult.decision.canProvideWarranty
                          ? 'checkmark-circle'
                          : 'close-circle'
                      }
                      size={26}
                      color={
                        recoveryResult.decision.canProvideWarranty
                          ? ErpColors.successText
                          : ErpColors.dangerText
                      }
                    />
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          styles.decisionTitle,
                          {
                            color: recoveryResult.decision.canProvideWarranty
                              ? ErpColors.successText
                              : ErpColors.dangerText,
                          },
                        ]}
                      >
                        {recoveryResult.dealerWarranty
                          ? recoveryResult.decision.canProvideWarranty
                            ? 'DEALER → CUSTOMER WARRANTY IS ACTIVE'
                            : 'DEALER → CUSTOMER WARRANTY NOT ACTIVE'
                          : recoveryResult.decision.canProvideWarranty
                            ? 'SHOP → CUSTOMER WARRANTY IS ACTIVE'
                            : 'SHOP → CUSTOMER WARRANTY NOT ACTIVE'}
                      </Text>
                      <Text
                        style={[
                          styles.eligibilityText,
                          {
                            color: recoveryResult.decision.canProvideWarranty
                              ? ErpColors.successText
                              : ErpColors.dangerText,
                          },
                        ]}
                      >
                        {recoveryResult.decision.message}
                      </Text>
                    </View>
                  </View>

                  {recoveryResult.dealerWarranty ? (
                    <View
                      style={[
                        styles.decisionBanner,
                        recoveryResult.dealerWarranty.isActive
                          ? styles.eligibilityValid
                          : styles.eligibilityBlocked,
                      ]}
                    >
                      <Ionicons
                        name={recoveryResult.dealerWarranty.isActive ? 'business' : 'alert-circle'}
                        size={22}
                        color={
                          recoveryResult.dealerWarranty.isActive
                            ? ErpColors.successText
                            : ErpColors.dangerText
                        }
                      />
                      <View style={{ flex: 1 }}>
                        <Text
                          style={[
                            styles.decisionTitle,
                            {
                              color: recoveryResult.dealerWarranty.isActive
                                ? ErpColors.successText
                                : ErpColors.dangerText,
                            },
                          ]}
                        >
                          Owner → Dealer Warranty ({recoveryResult.dealerWarranty.durationMonths} Months):{' '}
                          {recoveryResult.dealerWarranty.isActive ? 'ACTIVE' : 'EXPIRED'}
                        </Text>
                        <Text style={styles.sub}>
                          {recoveryResult.dealerWarranty.dealerName
                            ? `Dealer: ${recoveryResult.dealerWarranty.dealerName}${recoveryResult.dealerWarranty.dealerCode ? ` (${recoveryResult.dealerWarranty.dealerCode})` : ''} • `
                            : ''}
                          {recoveryResult.dealerWarranty.transferNumber
                            ? `Owner Bill: ${recoveryResult.dealerWarranty.transferNumber} • `
                            : ''}
                          Started {formatDate(recoveryResult.dealerWarranty.startDate)} → Valid until{' '}
                          {formatDate(recoveryResult.dealerWarranty.endDate)}
                        </Text>
                      </View>
                    </View>
                  ) : null}
                </>
              ) : recoveryResult.dealerWarranty ? (
                <>
                  <View
                    style={[
                      styles.decisionBanner,
                      recoveryResult.dealerWarranty.isActive
                        ? styles.eligibilityValid
                        : styles.eligibilityBlocked,
                    ]}
                  >
                    <Ionicons
                      name={
                        recoveryResult.dealerWarranty.isActive ? 'checkmark-circle' : 'close-circle'
                      }
                      size={26}
                      color={
                        recoveryResult.dealerWarranty.isActive
                          ? ErpColors.successText
                          : ErpColors.dangerText
                      }
                    />
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          styles.decisionTitle,
                          {
                            color: recoveryResult.dealerWarranty.isActive
                              ? ErpColors.successText
                              : ErpColors.dangerText,
                          },
                        ]}
                      >
                        {recoveryResult.dealerWarranty.isActive
                          ? `OWNER → DEALER WARRANTY IS ACTIVE (${recoveryResult.dealerWarranty.durationMonths} Months)`
                          : `OWNER → DEALER WARRANTY EXPIRED (${recoveryResult.dealerWarranty.durationMonths} Months)`}
                      </Text>
                      <Text
                        style={[
                          styles.eligibilityText,
                          {
                            color: recoveryResult.dealerWarranty.isActive
                              ? ErpColors.successText
                              : ErpColors.dangerText,
                          },
                        ]}
                      >
                        {recoveryResult.dealerWarranty.dealerName
                          ? `Dealer: ${recoveryResult.dealerWarranty.dealerName}${recoveryResult.dealerWarranty.dealerCode ? ` (${recoveryResult.dealerWarranty.dealerCode})` : ''} • `
                          : ''}
                        {recoveryResult.dealerWarranty.transferNumber
                          ? `Owner Bill: ${recoveryResult.dealerWarranty.transferNumber} • `
                          : ''}
                        Started {formatDate(recoveryResult.dealerWarranty.startDate)} → Valid until{' '}
                        {formatDate(recoveryResult.dealerWarranty.endDate)}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.replaceBox}>
                    <Text style={styles.replaceTitle}>
                      Dealer → Customer Retail Warranty: Not Started Yet
                    </Text>
                    <Text style={styles.sub}>
                      Battery is currently in Dealer Stock. Customer retail warranty starts separately when the Dealer sells it to a customer.
                    </Text>
                  </View>
                </>
              ) : (
                <View style={styles.replaceBox}>
                  <Text style={styles.replaceTitle}>
                    In Main Shop Stock — Warranty Not Started Yet
                  </Text>
                  <Text style={styles.sub}>
                    This battery has not been sold to a Dealer or retail Customer yet.
                  </Text>
                </View>
              )}

              {recoveryResult.warranty?.isReplacementWarranty ? (
                <View style={styles.replaceBox}>
                  <Text style={styles.replaceTitle}>
                    Carried-Forward Replacement Warranty (Replaced from {recoveryResult.warranty.replacedFromSerial ?? 'old unit'})
                  </Text>
                  <Text style={styles.sub}>
                    Warranty continues on the OLD battery&apos;s bill date ({formatDate(recoveryResult.warranty.startDate)}) and original expiry date ({formatDate(recoveryResult.warranty.endDate)}).
                  </Text>
                </View>
              ) : null}

              {recoveryResult.warranty && !recoveryResult.sale ? (
                <View style={styles.replaceBox}>
                  <Text style={styles.replaceTitle}>
                    {isDealer
                      ? 'Main Shop Retail Battery (Private Customer Bill)'
                      : 'Dealer Retail Battery (Dealer Bill is Private to Dealer)'}
                  </Text>
                  <Text style={styles.sub}>
                    {isDealer
                      ? 'This battery was billed by Main Shop. Warranty status is shown above; customer bill stays private to Main Shop (no print for Dealer).'
                      : 'This battery was billed by a Dealer. Warranty status is shown above; customer bill stays private to that Dealer.'}
                  </Text>
                  <Text style={styles.sub}>
                    Warranty Limit: {recoveryResult.warranty.durationMonths} Months • Bill Date:{' '}
                    {formatDate(recoveryResult.warranty.startDate)} • Valid Until:{' '}
                    {formatDate(recoveryResult.warranty.endDate)}
                  </Text>
                </View>
              ) : null}

              {recoveryResult.customer && recoveryResult.sale && recoveryResult.warranty ? (
                <>
                  <View style={styles.kpiRow}>
                    <KpiTile
                      label="Buyer / Customer Record"
                      value={recoveryResult.customer.fullName}
                      hint={`${recoveryResult.customer.phone}${recoveryResult.customer.address ? ` • ${recoveryResult.customer.address}` : ''}`}
                      icon="person-outline"
                      tone="blue"
                    />
                    <KpiTile
                      label="Bill Date"
                      value={formatDate(recoveryResult.sale.soldAt)}
                      hint={`Invoice: ${recoveryResult.sale.invoiceNumber}`}
                      icon="calendar-outline"
                      tone="blue"
                    />
                  </View>

                  <View style={styles.kpiRow}>
                    <KpiTile
                      label="Payment Recorded"
                      value={formatCurrency(recoveryResult.sale.paidAmount)}
                      hint={`${recoveryResult.sale.paymentMethod} • ${recoveryResult.sale.paymentStatus}`}
                      icon="card-outline"
                      tone="emerald"
                    />
                    <KpiTile
                      label="Owner Warranty Limit"
                      value={`${recoveryResult.warranty.durationMonths} Months`}
                      hint={
                        recoveryResult.warranty.isCurrentlyValid
                          ? `${recoveryResult.warranty.monthsRemaining ?? Math.max(0, Number((recoveryResult.warranty.daysRemaining / 30.4375).toFixed(1)))} Months left • Until ${formatDate(recoveryResult.warranty.endDate)}`
                          : `Expired ${formatDate(recoveryResult.warranty.endDate)}`
                      }
                      icon="time-outline"
                      tone={recoveryResult.warranty.isCurrentlyValid ? 'emerald' : 'rose'}
                    />
                  </View>

                  <View style={styles.replaceBox}>
                    <Text style={styles.replaceTitle}>
                      Complete Bill Summary ({recoveryResult.sale.totalBatteriesInBill ?? 1} Batteries in Bill{' '}
                      {recoveryResult.sale.invoiceNumber})
                    </Text>
                    <Text style={styles.sub}>
                      Bill Total: {formatCurrency(recoveryResult.sale.totalAmount)} • Paid:{' '}
                      {formatCurrency(recoveryResult.sale.paidAmount)} • Balance:{' '}
                      {formatCurrency(
                        recoveryResult.sale.balanceDue ??
                          Math.max(0, recoveryResult.sale.totalAmount - recoveryResult.sale.paidAmount),
                      )}
                    </Text>
                    {(recoveryResult.sale.items ?? []).map((item) => (
                      <Text key={item.id} style={styles.sub}>
                        • {item.productName} × {item.quantity} ({formatCurrency(item.lineTotal)}) — Barcodes:{' '}
                        {item.barcodes.join(', ')}
                      </Text>
                    ))}
                    {recoveryResult.customer.phone === 'Protected' ? (
                      <Text style={styles.sub}>
                        {isDealer
                          ? 'This battery was billed by Main Shop. Customer bill details are private to Main Shop.'
                          : 'This battery was billed by a Dealer to their retail customer. Customer retail bill details stay private to the Dealer.'}
                      </Text>
                    ) : (
                      <ErpButton
                        title={`Open Complete Bill (${recoveryResult.sale.invoiceNumber})`}
                        icon="document-text-outline"
                        variant="secondary"
                        onPress={() =>
                          void handleOpenFullBill(
                            recoveryResult.sale?.invoiceId || recoveryResult.sale?.invoiceNumber || '',
                          )
                        }
                      />
                    )}
                  </View>

                  {recoveryResult.decision.canProvideWarranty ? (
                    <ErpButton
                      title="Issue Replacement Battery / File Claim"
                      icon="swap-horizontal-outline"
                      onPress={() => {
                        setClaimSerial(recoveryResult.unit.serialNumber);
                        void checkClaimEligibility(recoveryResult.unit.serialNumber);
                        setTab('claims');
                      }}
                    />
                  ) : null}
                </>
              ) : null}
            </ErpCard>
          ) : null}
        </>
      ) : null}

      {tab === 'warranties' ? (
        <ErpCard
          title="Registered Warranties"
          subtitle="Tracks Bill Date, Payment Method, Warranty Limit & Active/Expired Status"
          icon="shield-checkmark-outline"
        >
          {warranties.map((w) => (
            <View key={w.id} style={styles.row}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.rowTitle}>
                  {w.warrantyNumber} • {w.batteryUnit.serialNumber}
                </Text>
                <Text style={styles.sub}>
                  {w.product.name} • {w.customer.fullName} ({w.customer.phone})
                </Text>
                {w.sale ? (
                  <Text style={styles.sub}>
                    Bill Date {formatDate(w.sale.soldAt)} • Paid{' '}
                    {formatCurrency(w.sale.paidAmount)} via {w.sale.paymentMethod}
                  </Text>
                ) : null}
                <Text style={styles.sub}>
                  Warranty: {w.durationMonths} Months • {formatDate(w.startDate)} → {formatDate(w.endDate)}
                  {w.isReplacementWarranty ? ` • Carried from ${w.replacedFromSerial}` : ''}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 6 }}>
                <StatusPill
                  label={w.status}
                  tone={w.status === 'ACTIVE' ? 'success' : w.status === 'CLAIMED' ? 'info' : 'danger'}
                />
                {w.sale?.invoiceNumber ? (
                  <ErpButton
                    title="View Bill"
                    icon="document-text-outline"
                    variant="outline"
                    style={styles.sampleBtn}
                    onPress={() => void handleOpenFullBill(w.sale!.invoiceNumber)}
                  />
                ) : null}
              </View>
            </View>
          ))}
        </ErpCard>
      ) : null}

      {tab === 'claims' ? (
        <>
          <ErpCard
            title="Claim & Replacement Battery"
            subtitle="Only ACTIVE warranties get a replacement battery; EXPIRED warranties are blocked"
            icon="medkit-outline"
          >
            <BarcodeScanBar
              onCameraPress={() => openScanner('claim')}
              onGalleryPress={() => void handleGalleryPickFor('claim')}
              galleryLoading={galleryLoadingTarget === 'claim'}
            />
            <ErpInput
              label="Defective Battery Serial or QR ID"
              value={claimSerial}
              onChangeText={(val) => {
                setClaimSerial(val);
                setClaimEligibility(null);
              }}
              autoCapitalize="characters"
              placeholder="EXD55-2026-006"
              returnKeyType="search"
              onSubmitEditing={() => void checkClaimEligibility()}
            />
            <ErpButton
              title="Check Warranty Active / Not Active"
              icon="shield-checkmark-outline"
              variant="outline"
              onPress={() => void checkClaimEligibility()}
            />
            {claimEligibility ? (
              <View
                style={[
                  styles.eligibilityBox,
                  claimEligibility.decision.canProvideWarranty
                    ? styles.eligibilityValid
                    : styles.eligibilityBlocked,
                ]}
              >
                <Text
                  style={[
                    styles.eligibilityText,
                    {
                      color: claimEligibility.decision.canProvideWarranty
                        ? ErpColors.successText
                        : ErpColors.dangerText,
                    },
                  ]}
                >
                  {claimEligibility.decision.message}
                </Text>
                {claimEligibility.customer && claimEligibility.sale && claimEligibility.warranty ? (
                  <View style={{ marginTop: 8, gap: 4 }}>
                    <Text style={styles.sub}>
                      Buyer: {claimEligibility.customer.fullName} ({claimEligibility.customer.phone})
                    </Text>
                    <Text style={styles.sub}>
                      Bill: {claimEligibility.sale.invoiceNumber} • Date: {formatDate(claimEligibility.sale.soldAt)} •{' '}
                      Paid {formatCurrency(claimEligibility.sale.paidAmount)} /{' '}
                      {formatCurrency(claimEligibility.sale.totalAmount)} ({claimEligibility.sale.paymentMethod})
                    </Text>
                    {claimEligibility.customer.phone !== 'Protected' ? (
                      <ErpButton
                        title={`Open Complete Bill (${claimEligibility.sale.invoiceNumber})`}
                        icon="document-text-outline"
                        variant="secondary"
                        style={styles.sampleBtn}
                        onPress={() =>
                          void handleOpenFullBill(
                            claimEligibility.sale?.invoiceId || claimEligibility.sale?.invoiceNumber || '',
                          )
                        }
                      />
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : null}
            <ErpInput
              label="Issue / Complaint Description"
              value={claimIssue}
              onChangeText={setClaimIssue}
              placeholder="Battery not holding charge / dead cell"
            />

            {claimEligibility?.warranty && claimEligibility?.decision.canProvideWarranty ? (
              <View style={styles.replaceBox}>
                <Text style={styles.replaceTitle}>
                  {isDealer
                    ? 'Optional: Select Replacement Battery from Your Dealer Stock'
                    : 'Optional: Select Replacement Battery from Shop Stock'}
                </Text>
                <SerialPicker
                  units={shopUnits}
                  selectedSerials={selectedReplacement}
                  onToggleSerial={(sn) =>
                    setSelectedReplacement((prev) => (prev.includes(sn) ? [] : [sn]))
                  }
                  onScanPress={() => setScannerTarget('replace')}
                  priceMode="retail"
                  emptyMessage={
                    isDealer
                      ? 'No dealer stock batteries available for replacement.'
                      : 'No shop batteries available for replacement.'
                  }
                />
              </View>
            ) : null}

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <ErpButton
                title="Submit Claim Only"
                icon="send-outline"
                variant="secondary"
                style={{ flex: 1 }}
                disabled={Boolean(
                  claimEligibility &&
                    (!claimEligibility.warranty || !claimEligibility.decision.canProvideWarranty),
                )}
                onPress={() => void handleFileClaim(false)}
              />
              <ErpButton
                title="Issue Replacement Battery"
                icon="swap-horizontal-outline"
                style={{ flex: 1 }}
                disabled={Boolean(
                  (claimEligibility &&
                    (!claimEligibility.warranty || !claimEligibility.decision.canProvideWarranty)) ||
                    selectedReplacement.length === 0,
                )}
                onPress={() => void handleFileClaim(true)}
              />
            </View>
          </ErpCard>

          <ErpCard title="Warranty Claims Queue" icon="list-outline">
            {claims.map((c) => (
              <View key={c.id} style={styles.claimBox}>
                <View style={styles.rowTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>
                      {c.claimNumber} • {c.batteryUnit.serialNumber}
                    </Text>
                    <Text style={styles.sub}>
                      {c.customer.fullName} • {c.batteryUnit.product.name} • {formatDate(c.claimedAt)}
                    </Text>
                  </View>
                  <StatusPill
                    label={c.status}
                    tone={
                      c.status === 'PENDING'
                        ? 'warning'
                        : c.status === 'REJECTED'
                          ? 'danger'
                          : 'success'
                    }
                  />
                </View>
                <Text style={styles.sub}>{c.issueDescription}</Text>
                {c.replacementUnit ? (
                  <Text style={styles.replacedTag}>
                    Replaced With New Battery: {c.replacementUnit.serialNumber} (
                    {c.replacementUnit.qrCodeId})
                  </Text>
                ) : null}
                {c.dealerClaim ? (
                  <Text style={styles.sub}>
                    Owner Warranty Claim: {c.dealerClaim.claimNumber} ({c.dealerClaim.status})
                  </Text>
                ) : isDealer ? (
                  <ErpButton
                    title="Claim Warranty from Owner / Company"
                    icon="return-up-back-outline"
                    variant="outline"
                    style={styles.sampleBtn}
                    onPress={() => {
                      setDealerClaimSerial(c.batteryUnit.serialNumber);
                      setDealerClaimIssue(c.issueDescription || 'Defective customer claim battery');
                      setDealerClaimCustomerClaimId(c.id);
                      setTab('dealer_claims');
                    }}
                  />
                ) : null}
                {c.status === 'PENDING' || c.status === 'APPROVED' ? (
                  <View style={{ gap: 8 }}>
                    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                      {c.status === 'PENDING' ? (
                        <ErpButton
                          title="Approve"
                          icon="checkmark-circle-outline"
                          variant="secondary"
                          style={{ flex: 1, paddingVertical: 8 }}
                          onPress={() => void handleResolveClaim(c.id, 'APPROVED')}
                        />
                      ) : null}
                      <ErpButton
                        title={
                          activeClaimForReplace === c.id
                            ? 'Cancel Replace'
                            : 'Give Replacement Battery'
                        }
                        icon="swap-horizontal-outline"
                        style={{ flex: 1, paddingVertical: 8 }}
                        onPress={() =>
                          setActiveClaimForReplace((prev) => (prev === c.id ? null : c.id))
                        }
                      />
                      {c.status === 'PENDING' ? (
                        <ErpButton
                          title="Reject"
                          icon="close-circle-outline"
                          variant="outline"
                          style={{ paddingVertical: 8 }}
                          onPress={() => void handleResolveClaim(c.id, 'REJECTED')}
                        />
                      ) : null}
                    </View>

                    {activeClaimForReplace === c.id ? (
                      <View style={styles.replaceBox}>
                        <SerialPicker
                          units={shopUnits}
                          selectedSerials={selectedReplacement}
                          onToggleSerial={(sn) =>
                            setSelectedReplacement((prev) => (prev.includes(sn) ? [] : [sn]))
                          }
                          onScanPress={() => setScannerTarget('replace')}
                          priceMode="retail"
                          emptyMessage={
                            isDealer
                              ? 'No dealer stock batteries available for replacement.'
                              : 'No shop batteries available for replacement.'
                          }
                        />
                        <ErpButton
                          title={
                            selectedReplacement[0]
                              ? `Confirm Replace with ${selectedReplacement[0]}`
                              : 'Select a Battery Above'
                          }
                          disabled={selectedReplacement.length === 0}
                          onPress={() =>
                            void handleResolveClaim(c.id, 'REPLACED', selectedReplacement[0])
                          }
                        />
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </View>
            ))}
          </ErpCard>
        </>
      ) : null}

      {tab === 'dealer_claims' ? (
        <>
          <ErpCard
            title="Check Owner → Dealer Warranty (Replace / Reject Decision)"
            subtitle="Owner-to-Dealer warranty starts on the Owner Transfer Bill date; Customer warranty starts separately on retail bill"
            icon="shield-checkmark-outline"
          >
            <BarcodeScanBar
              onCameraPress={() => openScanner('dealer_check')}
              onGalleryPress={() => void handleGalleryPickFor('dealer_check')}
              galleryLoading={galleryLoadingTarget === 'dealer_check'}
            />
            <ErpInput
              label="Battery Barcode or Serial Number"
              value={dealerCheckCode}
              onChangeText={setDealerCheckCode}
              autoCapitalize="characters"
              placeholder="Enter battery barcode or serial..."
              returnKeyType="search"
              onSubmitEditing={() => void handleCheckDealerOwnerWarranty()}
            />
            <ErpButton
              title="Check Owner → Dealer Warranty Active / Expired"
              icon="search-outline"
              onPress={() => void handleCheckDealerOwnerWarranty()}
            />

            {dealerCheckResult ? (
              <View style={{ gap: 8 }}>
                <View
                  style={[
                    styles.decisionBanner,
                    dealerCheckResult.decision.canApproveAndReplace
                      ? styles.eligibilityValid
                      : styles.eligibilityBlocked,
                  ]}
                >
                  <Ionicons
                    name={
                      dealerCheckResult.decision.canApproveAndReplace
                        ? 'checkmark-circle'
                        : 'close-circle'
                    }
                    size={24}
                    color={
                      dealerCheckResult.decision.canApproveAndReplace
                        ? ErpColors.successText
                        : ErpColors.dangerText
                    }
                  />
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[
                        styles.decisionTitle,
                        {
                          color: dealerCheckResult.decision.canApproveAndReplace
                            ? ErpColors.successText
                            : ErpColors.dangerText,
                        },
                      ]}
                    >
                      {dealerCheckResult.decision.canApproveAndReplace
                        ? 'OWNER WARRANTY ACTIVE — APPROVE & REPLACE ALLOWED'
                        : 'OWNER WARRANTY EXPIRED / NOT APPROVED — CANNOT REPLACE'}
                    </Text>
                    <Text
                      style={[
                        styles.eligibilityText,
                        {
                          color: dealerCheckResult.decision.canApproveAndReplace
                            ? ErpColors.successText
                            : ErpColors.dangerText,
                        },
                      ]}
                    >
                      {dealerCheckResult.decision.message}
                    </Text>
                  </View>
                </View>

                <View style={styles.replaceBox}>
                  <Text style={styles.replaceTitle}>
                    {dealerCheckResult.unit.product.name} • Barcode: {dealerCheckResult.unit.barcode}
                  </Text>
                  {dealerCheckResult.dealer ? (
                    <Text style={styles.sub}>
                      Dealer: {dealerCheckResult.dealer.name} ({dealerCheckResult.dealer.code})
                    </Text>
                  ) : null}
                  {dealerCheckResult.transfer ? (
                    <Text style={styles.sub}>
                      Owner → Dealer Bill: {dealerCheckResult.transfer.transferNumber} (
                      {formatDate(dealerCheckResult.transfer.transferredAt)})
                    </Text>
                  ) : null}
                  {dealerCheckResult.customerWarranty ? (
                    <Text style={styles.sub}>
                      Dealer → Customer Warranty (Separate): {dealerCheckResult.customerWarranty.warrantyNumber}{' '}
                      ({dealerCheckResult.customerWarranty.status}, Bill {dealerCheckResult.customerWarranty.invoiceNumber},{' '}
                      {formatDate(dealerCheckResult.customerWarranty.startDate)} →{' '}
                      {formatDate(dealerCheckResult.customerWarranty.endDate)})
                    </Text>
                  ) : null}
                </View>
              </View>
            ) : null}
          </ErpCard>

          {isDealer ? (
            <ErpCard
              title="Claim Warranty from Owner / Company"
              subtitle="Submit a defective battery (within your Owner-to-Dealer warranty) to get replacement stock from Owner"
              icon="business-outline"
            >
              <BarcodeScanBar
                onCameraPress={() => openScanner('dealer_claim')}
                onGalleryPress={() => void handleGalleryPickFor('dealer_claim')}
                galleryLoading={galleryLoadingTarget === 'dealer_claim'}
              />
              {claimedUnitsForDealer.length > 0 ? (
                <View style={{ gap: 6 }}>
                  <Text style={styles.sub}>
                    Quick-Pick Claimed Batteries in Your Hand ({claimedUnitsForDealer.length}):
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {claimedUnitsForDealer.slice(0, 6).map((u) => (
                      <ErpButton
                        key={u.id}
                        title={`${u.barcode || u.serialNumber}`}
                        variant={dealerClaimSerial === u.serialNumber ? 'primary' : 'outline'}
                        style={styles.sampleBtn}
                        onPress={() => setDealerClaimSerial(u.serialNumber)}
                      />
                    ))}
                  </View>
                </View>
              ) : null}
              <ErpInput
                label="Defective Battery Barcode or Serial Number"
                value={dealerClaimSerial}
                onChangeText={setDealerClaimSerial}
                autoCapitalize="characters"
                placeholder="Scan or enter battery serial..."
              />
              <ErpInput
                label="Defect / Claim Reason"
                value={dealerClaimIssue}
                onChangeText={setDealerClaimIssue}
                placeholder="Customer returned dead cell / charging failure"
              />
              <ErpButton
                title="Submit Claim to Owner / Company"
                icon="paper-plane-outline"
                onPress={() => void handleFileDealerClaim()}
              />
            </ErpCard>
          ) : null}

          <ErpCard
            title={
              isDealer
                ? `My Warranty Claims to Owner (${dealerClaims.length})`
                : `Dealer Warranty Claims Queue (${dealerClaims.length})`
            }
            subtitle={
              isDealer
                ? 'Tracks Owner-to-Dealer warranty status and replacement units sent by Owner'
                : isAdmin
                  ? 'Verify Dealer Owner-Warranty and issue replacement battery from Shop Stock'
                  : 'View only — Only Owner (Admin) can approve or replace Dealer warranty claims'
            }
            icon="shield-outline"
          >
            {dealerClaims.length === 0 ? (
              <Text style={styles.sub}>No dealer-to-owner warranty claims yet.</Text>
            ) : (
              dealerClaims.map((dc) => (
                <View key={dc.id} style={styles.claimBox}>
                  <View style={styles.rowTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle}>
                        {dc.claimNumber} • {dc.batteryUnit.barcode || dc.batteryUnit.serialNumber}
                      </Text>
                      <Text style={styles.sub}>
                        {dc.dealer.name} ({dc.dealer.code}) • {dc.batteryUnit.product.name} •{' '}
                        {formatDate(dc.claimedAt)}
                      </Text>
                      {dc.batteryUnit.transferItem?.transfer ? (
                        <Text style={styles.sub}>
                          Owner Bill: {dc.batteryUnit.transferItem.transfer.transferNumber} (
                          {formatDate(dc.batteryUnit.transferItem.transfer.transferredAt)})
                        </Text>
                      ) : null}
                      {dc.ownerWarranty ? (
                        <View
                          style={[
                            styles.eligibilityBox,
                            dc.ownerWarranty.isActive
                              ? styles.eligibilityValid
                              : styles.eligibilityBlocked,
                            { marginTop: 4 },
                          ]}
                        >
                          <Text
                            style={[
                              styles.eligibilityText,
                              {
                                color: dc.ownerWarranty.isActive
                                  ? ErpColors.successText
                                  : ErpColors.dangerText,
                              },
                            ]}
                          >
                            {dc.ownerWarranty.isActive
                              ? `OWNER WARRANTY ACTIVE (${dc.ownerWarranty.durationMonths}m until ${formatDate(dc.ownerWarranty.endDate)}) — Replace Allowed`
                              : `OWNER WARRANTY EXPIRED (${formatDate(dc.ownerWarranty.endDate)}) — Warranty Approve Nahi Hogi`}
                          </Text>
                        </View>
                      ) : (
                        <View style={[styles.eligibilityBox, styles.eligibilityBlocked, { marginTop: 4 }]}>
                          <Text style={[styles.eligibilityText, { color: ErpColors.dangerText }]}>
                            No Owner-to-Dealer warranty record — Cannot Approve
                          </Text>
                        </View>
                      )}
                      {dc.customerClaim ? (
                        <Text style={styles.sub}>
                          Linked Customer Claim: {dc.customerClaim.claimNumber}
                        </Text>
                      ) : null}
                    </View>
                    <StatusPill
                      label={dc.status}
                      tone={
                        dc.status === 'PENDING'
                          ? 'warning'
                          : dc.status === 'REJECTED'
                            ? 'danger'
                            : 'success'
                      }
                    />
                  </View>

                  <Text style={styles.sub}>{dc.issueDescription}</Text>

                  {dc.replacementUnit ? (
                    <Text style={styles.replacedTag}>
                      Owner Sent Replacement: {dc.replacementUnit.barcode || dc.replacementUnit.serialNumber}{' '}
                      ({dc.replacementUnit.qrCodeId})
                      {dc.replacementUnit.dealerWarrantyEndDate
                        ? ` • Warranty until ${formatDate(dc.replacementUnit.dealerWarrantyEndDate)}`
                        : ''}
                    </Text>
                  ) : null}

                  {isAdmin && (dc.status === 'PENDING' || dc.status === 'APPROVED') ? (
                    <View style={{ gap: 8 }}>
                      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                        {dc.ownerWarranty?.isActive && dc.status === 'PENDING' ? (
                          <ErpButton
                            title="Approve"
                            icon="checkmark-circle-outline"
                            variant="secondary"
                            style={{ flex: 1, paddingVertical: 8 }}
                            onPress={() => void handleResolveDealerClaim(dc.id, 'APPROVED')}
                          />
                        ) : null}
                        {dc.ownerWarranty?.isActive ? (
                          <ErpButton
                            title={
                              activeDealerClaimForReplace === dc.id
                                ? 'Cancel Replace'
                                : 'Send Replacement to Dealer'
                            }
                            icon="swap-horizontal-outline"
                            style={{ flex: 1, paddingVertical: 8 }}
                            onPress={() =>
                              setActiveDealerClaimForReplace((prev) =>
                                prev === dc.id ? null : dc.id,
                              )
                            }
                          />
                        ) : null}
                        {dc.status === 'PENDING' ? (
                          <ErpButton
                            title="Reject"
                            icon="close-circle-outline"
                            variant="outline"
                            style={{ paddingVertical: 8 }}
                            onPress={() => void handleResolveDealerClaim(dc.id, 'REJECTED')}
                          />
                        ) : null}
                      </View>

                      {activeDealerClaimForReplace === dc.id ? (
                        <View style={styles.replaceBox}>
                          <SerialPicker
                            units={shopUnits}
                            selectedSerials={selectedDealerReplacement}
                            onToggleSerial={(sn) =>
                              setSelectedDealerReplacement((prev) =>
                                prev.includes(sn) ? [] : [sn],
                              )
                            }
                            onScanPress={() => setScannerTarget('dealer_replace')}
                            priceMode="wholesale"
                            emptyMessage="No shop stock batteries available to send as replacement."
                          />
                          <ErpButton
                            title={
                              selectedDealerReplacement[0]
                                ? `Confirm Send ${selectedDealerReplacement[0]} to Dealer`
                                : 'Select a Shop Battery Above'
                            }
                            disabled={selectedDealerReplacement.length === 0}
                            onPress={() =>
                              void handleResolveDealerClaim(
                                dc.id,
                                'REPLACED',
                                selectedDealerReplacement[0],
                              )
                            }
                          />
                        </View>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              ))
            )}
          </ErpCard>
        </>
      ) : null}

      <QrScannerModal
        visible={scannerTarget !== null}
        title={
          scannerTarget === 'replace' || scannerTarget === 'dealer_replace'
            ? 'Scan Replacement Battery QR'
            : scannerTarget === 'claim' || scannerTarget === 'dealer_claim'
              ? 'Scan Defective Battery QR'
              : 'Scan Battery QR for Warranty Check'
        }
        onClose={() => setScannerTarget(null)}
        onScanned={(scannedCode) => {
          if (scannerTarget === 'dealer_check') {
            setDealerCheckCode(scannedCode);
            void handleCheckDealerOwnerWarranty(scannedCode);
          } else if (scannerTarget === 'dealer_replace') {
            const match = shopUnits.find(
              (u) =>
                (u.barcode && u.barcode.toUpperCase() === scannedCode.toUpperCase()) ||
                u.serialNumber.toUpperCase() === scannedCode.toUpperCase() ||
                u.qrCodeId.toUpperCase() === scannedCode.toUpperCase(),
            );
            if (match) {
              setSelectedDealerReplacement([match.serialNumber]);
            } else {
              setMsg({
                text: `Scanned battery "${scannedCode}" is not available in Shop Stock.`,
                tone: 'error',
              });
            }
          } else if (scannerTarget === 'dealer_claim') {
            setDealerClaimSerial(scannedCode);
          } else if (scannerTarget === 'replace') {
            const match = shopUnits.find(
              (u) =>
                (u.barcode && u.barcode.toUpperCase() === scannedCode.toUpperCase()) ||
                u.serialNumber.toUpperCase() === scannedCode.toUpperCase() ||
                u.qrCodeId.toUpperCase() === scannedCode.toUpperCase(),
            );
            if (match) {
              setSelectedReplacement([match.serialNumber]);
            } else {
              setMsg({
                text: `Scanned battery "${scannedCode}" is not available in ${isDealer ? 'Dealer' : 'Shop'} Stock for replacement.`,
                tone: 'error',
              });
            }
          } else if (scannerTarget === 'claim') {
            setClaimSerial(scannedCode);
            void checkClaimEligibility(scannedCode);
          } else {
            setScanCode(scannedCode);
            void handleLookup(scannedCode);
          }
        }}
      />

      <InvoiceModal invoice={activeInvoice} onClose={() => setActiveInvoice(null)} />
    </ErpScreen>
  );
}

const styles = StyleSheet.create({
  alertBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 13,
    borderRadius: 14,
    borderWidth: 1,
  },
  sampleBtn: { paddingVertical: 7, paddingHorizontal: 10 },
  kpiRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  decisionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  decisionTitle: { fontSize: 14, fontWeight: '800', marginBottom: 2 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: ErpColors.border,
    gap: 8,
  },
  claimBox: {
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: ErpColors.border,
    gap: 8,
  },
  replaceBox: {
    backgroundColor: ErpColors.primarySoft,
    borderWidth: 1,
    borderColor: ErpColors.primaryBorder,
    borderRadius: 14,
    padding: 12,
    gap: 10,
  },
  replaceTitle: { fontSize: 13, fontWeight: '700', color: ErpColors.primaryDark },
  photoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: ErpColors.surfaceMuted,
    borderWidth: 1,
    borderColor: ErpColors.border,
    borderRadius: 12,
    padding: 10,
  },
  savedBarcodePhoto: {
    width: 68,
    height: 68,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: ErpColors.border,
  },
  replacedTag: { fontSize: 12, fontWeight: '700', color: ErpColors.successText },
  rowTitle: { fontSize: 14, fontWeight: '700', color: ErpColors.textPrimary },
  sub: { fontSize: 12, color: ErpColors.textSecondary },
  eligibilityBox: { padding: 11, borderRadius: 12, borderWidth: 1 },
  eligibilityValid: { backgroundColor: ErpColors.successBg, borderColor: ErpColors.successBorder },
  eligibilityBlocked: { backgroundColor: ErpColors.dangerBg, borderColor: ErpColors.dangerBorder },
  eligibilityText: { fontSize: 12, fontWeight: '700' },
});
