# Military Asset Management System (MAMS)

A full-stack, multi-base **Military Asset Management System** built for commanders and logistics officers to track **Opening Balances, Closing Balances, Net Movements (`Purchases + Transfer In − Transfer Out`), Assignments, and Expenditures** with strict **Role-Based Access Control (RBAC)**, **two-step transfer approvals**, **immutable ledger accounting**, and **persistent API audit logging**.

---

## Tech Stack & Justification

| Layer | Selection | Why It Was Chosen |
| :--- | :--- | :--- |
| **Frontend** | React 19, Vite, TypeScript, Tailwind CSS, TanStack Query, Recharts, Lucide Icons | Fast SPA responsiveness across desktop and mobile, end-to-end TypeScript safety, class-based dark mode via CSS custom properties, declarative server-state caching, and clean interactive charts/modals. |
| **Backend** | Node.js, Express 4, TypeScript, Zod, Pino, bcryptjs, JWT (`jsonwebtoken`), Helmet, CORS, Rate Limiting | Unified TypeScript codebase across frontend and backend, composable middleware pipeline for authentication, RBAC, base-scope enforcement, and audit logging, plus strict runtime validation via Zod. |
| **Database** | PostgreSQL 16 (via Docker Compose) + Prisma ORM | Relational SQL guarantees ACID transactions, foreign-key referential integrity, row-level locking (`SELECT ... FOR UPDATE`), indexed time-range `SUM` aggregations, and an append-only audit trail. |
| **Testing** | Vitest + Supertest (backend integration), Vitest + jsdom (frontend utilities) | Fast native TypeScript test execution verifying RBAC boundaries, accounting invariants, atomic two-step transfer approvals, separation of duties, and CSV safety. |

### Why Relational SQL (PostgreSQL) Over NoSQL?
1. **Atomic Multi-Base Transfers:** Transfer approval must simultaneously transition status `PENDING → COMPLETED`, debit `from_base`, credit `to_base`, and insert both `TRANSFER_OUT` and `TRANSFER_IN` ledger rows inside one ACID transaction.
2. **Concurrency & Stock Integrity:** `SELECT ... FOR UPDATE` row locks on `base_inventory` (acquired in deterministic sorted `base_id` order to avoid deadlocks) prevent negative stock and double-spend race conditions.
3. **Point-in-Time Historical Accuracy:** `Opening Balance`, `Closing Balance`, and `Net Movement` are computed directly from the indexed append-only `inventory_ledger` table over any custom date range, base, or equipment type.
4. **Referential Integrity & Compliance:** Foreign keys guarantee every movement, assignment, and expenditure links to valid bases, equipment types, personnel, and authenticated users.

---

## Accounting Model & Ledger Design

All stock-changing operations run inside a Prisma `$transaction` that updates:
1. The domain record (`purchases`, `transfers`, `expenditures`)
2. The append-only `inventory_ledger` (`PURCHASE`, `TRANSFER_IN`, `TRANSFER_OUT`, `EXPENDITURE`)
3. The locked `base_inventory` snapshot (`on_hand_qty`, `assigned_qty`)

For any `(baseId, equipmentTypeId, startDate, endDate)` filter:

- **Opening Balance** = `SUM(inventory_ledger.quantity_delta)` strictly before `startDate`
- **Net Movement** = `Purchases + Transfer In − Transfer Out` (within `[startDate, endDate]`)
- **Closing Balance** = `Opening Balance + Net Movement − Expended` (equals cumulative ledger sum through `endDate`)
- **Active Assigned** = `SUM(quantity − returned_qty − expended_qty)` across open assignments (custody tracking; does not reduce owned `on_hand_qty`)
- **Available (Unassigned)** = `Closing Balance − Active Assigned`

> Pending transfers (`PENDING`) do **not** move `inventory_ledger` or `base_inventory` until approved (`COMPLETED`).

---

## Role-Based Access Control (RBAC)

Enforced server-side by `authenticate` → `authorizeRoles(...)` → `resolveScopedBaseId` / `assertBaseWriteAccess` middleware:

