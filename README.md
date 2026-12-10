# BatteryPro ERP

Complete Wholesale & Retail Battery Shop ERP Platform built with **React Native (Expo + Expo Router + TypeScript)**, **Node.js + Express.js + TypeScript**, **PostgreSQL**, and **Prisma ORM**.

---

## Monorepo Architecture

```text
BatteryPro-ERP/
├── apps/
│   ├── backend/          # Node.js + Express + TypeScript + Prisma REST API
│   └── mobile/           # React Native + Expo Router + TypeScript (Mobile & Web)
└── packages/
    └── shared/           # Shared TypeScript types, roles, enums, and API contracts
```

---

## Demo Login Credentials (Seeded)

| Role | Email | Password |
| :--- | :--- | :--- |
| **ADMIN** | `admin@batterypro.com` | `Admin@123` |
| **STAFF** | `staff@batterypro.com` | `Staff@123` |
| **DEALER** | `dealer@batterypro.com` | `Dealer@123` |
| **CUSTOMER** | *No login required* | Public QR / Serial lookup at `/warranty` |

Sample Serial Numbers in seeded database:
- Sold with Active Warranty: `EXD55-2026-006`, `AMR05-2026-005`
- In Dealer Stock (warranty not started): `EXD55-2026-005`, `AMR05-2026-004`, `LUM150-2026-003`
- Available in Shop Stock: `EXD55-2026-001` .. `EXD55-2026-004`

---

## Implemented Modules & Business Rules

- **Authentication & RBAC**: JWT login, `bcryptjs` password hashing, `ADMIN` / `STAFF` / `DEALER` role guards.
- **Dashboard & Reports**: Role-aware KPIs, shop vs dealer stock totals, low-stock alerts, revenue & valuation analytics.
- **Catalog & Inventory**: Battery Companies, Products (configurable `warrantyMonths`), Serial Numbers, Permanent QR Identifiers + QR image generator (`/api/units/:code/qr`), Shop & per-Dealer stock isolation with zero negative stock.
- **Suppliers & Purchases**: Atomic stock purchases generating unique serial units & permanent QR IDs.
- **Dealers & Transfers**: Transfer serials from shop to dealer **without starting warranty**.
- **Customers, Sales & Invoices**: Shop & Dealer retail sales deducting stock atomically, creating Invoices, and **activating Warranty** upon final customer sale.
- **Warranty, Claims & Public QR Webpage**: Warranty tracking, claim submission & approval/rejection/replacement, and public webpage at `/warranty/:code`.
- **Payments**: Customer, Dealer, and Supplier payment ledger updating balances atomically.

---

## Running Locally

### 1. Start PostgreSQL (user-space installation)

```powershell
pg_ctl -D "$env:LOCALAPPDATA\Programs\pgsql-data" -l "$env:LOCALAPPDATA\Programs\pgsql-data\logfile" start
```

### 2. Sync & Seed Database (first time only)

```powershell
npm.cmd run build:shared
npm.cmd --workspace=@batterypro/backend run prisma:push
npm.cmd --workspace=@batterypro/backend run prisma:seed
```

### 3. Start Backend API & Expo Web/Mobile

```powershell
npm.cmd run dev:backend
npm.cmd --workspace=@batterypro/mobile run web
```

- **Mobile / Web App URL**: `http://localhost:8081`
- **Backend API URL**: `http://localhost:4000`
- **Health Check URL**: `http://localhost:4000/api/health`
- **Public Customer Warranty Page**: `http://localhost:4000/warranty`
