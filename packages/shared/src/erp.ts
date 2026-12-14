export const BATTERY_UNIT_STATUSES = {
  IN_SHOP_STOCK: 'IN_SHOP_STOCK',
  WITH_DEALER: 'WITH_DEALER',
  SOLD_TO_CUSTOMER: 'SOLD_TO_CUSTOMER',
  WARRANTY_CLAIMED: 'WARRANTY_CLAIMED',
  REPLACED: 'REPLACED',
  SCRAPPED: 'SCRAPPED',
} as const;

export type BatteryUnitStatus =
  (typeof BATTERY_UNIT_STATUSES)[keyof typeof BATTERY_UNIT_STATUSES];

export const STOCK_LOCATIONS = {
  SHOP: 'SHOP',
  DEALER: 'DEALER',
  CUSTOMER: 'CUSTOMER',
} as const;

export type StockLocationType =
  (typeof STOCK_LOCATIONS)[keyof typeof STOCK_LOCATIONS];

export const SALE_CHANNELS = {
  SHOP_RETAIL: 'SHOP_RETAIL',
  DEALER_RETAIL: 'DEALER_RETAIL',
} as const;

export type SaleChannel = (typeof SALE_CHANNELS)[keyof typeof SALE_CHANNELS];

export const PAYMENT_STATUSES = {
  PAID: 'PAID',
  PARTIAL: 'PARTIAL',
  UNPAID: 'UNPAID',
} as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[keyof typeof PAYMENT_STATUSES];

export const PAYMENT_METHODS = {
  CASH: 'CASH',
  UPI: 'UPI',
  CARD: 'CARD',
  BANK_TRANSFER: 'BANK_TRANSFER',
  CREDIT: 'CREDIT',
} as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[keyof typeof PAYMENT_METHODS];

export const PAYMENT_DIRECTIONS = {
  CUSTOMER_PAYMENT: 'CUSTOMER_PAYMENT',
  DEALER_PAYMENT: 'DEALER_PAYMENT',
  SUPPLIER_PAYMENT: 'SUPPLIER_PAYMENT',
} as const;

export type PaymentDirection =
  (typeof PAYMENT_DIRECTIONS)[keyof typeof PAYMENT_DIRECTIONS];

export const WARRANTY_STATUSES = {
  ACTIVE: 'ACTIVE',
  EXPIRED: 'EXPIRED',
  CLAIMED: 'CLAIMED',
  VOID: 'VOID',
} as const;

export type WarrantyStatus = (typeof WARRANTY_STATUSES)[keyof typeof WARRANTY_STATUSES];

export const CLAIM_STATUSES = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REPLACED: 'REPLACED',
  REJECTED: 'REJECTED',
} as const;

export type ClaimStatus = (typeof CLAIM_STATUSES)[keyof typeof CLAIM_STATUSES];

export interface PublicWarrantyLookup {
  found: boolean;
  serialNumber: string;
  barcode?: string | null;
  barcodePhotoUrl?: string | null;
  qrCodeId: string;
  unitStatus: BatteryUnitStatus;
  locationType: StockLocationType;
  product: {
    name: string;
    sku: string;
    modelCode: string;
    capacityAh: number;
    voltage: number;
    warrantyMonths: number;
    companyName: string;
  };
  warranty: {
    warrantyNumber: string;
    status: WarrantyStatus;
    isCurrentlyValid: boolean;
    startDate: string;
    endDate: string;
    durationMonths: number;
    daysRemaining: number;
    customerNameMasked: string;
    soldAt: string;
    isReplacementWarranty?: boolean;
    replacedFromSerial?: string | null;
  } | null;
  claims: Array<{
    claimNumber: string;
    status: ClaimStatus;
    claimedAt: string;
    issueDescription: string;
  }>;
}