| Capability | Admin (`ADMIN`) | Base Commander (`BASE_COMMANDER`) | Logistics Officer (`LOGISTICS_OFFICER`) |
| :--- | :---: | :---: | :---: |
| **Dashboard — Stock & Net Movement** | All bases | Own base only | Cross-base (read-only) |
| **Dashboard — Assigned & Expended KPIs** | Visible | Own base | Redacted (`null` from API) |
| **Purchases — View & Record** | All bases | Own base only | Cross-base |
| **Transfers — View & Request (Step 1)** | All bases | Departing/entering own base | Cross-base |
| **Transfers — Approve / Reject (Step 2)** | Any pending transfer | Departing own base (separation of duties: cannot self-approve) | Denied (`403`) |
| **Assignments & Returns** | All bases | Own base only | Denied (`403`) |
| **Expenditures** | All bases | Own base only | Denied (`403`) |
| **Audit Logs Explorer** | Full read | Denied (`403`) | Denied (`403`) |
| **Profile Settings (Theme & Password)** | Own account | Own account | Own account |

> **Dashboard decision for Logistics Officer:** Logistics Officers can view Opening Balance, Closing Balance, Net Movement, and the Net Movement Breakdown modal across bases so they can plan procurement and transfers effectively. Operational personnel-level metrics (`Assigned` and `Expended`) are returned as `null` and hidden in the UI, while `/assignments`, `/expenditures`, and `/audit-logs` strictly return `403 Forbidden`.

---

## Features Implemented

- **Command Dashboard:** Date range presets (`7D`, `30D`, `90D` + custom), Base filter (locked for Base Commanders), Equipment Type filter, 5 KPI cards, pending transfer queue alert banner, category movement chart (`Recharts`), live stock-by-base progress bars.
- **Interactive Net Movement Modal (Bonus):** Clicking the **Net Movement** card opens a tabbed breakdown showing exact `Purchases`, `Transfer In`, and `Transfer Out` records with formula totals, CSV export, and links to detail pages.
- **Purchases Page:** Record asset purchases with supplier, unit cost, serials/lot numbers, and purchase date; filterable history with search and CSV export.
- **Transfers Page (Two-Step Approval):**
  1. **Step 1 — Request:** Validated against available stock at source base; saved as `PENDING`.
  2. **Step 2 — Approve / Reject / Cancel:** Admin or source Base Commander approves/rejects with decision notes (enforcing non-Admin separation of duties); approval atomically moves inventory and writes dual ledger entries.
  3. **Date, Base, Status, Direction, Equipment & Search filters** with reset action and CSV export.
- **Assignments & Expenditures Page:** Tabbed workspace for assigning equipment to stationed personnel, processing full/partial returns, and recording expended assets (either from unassigned base stock or linked directly to an active assignment), with date, base, equipment, status, and search filters.
- **Administration Page (Admin):** Tabbed screens for viewing and creating **Bases**, **Equipment Types**, **Personnel**, and **Users** (`POST /api/v1/users` provisions accounts with bcrypt hashing and enforces base assignment for Base Commanders), with CSV export per tab.
- **Admin Audit Logs Explorer:** Filterable timeline of all mutating API calls, explicit conflict actions (`TRANSFER_REQUEST_STOCK_CONFLICT`, `TRANSFER_APPROVAL_CONFLICT`, `TRANSFER_APPROVAL_STOCK_CONFLICT`, `TRANSFER_REJECTION_CONFLICT`, `TRANSFER_CANCEL_CONFLICT`), and `401`/`403` security events with expandable redacted JSON request payloads (`password`, tokens, secrets stripped).
- **Dark Mode via Profile Settings:** `Light`, `Dark`, and `System` modes persisted per user in PostgreSQL (`PATCH /api/v1/auth/preferences`) and cached for flicker-free startup.
- **CSV Export:** Available on Purchases, Transfers, Assignments, Expenditures, Audit Logs, and Net Movement modal tabs with formula-injection protection (CWE-1236).

---

## Seeded Demo Accounts

