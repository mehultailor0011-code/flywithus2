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
   Ensure `202612140006_grant_expense_data_access.sql` is applied before using the Expenses screen.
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

Uploaded parsed reports, cash inward totals/denominations, manually entered food costs, daily/monthly expenses, and Matching Review decisions are stored in Supabase. The Dashboard filters by the selected outlet and searched date range. It shows channel payout/subtotal/net-order values, food cost, expenses, cash inward, Tally variance, and date-wise status; missing inputs remain Pending. Matching Review reads saved Zomato/Swiggy settlement orders and Orderloop bill-register rows, scoped by outlet, channel, and date; it compares net order value with Orderloop taxable value and prevents an Orderloop bill from being auto-assigned more than once. Manual matches and explicit unmatched decisions persist in `match_review_decisions`.

Apply every migration in timestamp order, including `202612130004_match_review_decisions.sql`, before using Matching Review. Existing browser-only reports and cash/food-cost entries are copied to Supabase after sign-in when they validate and the user's role/outlet permissions allow it; the legacy browser entries are removed only after successful migration.

Migration `202612130005_seed_restaurant_id_mappings.sql` adds the supplied outlet names and Orderloop, Zomato, and Swiggy IDs. Matching platform IDs in uploaded reports automatically assigns the corresponding configured outlet before saving.

## Commands

- `npm run dev` - start development server
- `npm run build` - type-check and production build
- `npm run test` - run Vitest unit tests
- `npm run lint` - run lint checks

## Data limitations

- The source workbook binaries were supplied in the conversation but are not checked into this repository; detected sample columns and workbook limitations are documented in `docs/SAMPLE_COLUMNS.md`. Unit tests use constructed labeled report rows, not the original workbook files.
- The supplied Orderloop register has no bill-wise item quantities. Day-wise food cost requires a daily item/channel quantity report. The by-channel item matrix can support selected-range food cost and Top 10 only when its report period exactly matches the selected dates.
- Zomato and Swiggy settlement reports have no item quantities; item food cost is never inferred from settlement totals. Top 10 is withheld until item quantities cover the entire selected range.
- Zomato and Swiggy weekly adjustments are allocated by daily net order value because source data does not identify their true transaction days. Swiggy payout stays provisional when Ads are absent.
- Toing appears in Swiggy reports but is excluded from Swiggy totals until its P&L treatment is confirmed.
- Create the Supabase project, run all migrations, configure `.env`, and provision an Auth user/profile with outlet access as described above; this repository cannot validate against your live Supabase project without its credentials.
