# Building Billing & Collections

Web application replacing the Excel workflow for electricity readings, maintenance bills, collections, and management reports across multiple buildings (**54 A Kailasha**, **Ryhan Square C Block**, **Square A**, **London 3**) in **INR** with **Asia/Kolkata** dates.

## Stack
- **Next.js (App Router)** + **TypeScript** + **Tailwind CSS**
- **Supabase Auth & PostgreSQL** (with RLS, transactional RPCs, and fixed-precision integer paise calculations)
- **ExcelJS** (parsing both single-row and multi-row Excel invoice layouts + exporting `.xlsx` reports with numeric INR & date cells)
- **pdf-lib** (server-side private A4 PDF invoices and receipts)

## Setup Instructions

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment variables**:
   Copy `.env.example` to `.env.local` and set your Supabase project credentials:
   ```bash
   cp .env.example .env.local
   ```
   Required variables:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`

3. **Apply PostgreSQL migrations** (via Supabase SQL Editor or Supabase CLI):
   Run in order:
   - `supabase/migrations/0001_initial_schema.sql`
   - `supabase/migrations/0002_rpc_and_rls.sql`
   - `supabase/migrations/0003_seed_buildings.sql`

4. **Create initial Admin account**:
   - Create a user in **Supabase Auth → Users**.
   - Promote their profile role in SQL:
     ```sql
     UPDATE public.profiles SET role = 'admin', full_name = 'Manager' WHERE email = 'your-admin@example.com';
     ```
   - Sign in at `/login` and manage additional `billing_staff` or `collector` users at `/admin/users`.

5. **Run locally or build for production**:
   ```bash
   npm run dev
   npm run build
   ```

## Verification & Automated Tests
Run the full Vitest suite (verifies all 116 November 2026 Excel entries, PostgreSQL migrations & RPC transactions via PGlite, partial payment allocation ₹1,500 maintenance / ₹1,160 electricity, PDF generation, WhatsApp deep-links, and `.xlsx` export):
```bash
npx vitest run
```
