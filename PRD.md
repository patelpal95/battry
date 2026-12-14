# Product Requirements Document (PRD) — BatteryPro ERP

**Document Version:** 1.0  
**Product Name:** BatteryPro ERP  
**Architecture:** TypeScript Monorepo (`apps/mobile`, `apps/backend`, `packages/shared`)  
**Tech Stack:** React Native + Expo Router (Mobile & Web) · Node.js + Express.js · PostgreSQL + Prisma ORM · JWT + bcrypt

---

## 1. Executive Summary & Problem Statement

Wholesale and retail battery businesses manage high-value physical units across a main shop, multiple authorized dealers, and end customers. Without unit-level serial and QR tracking, businesses face:
- Stock discrepancies and accidental negative inventory across shop vs. dealer locations.
- Warranty fraud (warranty starting too early on dealer dispatch, restarting fresh after replacement, or expired claims being accepted).
- Manual, disconnected billing, payment ledgers, and customer record lookup.

**BatteryPro ERP** solves this with a single unified platform tracking every physical battery from supplier purchase through dealer distribution, retail billing, payment settlement, QR-based warranty verification, and carry-forward warranty replacement.

---

## 2. User Roles & Access Control

| Role | Authentication Method | Permissions & Scope |
| :--- | :--- | :--- |
| **ADMIN (Owner)** | Dedicated Admin Portal (`POST /api/auth/admin/login`): Email + Password + Secret 4–8 digit Admin PIN; 12h JWT; no quick-fill shortcut in UI | Full ERP access: manage companies, products, purchases, suppliers, dealers, staff/admin credentials, stock transfers, retail sales, warranty claims/replacements, payments, and analytics reports. |
| **STAFF** | Standard Portal (`POST /api/auth/login`): Email + Password; 7d JWT; 5-attempt lockout | Shop retail billing, inline customer registration, QR/serial verification, dealer stock transfers, customer/dealer/supplier payments, warranty recovery checks, and claim handling. Cannot create products/companies/suppliers/users. |
| **DEALER** | Standard Portal (`POST /api/auth/login`): Email + Password; scoped strictly to `dealerId` | View own allocated dealer stock, record dealer retail sales to end customers, register customers, collect payments on own dealer bills, view own outstanding balance, and verify warranties. |
| **CUSTOMER** | **No login required** | Scan battery QR sticker or enter serial number on `/warranty` (app or standalone web page) to view battery specs, warranty active/expired status, remaining months, and claim history. |

### Security Architecture
- Admin credentials are **never** hardcoded or pre-filled in frontend source code, and the Login screen provides no 1-click Admin shortcut.
- `POST /api/auth/login` explicitly blocks `ADMIN` accounts (`403 Forbidden`), forcing Admin login exclusively through `POST /api/auth/admin/login` with **Email + Password + Secret Admin PIN** (`bcryptjs` hashed in PostgreSQL).
- Admin can rotate their private password and Security PIN anytime via `PATCH /api/auth/admin-security` inside **Reports & Admin → Admin Security Settings**.

---

## 3. Core Business Rules (Non-Negotiable Invariants)

1. **Unique Physical Serial & Permanent QR ID**: Every physical battery (`BatteryUnit`) has a unique `serialNumber` and a permanent `qrCodeId` (`BPRO-QR-...`) generated upon supplier purchase.
2. **Stock Isolation (Shop vs. Dealers)**: Shop inventory (`BatteryProduct.shopStockQty`) and each dealer's inventory (`DealerStock.quantity`) are tracked separately.
3. **Zero Negative Stock**: Atomic PostgreSQL transactions (`prisma.$transaction`) validate unit status (`IN_SHOP_STOCK` or `WITH_DEALER`) and available quantities before any transfer, sale, or replacement.
4. **Dealer Transfers Do NOT Start Warranty**: Moving units from Shop → Dealer updates `locationType = DEALER`, `DealerStock`, and `Dealer.outstandingBalance` without creating a `Warranty`.
5. **Warranty Starts Only on Final Customer Sale**: Retail sale (`SHOP_RETAIL` or `DEALER_RETAIL`) activates `Warranty` starting on the entered **Bill Date (`soldAt`)**.
6. **Configurable & Owner-Defined Warranty Time Limit (in Months)**:
   - Default `warrantyMonths` is configured per product model (`BatteryProduct`).
   - Owner can set `warrantyMonths` at **Purchase time** (`PurchaseItem` & `BatteryUnit`) and override it in numeric **Months** on the **Retail Bill**.
7. **Strict Expiration Check**: Expired warranties (`endDate < now` or `status === 'EXPIRED'`) automatically sync to `EXPIRED` and are blocked from filing, approving, or issuing replacement batteries.
8. **Carry-Forward Replacement Warranty (No Reset)**: Issuing a replacement battery from shop stock transfers the **original `startDate`, `endDate`, and `durationMonths`** onto the replacement unit (`isReplacementWarranty = true`, `replacedFromSerial`). The warranty never restarts fresh, and the old defective unit is closed (`CLAIMED`) so it cannot be claimed twice.

