# Import and MVP Assumptions

- The supplied report snapshots were used to document report structures; the workbook binaries are not stored in the repository as fixtures.
- Zomato's supplied Summary contains `#REF!`; derive report totals from delivered Order Level rows and labelled totals in Addition Deductions Details. The report's order-level payouts are adjusted by additions, Ads/miscellaneous services, Hyperpure, previous-week adjustments, and other deductions to get report-period net payout.
- Zomato report-period net payout deductions cannot be apportioned to individual days without a day-wise adjustment source. The dashboard keeps daily order-level payout separate and shows report-period settlement totals as full-period amounts when their report dates overlap the selected range.
- Zomato Order Level provides platform order IDs, datetimes, restaurant ID, delivered status, item subtotal, customer net order value, and order payout.
- The Swiggy annexure contains both Swiggy and Toing as distinct order categories and payout totals. Keep them distinct until Toing's reporting treatment is confirmed.
- For Swiggy, use the requested mapping: `Item Total` is the net-order value and `Total Customer Paid` is the subtotal/item-total value. This user-provided mapping takes precedence over the workbook glossary's generic definitions.
- Swiggy's per-order `Net Payout` is imported as reported; Ads investment is surfaced separately from the Payout Breakup or Growth Investments sheet and is not allocated/deducted from daily order payout until its treatment is confirmed. If no Ads amount is present, continue with order payouts and reconcile Ads when data arrives.
- The Orderloop Bill Register is bill-level but has no item names. The Item Sales and by-channel reports are aggregates. No reliable bill-to-item match can be built from these files alone.
- Food-cost template imports detect item and cost columns by their labels; amounts are assumed to be rupees and are converted to integer paise. Effective dates are used when present.
- Numeric slash-separated dates are interpreted as day/month/year, matching the Indian report format.
- Orderloop date cells that omit the year use the first four-digit year found in the report filename.
- Cash Inward totals come from entered Indian rupee note/coin counts; older saved lump sums remain visible until denomination counts are entered. Tally compares cash inward with Payment Mode Summary cash sales less dated cash-movement expenses when those reports are available.
- The Orderloop Payment Mode Summary is the source for daily payment-channel totals in Tally. Its attached sample has outlet names but no restaurant ID column; match it by outlet name and never infer an ID.
- Platform orders are matched only on an exact shared order ID or a unique outlet/date/paid amount within Rs 1. Ambiguous candidates stay in review.
- Platform charges that apply to a period require a visible allocation rule; the default is platform sales by day.
- Missing effective-dated food costs make a day's P&L incomplete.
- The initial migration seeds Prahladnagar and Bodakdev as test outlets; migration 005 adds the supplied outlet and Orderloop/Zomato/Swiggy IDs.
