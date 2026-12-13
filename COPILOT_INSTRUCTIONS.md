You are helping me build a restaurant sales + profit/loss web app from scratch.
Stack: React + Vite + TypeScript, Supabase (Postgres + Auth + RLS). No legacy code.
Keep the code simple and readable. Do NOT build features I haven't listed.

IMPORTANT WORKING RULES
- Build in the phases listed at the bottom. Finish one phase, stop, and wait for me.
- Never guess column names of my Excel files. Sample files are in /samples. Read them first and show me the columns you detected before writing a parser.
- All money math must be done in integer paise or with a decimal library, never raw floats.
- Do not use xlsx@0.18.5 from npm (known vulnerabilities). Use exceljs, or SheetJS from its official CDN tarball.
- Every import must be idempotent: uploading the same file twice must not double count.

====================================================
1. BUSINESS CONTEXT
====================================================
A restaurant chain with multiple outlets (e.g. Prahladnagar, Bodakdev...). Each outlet sells through 3 channels:
  A) DIRECT sales (own app + offline): dine-in, takeaway/pickup, delivery
  B) ZOMATO (delivery/pickup)
  C) SWIGGY (delivery/pickup)

Each outlet has THREE different restaurant IDs: one in Orderloop (my POS/order software), one in Zomato, one in Swiggy.
I need an outlet mapping table: outlet -> orderloop_id, zomato_res_id, swiggy_rid.

Data sources:
- Orderloop reports: I download them DAILY per outlet (sales-summary, item-sales, mode-summary, daily-summary, gst-slab, by-staff). They contain Direct sales AND the Zomato/Swiggy orders (with item names).
- Zomato settlement report: WEEKLY, Excel, multiple sheets (summary sheet + 'Order Level' sheet).
- Swiggy: WEEKLY, 2 files (sales/payout file + separate ads file).
- Paytm report: only used for reconciliation/matching, low priority (last phase).

Data arrives at different times, so each day's P&L can be incomplete. Show a day's status as "Pending platform data" until Zomato/Swiggy data for that date exists, and never present a pending day as final.

====================================================
2. MONEY RULES (core logic)
====================================================
2.1 DIRECT SALES
  menu price (ex-GST) -> + GST (5% = 2.5% CGST + 2.5% SGST) -> + additional charges (e.g. delivery charge) = payable amount.
  Example: Pizza 699 + 5% GST = 733.95, + delivery charge = payable.
  Net order value (direct) = order total - discount + additional charges.
  GST is NOT income. For P&L use revenue excluding GST (make this a clearly named setting so I can change it).
  Direct P&L per day = net order value - food cost.

2.2 ZOMATO (per outlet, per week file, then split by date)
  Three numbers matter:
   - Net order value: read the labeled "Net order value" value from the Zomato summary sheet (do not hardcode cell addresses like D7; find rows by label). Original sheet formula for reference: D7+D8+D9-D10-D11+D14+D12-D13.
   - Subtotal (item total) = SUMIFS('Order Level'!O:O, 'Order Level'!I:I, "DELIVERED") -> only DELIVERED orders, sum of the item-total column.
   - Net payout: read the labeled "NET PAYOUTS" cell from the summary sheet. Original formula for reference: D6-D18-D22-D28-D41-D46+D50-D48.
  Platform deduction (commission + ads etc.) = Subtotal - Net payout.
  Zomato ads are already inside this deduction.

2.3 SWIGGY
  Same three numbers (net order value, subtotal/item total, net payout).
  But Subtotal - Net payout = ONLY Swiggy commission. Ads are in a separate Swiggy ads file.
  Net FINAL payout = Net payout - Swiggy ads.

2.4 PER-DAY PLATFORM DATA
  Weekly platform files contain, per order: restaurant ID, order date(+time if available), order amount, status.
  Split every order onto its own date. Store at ORDER level, not week level, so any date range can be reported.
  Weekly-only amounts (e.g. ads that only show a period): allocate across the days of that period proportionally to that day's platform sales. Keep the raw weekly amount and the allocation rule visible.

2.5 ITEM MATCHING (to find food cost on platform orders)
  Zomato/Swiggy files have NO item names. Orderloop does (and shows the same customer-paid amount for platform orders).
  Match platform order -> Orderloop order using: outlet (via the 3 IDs) + date + paid amount (tolerance Rs 1). If several orders share the same amount, use time. Order IDs if both files have them.
  If a match is not certain, put the order in a "Needs review" list. NEVER guess.
  Once matched, the order inherits the item names/qty from Orderloop.
  Example: Zomato 12 Dec, Rs 459.23, matches Orderloop 12 Dec Zomato bill Rs 459.23 "7 Cheese Pizza".
  This needs a bill-wise item report from Orderloop (bill no, datetime, channel, item, variant, qty, bill amount). Check my samples; if the existing files don't have it, tell me what export to download instead of inventing a workaround.