| Role | Email | Password | Scope |
| :--- | :--- | :--- | :--- |
| **Admin (HQ)** | `admin@mams.mil` | `Admin@12345` | All bases, full access |
| **Base Commander** | `cmd.alpha@mams.mil` | `Commander@12345` | Fort Alpha (`BASE-A`) |
| **Base Commander** | `cmd.bravo@mams.mil` | `Commander@12345` | Camp Bravo (`BASE-B`) |
| **Logistics Officer** | `logistics@mams.mil` | `Logistics@12345` | Cross-base (Purchases & Transfers) |

---

## REST API Surface (`/api/v1`)

| Group | Endpoints |
| :--- | :--- |
| **Auth & Profile** | `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`, `PATCH /auth/preferences`, `PATCH /auth/password` |
| **Reference** | `GET /bases`, `POST /bases`, `GET /equipment-types`, `POST /equipment-types`, `GET /personnel`, `POST /personnel`, `GET /inventory`, `GET /users`, `POST /users` |
| **Dashboard** | `GET /dashboard/metrics`, `GET /dashboard/net-movement-details` |
| **Purchases** | `GET /purchases`, `POST /purchases` |
| **Transfers** | `GET /transfers`, `POST /transfers`, `POST /transfers/:id/approve`, `POST /transfers/:id/reject`, `POST /transfers/:id/cancel` |
| **Assignments** | `GET /assignments`, `POST /assignments`, `POST /assignments/:id/return` |
| **Expenditures** | `GET /expenditures`, `POST /expenditures` |
| **Audit Logs** | `GET /audit-logs` |
| **Health** | `GET /api/health` |

---

### One-Command Full-Stack Deployment (Docker Compose)
To build and launch PostgreSQL, the Express API (auto-running Prisma migrations), and the Nginx-served React frontend together:
```bash
docker compose up --build -d
docker compose exec backend npx tsx prisma/seed.ts   # optional demo seed
```
Then open `http://localhost:8080` (Nginx proxies `/api/*` to the backend container so same-origin `HttpOnly` refresh cookies work out of the box). For real HTTPS deployments, set `COOKIE_SECURE=true` and strong `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` values in your environment.

---

### Getting Started (Local Development)

### Prerequisites
- Node.js `>= 20` and `npm`
- Docker Desktop (for PostgreSQL)

### 1. Copy Environment Files (if not already present)
```bash
cp .env.example .env
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

### 2. Start PostgreSQL
```bash
docker compose up -d postgres
```

### 3. Install Dependencies
```bash
npm --prefix backend install
npm --prefix frontend install
```

### 4. Generate Prisma Client, Migrate & Seed
```bash
npm --prefix backend run prisma:generate
npm --prefix backend run prisma:migrate -- --name init
npm --prefix backend run prisma:seed
```
*(To wipe and rebuild the demo seed at any time: `SEED_RESET=true npm --prefix backend run prisma:seed`.)*

### 5. Run Backend & Frontend
In two terminals:
```bash
npm run dev:backend    # API on http://localhost:4000
npm run dev:frontend   # Web UI on http://localhost:5173
```

### 6. Build & Test
```bash
npm run build
npm test
```

---

## Project Structure

```text
├── docker-compose.yml        # PostgreSQL 16 service with healthcheck & named volume
├── backend/
│   ├── prisma/               # schema.prisma & deterministic seed.ts
│   ├── src/
│   │   ├── config/           # env validation (zod), Prisma client, Pino logger
│   │   ├── lib/              # ledger locks, JWT tokens, redaction, references, errors
│   │   ├── middleware/       # authenticate, RBAC/base-scope, auditLogger, errorHandler
│   │   └── modules/          # auth, reference, dashboard, purchases, transfers, assignments, expenditures, audit
│   └── tests/                # Vitest + Supertest integration tests
└── frontend/
    └── src/
        ├── api/              # typed fetch client with silent refresh retry
        ├── components/       # UI primitives, AppShell, NetMovementModal, ProfileSettingsModal
        ├── context/          # ThemeContext (Light/Dark/System) & AuthContext
        └── pages/            # Login, Dashboard, Purchases, Transfers, Assignments & Expenditures, Audit Logs
```
