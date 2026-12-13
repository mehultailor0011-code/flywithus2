# Import and MVP Assumptions

- The supplied report snapshots were used to document report structures; the workbook binaries are not stored in the repository as fixtures.
- Zomato's supplied summary contains `#REF!` and zero payout values. Use the Order Level sheet and labelled Payout Breakup rows instead of those summary values.
- Zomato Order Level provides platform order IDs, datetimes, restaurant ID, delivered status, item subtotal, customer net order value, and order payout.
- The Swiggy annexure contains both Swiggy and Toing as distinct order categories and payout totals. Keep them distinct until Toing's reporting treatment is confirmed.
- The Orderloop Bill Register is bill-level but has no item names. The Item Sales and by-channel reports are aggregates. No reliable bill-to-item match can be built from these files alone.
- Platform orders are matched only on an exact shared order ID or a unique outlet/date/paid amount within Rs 1. Ambiguous candidates stay in review.
- Platform charges that apply to a period require a visible allocation rule; the default is platform sales by day.
- Missing effective-dated food costs make a day's P&L incomplete.
- The migration seeds Prahladnagar and Bodakdev as test outlets.