2.6 FOOD COST
  Food cost is per product (and variant), per outlet, with an EFFECTIVE DATE. When a price changes I add a new row with a new date; old days keep the old cost.
  Two upload types:
   - Fixed-cost items file (rarely changes)
   - Variable-cost items file (daily upload, simple format)
  Food cost of a day per channel = sum(qty x cost of item on that date), computed separately for Direct, Zomato, Swiggy.
  BOGO items: food cost must count both pizzas.
  Items with no cost found -> list under "Missing food cost" and show the day's P&L as incomplete.

2.7 PER-CHANNEL P&L (per outlet, per day)
  Direct:  net order value (ex-GST)       - food cost
  Zomato:  net payout                     - food cost
  Swiggy:  (net payout - Swiggy ads)      - food cost
  Total contribution = sum of the three.

2.8 EXPENSES -> FINAL PROFIT
  Daily expenses: entered manually per outlet per day (misc, etc.).
  Monthly fixed expenses: entered once per month per outlet, auto-divided by number of days in that month:
    gas, electricity, rent, staff salary (cash + online/bank), wastage collector, POS charges, staff food, staff rent, water charges, maintenance, AMC.
  Royalty = 4% (configurable, default 4% of net sales ex-GST; make the base a setting).
  FINAL DAILY PROFIT = total contribution - daily expenses - (monthly fixed / days) - royalty.
  Show day-wise table, plus range totals, per outlet and all outlets.

====================================================
3. CASH INWARD + TALLY
====================================================
- Per outlet per day, a form with denominations: 500, 200, 100, 50, 20, 10, 5, 2, 1. Enter note/coin COUNT; total auto-calculated.
  Example: 3x500 + 2x200 + 1x100 + 3x1 = 1803.
- Tally screen: compare entered cash inward vs cash sales from Orderloop (mode-summary) and show the difference. Highlight mismatches. (I already know two Orderloop reports can disagree on cash; show both source values, do not silently pick one.)
- Paytm report upload for matching only (last phase).

====================================================
4. USERS AND ACCESS (Supabase Auth + Row Level Security)
====================================================
Roles (editable later):
- owner/admin: everything, all outlets, manage users and mappings
- outlet manager: own outlet(s) only; upload reports, enter expenses, view P&L
- cash viewer/checker: Cash Inward + Tally only
- view-only: read dashboards only
Permissions must be enforced by RLS in the database, not just hidden in the UI. Users are assigned outlets. Export/download buttons must also respect permissions.

====================================================
5. DATABASE (propose, then wait for my OK)
====================================================
Suggested tables: outlets, outlet_platform_ids, profiles/roles, user_outlets, import_files (with file hash for idempotency), orderloop_daily_sales, orderloop_orders + order_items, platform_orders (zomato/swiggy, order level), platform_weekly_charges (ads etc. + allocation), order_matches (with status: matched/review), food_cost_items (effective-dated), daily_expenses, monthly_expenses, cash_inward (+ denominations), settings.
Use migrations (supabase/migrations), and provide seed data for 2 test outlets.

====================================================
6. UI (keep it minimal)
====================================================
Login -> Outlet + date range filter at top. Screens:
 1) Dashboard: sales by channel, day-wise final profit, pending/incomplete days flagged
 2) Uploads: Orderloop daily, Zomato weekly, Swiggy weekly + ads, food cost files; show import history and errors
 3) Matching review: unmatched/uncertain platform orders
 4) Food cost management
 5) Expenses (daily + monthly fixed)
 6) Cash Inward + Tally
 7) Settings: outlet mapping, users/roles, royalty %, GST handling
Responsive, simple, English labels. Export to Excel/CSV of day-wise P&L.

====================================================
7. PHASES (stop after each and wait)
====================================================
Phase 0: Project setup (Vite+React+TS, Supabase client, env, folder structure), DB schema + RLS proposal. Show me, wait.
Phase 1: Auth, roles, outlets, outlet ID mapping.
Phase 2: Orderloop daily upload -> saved by outlet+date (idempotent). Direct sales view.
Phase 3: Zomato weekly import (order-level, by date) + Swiggy weekly + ads import. Show net payout/commission per day.
Phase 4: Food cost files + item matching + review list.
Phase 5: Expenses (daily + monthly fixed) + final daily P&L + dashboard.
Phase 6: Cash inward + tally with role-based access.
Phase 7: Paytm reconciliation, exports, polish.
Add unit tests for the money formulas and the matching logic (use my sample files as fixtures).