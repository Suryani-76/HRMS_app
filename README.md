# Oklut HRMS — Human Resource Management System

A full-featured, role-based Human Resource Management System for **Oklut Technologies**, built with **React 18**, **TypeScript**, **Vite**, **Tailwind CSS**, **TanStack Query**, and **Supabase** (PostgreSQL, Auth, Storage, Realtime, and Edge Functions).

- **Live Production URL:** [https://hrm.oklut.com](https://hrm.oklut.com)
- **Main Application Directory:** [`hrms-app/`](hrms-app)

---

## Key Features & Modules

### 1. Role-Based Portals & Authentication
- **Roles:** `Admin` (CEO / System Admin), `HR`, `Manager`, and `Employee`, enforced in both UI routing (`ProtectedRoute` in [`hrms-app/src/router.tsx`](hrms-app/src/router.tsx)) and Supabase Row-Level Security (RLS).
- **Auth Flows:** Email/password login, forgot password, and password reset via Supabase Auth ([`hrms-app/src/features/auth/`](hrms-app/src/features/auth)).
- **Role-Specific Navigation:** Separate navigation trees for Admin/HR (`adminNav`) and Employees (`employeeNav`) in [`hrms-app/src/config/nav.ts`](hrms-app/src/config/nav.ts).

### 2. Core Workforce Management
- **Dashboard:** Role-aware analytics, charts (Recharts), attendance status, pending leave requests, birthdays, and work anniversaries.
- **Employees & Organization:** Full employee CRUD, detailed employee profiles (attendance, payroll, documents), employee code generation, departments, and designations.
- **Attendance, Biometrics & Live GPS Tracking:**
  - Face ID enrollment and verification modal ([`face-id-verification-modal.tsx`](hrms-app/src/components/attendance/face-id-verification-modal.tsx)) with fallback PIN support and multi-session check-in/check-out tracking.
  - Live HTML5 high-accuracy GPS & Wi-Fi geolocation (`navigator.geolocation` + `watchPosition`) with reverse geocoding (OpenStreetMap Nominatim + BigDataCloud) and configurable office geofence (`17.450167, 78.387000`, 500m radius) in [`geo-tracking.ts`](hrms-app/src/lib/geo-tracking.ts).
  - Automatic laptop-close / idle auto-checkout monitor ([`laptop-auto-checkout-monitor.tsx`](hrms-app/src/components/shared/laptop-auto-checkout-monitor.tsx)).
- **Leave Management:** Leave types, annual leave balances, full-day and half-day leave requests (First Half / Second Half), HR/Admin approval/rejection workflow, and leave request deletion with automatic balance recalculation.
- **Payroll & Payslips:** Salary profile configuration, per-employee or bulk monthly payroll generation/recalculation, Excel export (`write-excel-file`), status updates (`draft` / `generated` / `paid`), and PDF payslip generation (`jspdf` + `jspdf-autotable`).
- **Performance Management:** IT & Non-IT goal assessment sheets, custom milestone goals, self-assessments, grading, and HR/Manager reviews.

### 3. Projects, Tasks & Collaboration
- **Projects:** Project creation (`ok-ind-NNN` codes), Project Head & Team Lead assignment, project members, and progress/status update logs.
- **Tasks:** Table and 3-column Kanban Board (`To Do`, `In Progress`, `Completed`), department/sector filtering (including `General`), project linking, Team Lead & multi-member assignment.
- **Meeting Hall:** Room booking calendar/slots with conflict checks, future-time enforcement, and Admin/CEO approval workflow.
- **Announcements & Holidays:** Company/department announcements and annual holiday calendar.

### 4. Recruitment & Candidate Portal
- **Careers (Public):** Public job board (`/careers`) for browsing open positions and submitting applications.
- **Recruitment Pipeline:** Job openings, candidate tracking, interview scheduling & slots, screening exams, recruiter incentives (`/incentives`), and offer letter generation.
- **Candidate Portal (`/candidate-portal`, `/portal`):** Candidate self-service portal using `temp_id` + email login (`candidate_login_simple` RPC) for screening status, document verification uploads, and offer responses.

### 5. Employee Resources, Operations & Compliance
- **Documents Vault:** Project-grouped and general document uploads to Supabase Storage (`documents` bucket) with strict file-type validation.
- **Assets & QR Codes:** Hardware inventory, incident reporting, and scannable employee laptop QR codes with seating allocation and public/protected verification (`/verify-asset/:code`).
- **Parking Pass & QR:** Multi-vehicle registration (2-Wheeler & 4-Wheeler), HR approval/rejection workflow, slot allocation, and QR parking passes (`/parking`).
- **Bank Details Sector:** Employee bank/PAN/IFSC submission, HR verification, and duplicate-submission protection (`/bank-details`).
- **Insurance Enrollment:** Employee & dependent insurance enrollment with change detection and HR approval lock (`/insurance-enrollment`).
- **Complaint Box & Service Requests:** Anonymous or named workplace complaints (`/complaints`) and categorized IT/HR/Payroll service request tickets (`/service-requests`, `/tickets`).
- **Reports, Audit Logs & Notifications:** Multi-format reports (Excel, PDF, CSV), Admin-only audit logs (`/audit-logs`), global search (`Ctrl+K`), light/dark theme toggle, and in-app + email notifications.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 18, TypeScript 5.6, Vite 8 |
| Routing & State | React Router v7, TanStack Query v5, React Hook Form + Zod |
| UI & Styling | Tailwind CSS 3, Radix UI primitives, Lucide React, Sonner |
| Charts & Exports | Recharts, jsPDF + jspdf-autotable, write-excel-file, read-excel-file |
| QR & Barcodes | `qrcode`, `jsqr`, `jsbarcode` |
| Backend & DB | Supabase (PostgreSQL, Auth, Storage, Realtime, Edge Functions) |
| Email Delivery | Supabase Edge Function (`send-email`) via Resend API / SMTP fallback + Vite dev SMTP plugin |
| Testing | Vitest, Testing Library (`@testing-library/react`), jsdom |
| CI/CD | GitHub Actions → GitHub Pages (`hrm.oklut.com`) & scheduled email queue drain |

---

## Repository Structure

```text
HRMS_app/
├── .github/workflows/
│   ├── deploy.yml              # Builds hrms-app and deploys to GitHub Pages on push to main
│   └── drain-emails.yml        # Cron (every 10 min) calling Supabase send-email drain endpoint
├── hrms-app/                   # Main React + TypeScript + Vite application
│   ├── public/                 # Static assets, CNAME (hrm.oklut.com), 404.html SPA fallback
│   ├── scripts/                # DB sync, seed, SMTP daemon/audit, and deployment scripts
│   ├── src/
│   │   ├── components/         # UI primitives, layout, attendance, assets, performance, shared
│   │   ├── config/             # Role-based navigation config (nav.ts)
│   │   ├── features/auth/      # AuthContext, Login, Forgot/Reset Password
│   │   ├── hooks/              # TanStack Query hooks (use-queries.ts)
│   │   ├── lib/
│   │   │   ├── api/            # Domain Supabase API modules (employees, attendance, core, etc.)
│   │   │   ├── geo-tracking.ts # Live GPS & office geofence engine
│   │   │   ├── barcode.ts      # Asset QR/code generation & parsing
│   │   │   ├── qr-decoder.ts   # Client-side QR/barcode image decoder
│   │   │   ├── supabase.ts     # Supabase client initialization
│   │   │   └── database.types.ts
│   │   ├── pages/              # Route page components
│   │   ├── test/               # Unit, blackbox, whitebox, edge, and e2e tests
│   │   ├── App.tsx             # Root providers, ErrorBoundary, EmailDrainMonitor
│   │   └── router.tsx          # Public & protected route definitions
│   ├── supabase/
│   │   ├── functions/send-email/ # Deno Edge Function (Resend + SMTP + queue drain)
│   │   ├── migrations/         # Incremental SQL migrations (0001..0016+)
│   │   └── full_setup.sql      # Combined initial schema + seed + storage setup
│   ├── sync_all_features.sql   # Master idempotent SQL script for all 39 tables & policies
│   ├── .env.example            # Environment variable template
│   ├── package.json
│   └── vite.config.ts          # Vite config + local SMTP/broadcast dev middleware
└── README.md
```

---

## Prerequisites

- **Node.js** 18+ (CI uses Node 22)
- **npm**
- A **Supabase** project

---

## Local Setup & Development

### 1. Install Dependencies

```bash
cd hrms-app
npm install
```

### 2. Configure Database (Supabase)

1. Create or open your project in the [Supabase Dashboard](https://supabase.com).
2. Open the **SQL Editor** and run `hrms-app/sync_all_features.sql` (idempotent master script that creates/updates all 39 tables, storage buckets, triggers, RLS policies, and realtime publications) — or run `hrms-app/supabase/full_setup.sql` followed by the incremental migrations in `hrms-app/supabase/migrations/`.

### 3. Configure Environment Variables

Copy `hrms-app/.env.example` to `hrms-app/.env` and fill in your Supabase credentials:

```env
VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR-ANON-PUBLIC-KEY
VITE_APP_URL=http://localhost:5174

# Optional: Resend API for transactional emails (falls back to SMTP if unset)
RESEND_API_KEY=
RESEND_FROM_EMAIL=hr@oklut.com
```

### 4. Start the Dev Server

```bash
npm run dev
```

The app runs at **`http://localhost:5174`** (default Vite dev port in this repo's configuration; fallback is `5173`).

> **Note on Live GPS Testing:** Browser geolocation requires `https://` or `localhost`. Allow **Location** permission in your browser address bar and ensure OS Location Services are enabled.

---

## Available Scripts (`hrms-app/`)

| Command | Description |
| --- | --- |
| `npm run dev` | Start Vite development server with local SMTP & job-broadcast middleware |
| `npm run build` | Run TypeScript project build (`tsc -b`) and Vite production bundle (`dist/`) |
| `npm run typecheck` | Run TypeScript type checking without emitting files (`tsc -b --noEmit`) |
| `npm run preview` | Preview the production build locally |
| `npm test` | Run the Vitest test suite once (`vitest run`) |
| `npm run test:watch` | Run Vitest in watch mode |
| `npm run test:coverage` | Run Vitest with V8 coverage report (`coverage/`) |
| `npm run smtp:audit` | Run SMTP audit script (`scripts/run-smtp-audit-test.mjs`) |
| `npm run smtp:daemon` | Start standalone SMTP email queue daemon (`scripts/smtp-daemon.mjs`) |

---

## Deployment & Automation

- **GitHub Pages (`.github/workflows/deploy.yml`):** Automatically builds `hrms-app/dist` and deploys to GitHub Pages (`hrm.oklut.com`) on every push to `main`. Reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from repository Secrets/Variables.
- **Email Queue Drain (`.github/workflows/drain-emails.yml`):** Runs every 10 minutes via GitHub Actions cron to invoke the Supabase `send-email` Edge Function (`{"drain": true, "limit": 10}`) so queued `EMAIL_PENDING` notifications are delivered even when no Admin/HR user is online.
