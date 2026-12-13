# Flywithus Restaurant P&L

A React + Vite + TypeScript and Supabase MVP for outlet sales, platform settlement, food cost, expenses, and cash tally.

## Setup

1. Install Node.js 20+.
2. Install packages:
   ```bash
   npm install
   ```
3. Create a project at https://supabase.com.
4. In the Supabase SQL editor or CLI, apply:
   ```bash
   supabase db push
   ```
   The migration is [supabase/migrations/202612130001_initial_schema.sql](supabase/migrations/202612130001_initial_schema.sql).
5. Copy `.env.example` to `.env` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from Supabase Project Settings > API.
6. Create a Supabase auth user and set a matching profile role with SQL:
   ```sql
   insert into profiles (id, full_name, role)
   values ('USER_UUID', 'Demo Admin', 'owner_admin');
   ```
7. Run:
   ```bash
   npm run dev
   ```
8. Open the Vite URL printed in the terminal.

Without `.env`, the app starts in demo mode and login accepts any email/password.

## Commands

- `npm run dev` - start development server
- `npm run build` - type-check and production build
- `npm run test` - run Vitest unit tests
- `npm run lint` - run lint checks

## Data limitations

- `/samples` was not included, so real Excel column layouts could not be detected. `docs/SAMPLE_COLUMNS.md` and `docs/ASSUMPTIONS.md` explain this.
- Real parsers need a bill-wise Orderloop item report containing bill number, datetime, channel, item, variant, quantity, and bill amount.
- Weekly Zomato/Swiggy label locations and order-level columns remain data-driven inputs until samples are supplied.
- Supabase schema and RLS are included; auth profile provisioning and external report imports need live project credentials.
