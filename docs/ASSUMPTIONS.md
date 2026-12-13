# Import and MVP Assumptions

- The `/samples` directory was not present in the repository at implementation time. No sample workbooks or CSV fixtures were available.
- Excel columns and sheet layouts therefore could not be detected or hardcoded. The parser detects sheet names and the first 20 rows, but importing real sales data requires the actual sample files or a confirmed export format.
- If a Zomato or Swiggy order paid amount is unique for the outlet and date within Rs 1, it is matched; otherwise it remains in review.
- Platform ads are allocated only when an explicit period charge is supplied. The allocation rule is platform sales by day.
- Missing food costs make a day's P&L incomplete.
- Seed outlets are test data only: Prahladnagar and Bodakdev.