---

## 4. Functional Modules (18 ERP Modules)

1. **Authentication & Security** (`/api/auth/*`): Role-based JWT auth, Admin 2FA PIN portal, lockout protection, Admin user creation & activation.
2. **Executive Dashboard** (`/api/dashboard`): Role-aware KPIs (shop stock, dealer stock, active warranties, open claims, revenue, receivables/payables), stock split bar, low-stock alerts, quick actions.
3. **Battery Company Management** (`/api/companies`): Manufacturer registry (e.g., Exide, Amaron, Luminous).
4. **Battery Product Management** (`/api/products`): Models, SKU, Ah capacity, voltage, purchase/wholesale/retail pricing, low-stock threshold, default warranty months.
5. **Battery Serial Number Management** (`/api/units`): Unit-level lifecycle tracking (`IN_SHOP_STOCK`, `WITH_DEALER`, `SOLD_TO_CUSTOMER`, `WARRANTY_CLAIMED`, `REPLACED`, `SCRAPPED`).
6. **QR Code Management** (`/api/units/:code/qr`): Generates downloadable QR PNG stickers linking directly to `/warranty/:qrCodeId`.
7. **Inventory Management** (`/api/inventory`): Unified view of shop stock and per-dealer stock.
8. **Supplier Management** (`/api/suppliers`): Supplier directory, GST number, and `outstandingPayable`.
9. **Purchase Management** (`/api/purchases`): Records supplier stock intake, auto-generates permanent QR IDs, assigns owner warranty months, records payment method & date, and increments shop stock & supplier payable.
10. **Dealer Management** (`/api/dealers`): Dealer accounts, credit limits, and `outstandingBalance`.
11. **Dealer Stock Management** (`/api/dealers/:id/transfers`): Dispatches serial units from Shop to Dealer without activating warranty.
12. **Customer Management** (`/api/customers`): Searchable customer directory with vehicle numbers, addresses, bill counts, and inline single-entry upsert during billing.
13. **Sales & Billing Management** (`/api/sales`): 3-step guided retail billing with existing/inline customer entry, tap-to-select/QR battery picker, editable Bill Date, Owner Discount (`₹`), Tax/GST (`%`), automatic Final Pay & Paid Amount calculation, Payment Method (`CASH`, `UPI`, `CARD`, `BANK_TRANSFER`), and warranty activation.
14. **Invoice Management** (`/api/invoices`, `/invoice/:invoiceNumber`): In-app itemized bill modal + printable Blue & White HTML Tax/Retail Receipt (`window.print()`).
15. **Warranty Management & Recovery Check** (`/api/warranties`, `/api/warranties/recovery/:query`): Lookup by QR, Serial, Warranty No., or Customer Phone; displays customer, bill date, payment method/amount, owner warranty months, remaining months, and clear `ACTIVE` vs `NOT ACTIVE` replacement decision.
16. **Warranty Claims & Replacement** (`/api/claims`): File claims (blocked if expired), approve/reject, or issue replacement battery from shop stock with carry-forward original warranty.
17. **Payment Management** (`/api/payments`): Full ledger for `CUSTOMER_PAYMENT` (unpaid/partial bills), `DEALER_PAYMENT`, and `SUPPLIER_PAYMENT` with method, reference, date, and automatic balance reconciliation.
18. **Reports & Analytics** (`/api/reports`): Sales by channel, shop stock valuation (cost vs. retail), dealer receivables summary, warranty & claim stats, and payment totals.

---

## 5. System Architecture & Data Model

### Monorepo Structure
```text
BatteryPro-ERP/
├── apps/
│   ├── backend/          # Express + TypeScript + Prisma REST API & HTML Public Pages (Port 4000)
│   └── mobile/           # React Native + Expo Router + Expo Camera + jsQR (Port 8081 / Expo Go)
└── packages/
    └── shared/           # Shared roles, enums, API response & PublicWarrantyLookup contracts
```

### Key PostgreSQL Tables (Prisma)
`User` · `BatteryCompany` · `BatteryProduct` · `Dealer` · `DealerStock` · `Supplier` · `Customer` · `BatteryUnit` · `Purchase` · `PurchaseItem` · `DealerTransfer` · `DealerTransferItem` · `Sale` · `SaleItem` · `Invoice` · `Warranty` · `WarrantyClaim` · `Payment`

---

## 6. Design & UX Standards
- **Blue & White Enterprise Theme**: Deep Navy (`#0B1F4B`), Royal Blue (`#1D4ED8`), Ice Blue (`#EFF6FF`), Slate Neutrals (`#F1F5F9` / `#FFFFFF`), and clear semantic pills (Emerald / Amber / Rose).
- **Camera & Image QR Scanning**: Integrated `expo-camera` (`CameraView`) for live mobile/webcam scanning plus `jsqr` PNG/JPG image decoding on web for hardware-independent verification.
- **Beginner-Friendly Workflows**: 3-step guided billing, tap-to-select battery cards, auto-generated purchase serials, 1-click due collection, and formatted Indian dates (`DD MMM YYYY`) & currency (`₹`).
