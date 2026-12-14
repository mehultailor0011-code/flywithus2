# Sample report columns

These columns were read from the workbooks supplied in the conversation. The attached files are not checked into the repository.

## Orderloop: `register_2026-12-01_2026-12-05.xlsx`

- **Overview:** Report, Outlet(s), Period, Bills, Net, Avg bill, Collected.
- **Bill Register:** Bill #, Status, Time, Outlet, Channel, Platform, Items, Net, Packaging, Packaging GST, Convenience, Convenience GST, Delivery, Taxable value, Tax, Round off, Total, Payment.
- Useful order-match fields are Bill #, Time, Channel, Total, and Outlet.
- This report does not include item names per bill.

## Orderloop: `item-sales_2026-12-01_2026-12-05.xlsx`

- **Overview:** Report, Outlet(s), Period, Items sold, Distinct items sold, Top item (net), Item sales.
- **Item Sales Detail:** Item, Variant, Category, Qty, Gross, Net.
- This is an aggregate item report, not a bill-wise list.

## Orderloop: `by-channel_2026-12-01_2026-12-05.xlsx`

- **Overview:** Report, Outlet(s), Period, Channels, Platforms, Data state, Currency / grouping, Item sales, Top item overall.
- **Item x Channel Quantity Matrix:** Item, Delivery, Swiggy, Dine-in (QSR), Toing, Takeaway, Zomato, Total.
- **Item x Platform Quantity Matrix:** Item, Mobile App, POS, Total.
- This is aggregated by item/channel and cannot safely assign items to individual bills.
- The importer combines the channel and platform matrix columns by normalized item name. It is usable for selected-range channel quantities only when all expected Orderloop, Zomato, and Swiggy quantity columns are available; it still cannot provide daily quantities unless the report covers exactly one day.

## Orderloop: `cash-movement_2026-12-01_2026-12-05.xlsx`

- **Overview:** Report, Outlet(s), Period, Cash Drops, Petty Expenses, Over-cap Expenses, Total Out of Drawer.
- **Custodians & Override Approvers:** Outlet, Expense Cap, Daily Expense Limit, Cash-drop Custodian, Expense Limit Over-ride, Drops, Expenses.
- **Cash Movements:** Day, Time, Outlet, Type, Detail, By, Amount.

## Orderloop: `mode-summary_2026-12-01_2026-12-05.xlsx`

- **Overview:** Report Metadata, Report, Outlet(s), Period, Channels, Platforms, Data state, Currency / grouping, KPI values.
- **Tender Mix:** Tender, Group, Amount, Refund, Net, Transactions, Share, Avg Ticket.
- **Payment Mode by Outlet:** Outlet, Collected, Refund, Net.
- **Payment Mode Breakdown:** Outlet, Date, POS (Card), POS (Cash), POS (UPI), Mobile App (Online), Swiggy, Toing, Zomato, Collected, per-mode refund columns, Refunds, Total.
- This report includes outlet names and daily payment-mode totals, but no restaurant ID column. Use the outlet name for reconciliation; do not fabricate an ID.

## Zomato: `Zomato_Settlement_Report_19711677_30 Nov 2026_06 Dec 2026.xlsx`

- **Summary:** Report Period, Res id, MID, Legal Entity, Res Name, Address, PAN, GSTIN, TAN Number, Pay-out cycle, Zomato GSTIN - TCS, Zomato GSTIN - Regular, Total Orders, Net Pay-out, Bank UTR.
- In this copy the summary and several report cells contain `#REF!`; summary payout cells show zero. Do not treat those summary amounts as valid.
- **Payout Breakup:** Particular, Delivered Orders, Cancelled/ Rejected Orders, Total, with row labels including `Net order value`, `Subtotal (items total)`, `Total Ads`, and `Net Payout`.
- **Order Level:** S.No., Order ID, Order Date, Week No., Res. name, Res. ID, Discount Construct, Mode of payment, Order status, Cancellation fields, Order type, Delivery State code, Subtotal (items total), Packaging charge, Delivery charge, Restaurant discounts, Total GST collected, Net order value, deductions, Order level Payout, Settlement status, Settlement date, Bank UTR, Unsettled Amount, Customer ID.
- Use labelled order-level fields and delivered status for order-level calculations; do not rely on the broken summary values.
- **Addition Deductions Details:** Type, Res id, Invoice No/Campaign id, Deduction time period, Settlement Status, Total amount, Adjusted amount, Outstanding amount.

## Swiggy settlement: `invoice_Annexure_381585_09122026_1796817498881.xlsx`

- **Summary:** Outlet name, location (`Prahlad Nagar`), `Rest. ID - 381585`, Payout Period, Payout Settlement Date, Swiggy Net payable, Toing Net payable, Total Payout, order counts, Bank UTR.
- **Payout Breakup:** Particulars and delivered/cancelled totals for Swiggy and Toing, with labels including Item Total, Total Customer Paid, Swiggy Fees, Growth Investment in Ads, Total Taxes, and Net Payout.
- **Order Level:** Order ID, Parent Order ID, Order Date, Order Settlement Date, Order Status, Order Category, Order Payment Type, coupon fields, Item Total, Packaging Charges, restaurant discounts, Net Bill Value, GST Collected, Total Customer Paid, commission/fees/taxes, Net Payout for Order, settlement details, and campaign IDs.
- For this workflow, `Item Total` maps to net-order value and `Total Customer Paid` maps to subtotal/item total, as requested.
- Order Category includes both `Swiggy` and `Toing`; do not combine Toing with Swiggy without confirming how it should be classified in the P&L.
- **Discount Summary:** validity, coupon details, restaurant share, total orders, total discount, target customers, remarks.
- **Growth Investments and Other Deductions:** adjustment and ad investment periods, amounts, and settlement details.
- Ads amounts are detected from `Growth Investment In Ads` in Payout Breakup, with `Total Ads Investments` as a fallback. They are reported separately and are not deducted from individual order payouts.

## Remaining source-data gap

The register provides bills and paid totals, while item-sales/by-channel provide aggregate item quantities. None of these Orderloop reports links item names and quantities to a specific bill. Request a bill-wise item/order report with bill number, datetime, channel, item, variant, quantity, and bill total before calculating per-order food cost or confidently matching platform orders to their item lines.
