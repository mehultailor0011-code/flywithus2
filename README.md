# Flywithus Restaurant P&L

A React + Vite + TypeScript and Supabase MVP for outlet sales, platform settlement, food cost, expenses, and cash tally.

## Setup

1. Install Node.js 20+.
2. Install packages:
   ```bash
   npm install
   ```
3. Create a project at https://supabase.com.
4. In the Supabase SQL editor or CLI, apply all migrations:
   ```bash
   supabase db push
   ```
   The migrations are in `supabase/migrations/`; apply them in timestamp order.
5. Copy `.env.example` to `.env` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from Supabase Project Settings > API.
6. Create a Supabase auth user and set a matching profile role with SQL:
   ```sql
   insert into profiles (id, full_name, role)
   values ('USER_UUID', 'Demo Admin', 'owner_admin');
   ```
   Use the Auth user's UUID. `owner_admin` can access all active outlets; other roles need rows in `user_outlets` for their assigned outlets.
7. Run:
   ```bash
   npm run dev
   ```
8. Open the Vite URL printed in the terminal.

The app requires Supabase configuration and a valid Supabase Auth user. Without `.env`, sign-in and data changes are disabled; the app never falls back to browser-only persistence.

Uploaded parsed reports, cash inward totals/denominations, manually entered food costs, and Matching Review decisions are stored in Supabase. Matching Review reads saved Zomato/Swiggy settlement orders and Orderloop bill-register rows, scoped by outlet, channel, and date; it compares net order value with Orderloop taxable value and prevents an Orderloop bill from being auto-assigned more than once. Manual matches and explicit unmatched decisions persist in `match_review_decisions`.

Apply every migration in timestamp order, including `202612130004_match_review_decisions.sql`, before using Matching Review. Existing browser-only reports and cash/food-cost entries are copied to Supabase after sign-in when they validate and the user's role/outlet permissions allow it; the legacy browser entries are removed only after successful migration.

Migration `202612130005_seed_restaurant_id_mappings.sql` adds the supplied outlet names and Orderloop, Zomato, and Swiggy IDs. Matching platform IDs in uploaded reports automatically assigns the corresponding configured outlet before saving.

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
