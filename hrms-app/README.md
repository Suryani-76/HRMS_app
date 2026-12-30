# Oklut HRMS — Frontend Application (`hrms-app`)

React + TypeScript + Vite frontend and Supabase integration for **Oklut HRMS**.

See the [root README](../README.md) for the complete system architecture, feature list, and repository overview.

## Quick Start

```bash
npm install
cp .env.example .env
# Fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env
npm run dev
```

## Environment Variables (`.env`)

```env
VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR-ANON-PUBLIC-KEY
VITE_APP_URL=http://localhost:5174

# Optional: Resend API for transactional emails (falls back to SMTP if unset)
RESEND_API_KEY=
RESEND_FROM_EMAIL=hr@oklut.com
```

## Database Setup

Run `sync_all_features.sql` in your Supabase SQL Editor to provision/sync all 39 tables, RLS policies, storage bucket (`documents`), triggers, and realtime publications (or run `supabase/full_setup.sql` + `supabase/migrations/`).

## Scripts

- `npm run dev` — Start Vite dev server
- `npm run typecheck` — Run `tsc -b --noEmit`
- `npm run build` — Run `tsc -b && vite build` into `dist/`
- `npm run preview` — Preview production build
- `npm test` — Run Vitest test suite (`src/test/`)
- `npm run test:coverage` — Run Vitest with coverage
- `npm run smtp:audit` — Run SMTP audit test script
- `npm run smtp:daemon` — Run standalone SMTP queue worker

## Source Layout

```text
src/
├── components/       # UI primitives (Radix + Tailwind), layout, attendance, assets, performance
├── config/           # Role-based sidebar navigation (nav.ts)
├── features/auth/    # AuthProvider, useAuth, login & password reset pages
├── hooks/            # TanStack Query hooks (use-queries.ts)
├── lib/
│   ├── api/          # Supabase domain APIs (core, attendance, employees, projects, etc.)
│   ├── geo-tracking.ts
│   ├── barcode.ts
│   ├── qr-decoder.ts
│   ├── supabase.ts
│   └── database.types.ts
├── pages/            # Route pages
├── test/             # Unit, whitebox, blackbox, edge, and e2e tests
├── App.tsx           # Providers, ErrorBoundary, EmailDrainMonitor, LaptopAutoCheckoutMonitor
└── router.tsx        # React Router v7 routes
```
