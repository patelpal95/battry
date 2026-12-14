import { Ionicons } from '@expo/vector-icons';
import { USER_ROLES, type PublicWarrantyLookup } from '@batterypro/shared';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ErpButton } from '@/components/ErpButton';
import { ErpCard } from '@/components/ErpCard';
import { ErpInput } from '@/components/ErpInput';
import { ErpScreen, KpiTile } from '@/components/ErpScreen';
import { InvoiceModal, type InvoiceDetail } from '@/components/InvoiceModal';
import { QrScannerModal } from '@/components/QrScannerModal';
import { SegmentedBar, formatCurrency, formatDate } from '@/components/SegmentedBar';
import { SerialPicker, type PickableUnit } from '@/components/SerialPicker';
import { StatusPill } from '@/components/StatusPill';
import { useAuth } from '@/context/AuthContext';
import { apiRequest, fetchPublicWarranty } from '@/services/api';
import { ErpColors } from '@/theme/colors';

type WarrantyTab = 'lookup' | 'warranties' | 'claims';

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
    decisionCode: 'PROVIDE_WARRANTY' | 'WARRANTY_EXPIRED' | 'NOT_SOLD';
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
  customer: { fullName: string };
}

export default function WarrantyScreen() {
  const { token, user } = useAuth();
  const isDealer = user?.role === USER_ROLES.DEALER;

  const [tab, setTab] = useState<WarrantyTab>('lookup');
  const [scanCode, setScanCode] = useState('EXD55-2026-006');
  const [scannerTarget, setScannerTarget] = useState<'lookup' | 'claim' | 'replace' | null>(null);
  const [recoveryResult, setRecoveryResult] = useState<WarrantyRecoveryCheck | null>(null);
  const [warranties, setWarranties] = useState<WarrantyRow[]>([]);
  const [claims, setClaims] = useState<ClaimRow[]>([]);
  const [shopUnits, setShopUnits] = useState<PickableUnit[]>([]);
  const [claimSerial, setClaimSerial] = useState('');
  const [claimIssue, setClaimIssue] = useState('');
  const [selectedReplacement, setSelectedReplacement] = useState<string[]>([]);
  const [activeClaimForReplace, setActiveClaimForReplace] = useState<string | null>(null);
  const [claimEligibility, setClaimEligibility] = useState<PublicWarrantyLookup | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeInvoice, setActiveInvoice] = useState<InvoiceDetail | null>(null);
  const [msg, setMsg] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);

  const loadData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [wList, cList, unitsList] = await Promise.all([
        apiRequest<WarrantyRow[]>('/api/warranties', { token }),
        apiRequest<ClaimRow[]>('/api/claims', { token }),
        isDealer
          ? Promise.resolve([] as PickableUnit[])
          : apiRequest<PickableUnit[]>('/api/units?status=IN_SHOP_STOCK', { token }),
      ]);
      setWarranties(wList);
      setClaims(cList);
      setShopUnits(unitsList);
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
    if (!target.trim()) return;
    setMsg(null);
    try {
      const data = await fetchPublicWarranty(target);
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
        text: 'Select a replacement battery from Shop Stock before issuing replacement.',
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

  return (
    <ErpScreen refreshing={loading} onRefresh={() => void loadData()}>
      <SegmentedBar
        value={tab}
        onChange={setTab}
        options={[
          { value: 'lookup', label: 'Barcode Check' },
          { value: 'warranties', label: `Warranties (${warranties.length})` },
          { value: 'claims', label: `Claims (${claims.length})` },
        ]}
      />

      {msg ? (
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
              { color: msg.tone === 'error' ? ErpColors.dangerText : ErpColors.successText },
            ]}
          >
            {msg.text}
          </Text>
        </View>
      ) : null}

      {tab === 'lookup' ? (
        <>
          <ErpCard
            title="Scan Battery Barcode • Customer & Warranty Check"
            subtitle="Scan the battery barcode or enter its Serial Number to see exact battery, warranty & bill record"
            icon="barcode-outline"
          >
            <ErpButton
              title="Scan Battery Barcode (Camera / USB / Image)"
              icon="scan-outline"
              onPress={() => setScannerTarget('lookup')}
            />
            <ErpInput
              label="Battery Barcode or Serial Number"
              value={scanCode}
              onChangeText={setScanCode}
              autoCapitalize="characters"
            />
            <ErpButton
              title="Check Warranty Active / Not Active"
              icon="search-outline"
              variant="secondary"
              onPress={() => void handleLookup()}
            />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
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
                    recoveryResult.decision.canProvideWarranty ? 'ACTIVE' : 'NOT ACTIVE'
                  }
                  tone={recoveryResult.decision.canProvideWarranty ? 'success' : 'danger'}
                />
              }
            >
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
                    {recoveryResult.decision.canProvideWarranty
                      ? 'WARRANTY IS ACTIVE — REPLACEMENT BATTERY ALLOWED'
                      : 'WARRANTY IS NOT ACTIVE — NO REPLACEMENT BATTERY'}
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
                  </View>

                  {recoveryResult.decision.canProvideWarranty ? (
                    <ErpButton
                      title={
                        isDealer
                          ? 'File Warranty Claim'
                          : 'Issue Replacement Battery / File Claim'
                      }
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
              <StatusPill
                label={w.status}
                tone={w.status === 'ACTIVE' ? 'success' : w.status === 'CLAIMED' ? 'info' : 'danger'}
              />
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
            <ErpButton
              title="Scan Defective Battery QR"
              icon="scan-outline"
              variant="secondary"
              onPress={() => setScannerTarget('claim')}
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
                  claimEligibility.warranty?.isCurrentlyValid
                    ? styles.eligibilityValid
                    : styles.eligibilityBlocked,
                ]}
              >
                <Text
                  style={[
                    styles.eligibilityText,
                    {
                      color: claimEligibility.warranty?.isCurrentlyValid
                        ? ErpColors.successText
                        : ErpColors.dangerText,
                    },
                  ]}
                >
                  {!claimEligibility.warranty
                    ? 'NOT ACTIVE: Not sold to a customer yet.'
                    : claimEligibility.warranty.isCurrentlyValid
                      ? `WARRANTY ACTIVE: ${claimEligibility.warranty.warrantyNumber} • ${claimEligibility.warranty.durationMonths} Months plan (${Math.max(0, Number((claimEligibility.warranty.daysRemaining / 30.4375).toFixed(1)))} Months left until ${formatDate(claimEligibility.warranty.endDate)}). Replacement battery allowed.`
                      : `WARRANTY NOT ACTIVE (${claimEligibility.warranty.status}): ${claimEligibility.warranty.durationMonths} Months limit ended ${formatDate(claimEligibility.warranty.endDate)}. Replacement battery CANNOT be given.`}
                </Text>
              </View>
            ) : null}
            <ErpInput
              label="Issue / Complaint Description"
              value={claimIssue}
              onChangeText={setClaimIssue}
              placeholder="Battery not holding charge / dead cell"
            />

            {!isDealer && claimEligibility?.warranty?.isCurrentlyValid ? (
              <View style={styles.replaceBox}>
                <Text style={styles.replaceTitle}>
                  Optional: Select Replacement Battery from Shop Stock
                </Text>
                <SerialPicker
                  units={shopUnits}
                  selectedSerials={selectedReplacement}
                  onToggleSerial={(sn) =>
                    setSelectedReplacement((prev) => (prev.includes(sn) ? [] : [sn]))
                  }
                  onScanPress={() => setScannerTarget('replace')}
                  priceMode="retail"
                  emptyMessage="No shop batteries available for replacement."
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
                    (!claimEligibility.warranty || !claimEligibility.warranty.isCurrentlyValid),
                )}
                onPress={() => void handleFileClaim(false)}
              />
              {!isDealer ? (
                <ErpButton
                  title="Issue Replacement Battery"
                  icon="swap-horizontal-outline"
                  style={{ flex: 1 }}
                  disabled={Boolean(
                    (claimEligibility &&
                      (!claimEligibility.warranty || !claimEligibility.warranty.isCurrentlyValid)) ||
                      selectedReplacement.length === 0,
                  )}
                  onPress={() => void handleFileClaim(true)}
                />
              ) : null}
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
                {!isDealer && (c.status === 'PENDING' || c.status === 'APPROVED') ? (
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
                          emptyMessage="No shop batteries available for replacement."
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

      <QrScannerModal
        visible={scannerTarget !== null}
        title={
          scannerTarget === 'replace'
            ? 'Scan Replacement Battery QR'
            : scannerTarget === 'claim'
              ? 'Scan Defective Battery QR'
              : 'Scan Battery QR for Warranty Check'
        }
        onClose={() => setScannerTarget(null)}
        onScanned={(scannedCode) => {
          if (scannerTarget === 'replace') {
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
                text: `Scanned battery "${scannedCode}" is not in Shop Stock for replacement.`,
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
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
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
