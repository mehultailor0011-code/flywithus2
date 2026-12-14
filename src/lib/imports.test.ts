import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { mappedOutletForReport, normalizeSavedReports, parseMoneyToPaise, parseReport } from './imports'

describe('report imports', () => {
  it('converts report money strings to integer paise', () => {
    expect(parseMoneyToPaise('₹1,234.56')).toBe(123456)
    expect(parseMoneyToPaise('12.345')).toBe(1235)
    expect(parseMoneyToPaise('not available')).toBeNull()
  })

  it('combines both Orderloop item quantity matrices by item', async () => {
    const workbook = new ExcelJS.Workbook()
    const channelMatrix = workbook.addWorksheet('Item x Channel Quantity Matrix')
    channelMatrix.addRow(['Item', 'Delivery', 'Swiggy', 'Dine-in (QSR)', 'Toing', 'Takeaway', 'Zomato', 'Total'])
    channelMatrix.addRow(['Pizza', 2, 1, 0, 0, 1, 3, 7])
    const platformMatrix = workbook.addWorksheet('Item x Platform Quantity Matrix')
    platformMatrix.addRow(['Item', 'Mobile App', 'POS', 'Total'])
    platformMatrix.addRow(['Pizza', 4, 5, 9])

    const bytes = await workbook.xlsx.writeBuffer()
    const file = new File([new Uint8Array(bytes)], 'by-channel_2026-12-01_2026-12-05.xlsx')
    const parsed = await parseReport(file, 'by-channel-hash')

    expect(parsed.reportType).toBe('orderloop-channels')
    expect(parsed.columns).toContain('Mobile App')
    expect(parsed.columns).toContain('POS')
    expect(parsed.rows).toHaveLength(1)
    expect(parsed.rows[0].fields).toContain('Mobile App: 4')
    expect(parsed.rows[0].fields).toContain('POS: 5')
  })

  it('recognizes Zomato order rows from their labeled columns', async () => {
    const workbook = new ExcelJS.Workbook()
    const sheet = workbook.addWorksheet('Order Level')
    sheet.addRow([
      'Order ID',
      'Order Date',
      'Res. name',
      'Res. ID',
      'Order type',
      'Order status (Delivered/ Cancelled/ Rejected)',
      'Net order value',
      'Order level Payout',
      'Subtotal (items total)',
      'Total GST collected',
    ])
    sheet.addRow(['12345', '2026-12-01', 'Test outlet', 19711677, 'Delivery', 'Delivered', 500, 400, 450, 25])

    const bytes = await workbook.xlsx.writeBuffer()
    const file = new File([new Uint8Array(bytes)], 'Zomato_2026-12-01.xlsx')
    const report = await parseReport(file, 'hash')

    expect(report.reportType).toBe('zomato-settlement')
    expect(report.restaurantId).toBe('19711677')
    expect(report.rows).toHaveLength(1)
    expect(report.rows[0]).toMatchObject({
      date: '2026-12-01',
      reference: '12345',
      status: 'Delivered',
      salesPaise: 50000,
      payoutPaise: 40000,
    })
    expect(report.zomatoSummary).toBeUndefined()
    expect(report.warnings).toContain('A report-period net payout could not be calculated because required delivered-order or adjustment details are missing.')
    expect(mappedOutletForReport(report, [{
      outlet: 'Prahladnagar',
      orderloopId: '277',
      zomatoResId: '19711677',
      swiggyRid: '381585',
    }])).toBe('Prahladnagar')
  })

  it('calculates report-period Zomato payout after applying labeled report-level adjustments', async () => {
    const workbook = new ExcelJS.Workbook()
    const orderLevel = workbook.addWorksheet('Order Level')
    orderLevel.addRow([
      'Order ID', 'Order Date', 'Order status (Delivered/ Cancelled/ Rejected)',
      'Subtotal (items total)', 'Net order value', 'Order level Payout',
    ])
    orderLevel.addRow(['12345', '2026-12-01', 'DELIVERED', 46485, 43474.42, 29670.35])

    const adjustments = workbook.addWorksheet('Addition Deductions Details')
    adjustments.addRow(['Type', 'Total amount'])
    adjustments.addRow(['Total Ads & miscellaneous services', 8706.11])

    const bytes = await workbook.xlsx.writeBuffer()
    const file = new File([new Uint8Array(bytes)], 'Zomato_Settlement_Report_2026-12-01.xlsx')
    const report = await parseReport(file, 'hash')

    expect(report.zomatoSummary).toEqual({
      subtotalPaise: 4648500,
      netOrderValuePaise: 4347442,
      netPayoutPaise: 2096424,
    })
    expect(report.zomatoSummary!.subtotalPaise - report.zomatoSummary!.netPayoutPaise).toBe(2552076)
  })

  it('recognizes Zomato order sheets when optional columns differ or are absent', async () => {
    const workbook = new ExcelJS.Workbook()
    workbook.addWorksheet('Summary').addRow(['Res Name', 'La Milano Prahladnagar'])
    const sheet = workbook.addWorksheet('Order Level')
    sheet.addRow(['S.No.', 'Order ID', 'Order Date', 'Res. ID', null])
    sheet.getRow(1).getCell(5).value = {
      richText: [{ text: 'Net order value' }, { text: '\n[(1) + (2) - (3)]' }],
    }
    sheet.addRow([1, '12345', '2026-12-01', 19711677, 500])

    const bytes = await workbook.xlsx.writeBuffer()
    const file = new File([new Uint8Array(bytes)], 'Zomato_Settlement_Report.xlsx')
    const report = await parseReport(file, 'hash')

    expect(report.reportType).toBe('zomato-settlement')
    expect(report.outlet).toBe('Prahladnagar')
    expect(report.rows[0]).toMatchObject({
      reference: '12345',
      salesPaise: 50000,
      amountPaise: null,
      status: '',
    })
    expect(report.warnings).toContain('No order-status column was found; delivery/cancellation status is unavailable.')
  })

  it('recognizes the Swiggy annexure, outlet ID, and the reported net-order and subtotal fields', async () => {
    const workbook = new ExcelJS.Workbook()
    const summary = workbook.addWorksheet('Summary')
    summary.addRow([])
    summary.addRow([])
    summary.addRow([])
    summary.addRow(['', '', 'La Milano Pizzeria'])
    summary.addRow(['', '', 'Prahlad Nagar'])
    summary.addRow(['', '', 'Ahmedabad'])
    summary.addRow(['', '', 'Rest. ID - 381585'])

    const payoutBreakup = workbook.addWorksheet('Payout Breakup')
    payoutBreakup.addRow(['Particulars', 'Delivered Orders', 'Cancelled Orders', 'Total'])
    payoutBreakup.addRow(['Growth Investment In Ads', 0, 0, 0])

    const sheet = workbook.addWorksheet('Order Level')
    sheet.addRow([
      'Order ID', 'Order Date', 'Order Status', 'Order Category', 'Item Total',
      'Net Bill Value (before taxes)', 'GST Collected', 'Total Customer Paid',
      'Net Payout for Order',
    ])
    sheet.addRow([
      '255081439160930', '2026-12-01 13:27:19', 'delivered', 'Swiggy',
      708.81, 628.81, 31.44, 660.25, 451.29,
    ])

    const bytes = await workbook.xlsx.writeBuffer()
    const file = new File([new Uint8Array(bytes)], 'invoice_Annexure.xlsx')
    const report = await parseReport(file, 'swiggy-hash')

    expect(report.reportType).toBe('swiggy-settlement')
    expect(report.outlet).toBe('Prahladnagar')
    expect(report.restaurantId).toBe('381585')
    expect(report.rows).toHaveLength(1)
    expect(report.rows[0]).toMatchObject({
      date: '2026-12-01',
      channel: 'Swiggy',
      status: 'delivered',
      salesPaise: 70881,
      amountPaise: 66025,
      payoutPaise: 45129,
    })
    expect(mappedOutletForReport(report, [{
      outlet: 'Prahladnagar',
      orderloopId: '277',
      zomatoResId: '19711677',
      swiggyRid: '381585',
    }])).toBe('Prahladnagar')
    expect(report.warnings).toContain('The report lists ₹0.00 for Growth Investment in Ads; no Ads adjustment is applied.')
  })

  it('detects an Ads amount from the Growth Investments sheet when no payout-breakup value is present', async () => {
    const workbook = new ExcelJS.Workbook()
    const summary = workbook.addWorksheet('Summary')
    summary.addRow(['', '', 'La Milano Pizzeria'])
    summary.addRow(['', '', 'Prahlad Nagar'])
    summary.addRow(['', '', 'Ahmedabad'])
    summary.addRow(['', '', 'Rest. ID - 381585'])

    const growth = workbook.addWorksheet('Growth Investments and Other Deductions')
    growth.addRow(['Investments this week'])
    growth.addRow([
      'Adjustment Type', 'Campaign/Program Start Date', 'Campaign/Program End Date',
      'Total Amount', 'Settled Amount', 'Outstanding Amount', 'Period From', 'Period To',
    ])
    growth.addRow(['Ads', '2026-12-01', '2026-12-05', 250, 100, 150, '2026-12-01', '2026-12-05'])
    growth.addRow(['Total Ads Investments', '', '', 250, 100, 150])

    const orderLevel = workbook.addWorksheet('Order Level')
    orderLevel.addRow([
      'Order ID', 'Order Date', 'Order Status', 'Order Category', 'Item Total',
      'Total Customer Paid', 'Net Payout for Order',
    ])
    orderLevel.addRow(['255081439160930', '2026-12-01', 'delivered', 'Swiggy', 708.81, 660.25, 451.29])

    const bytes = await workbook.xlsx.writeBuffer()
    const file = new File([new Uint8Array(bytes)], 'invoice_Annexure.xlsx')
    const report = await parseReport(file, 'swiggy-ads-hash')

    expect(report.reportType).toBe('swiggy-settlement')
    expect(report.warnings).toContain(
      'The report lists ₹250.00 for Growth Investment in Ads separately; it is not included in the order-level payout values.',
    )
  })

  it('imports food-cost rows by their labels and infers outlet from the file name', async () => {
    const workbook = new ExcelJS.Workbook()
    const sheet = workbook.addWorksheet('Food Cost')
    sheet.addRow(['Item Name', 'Variant', 'Cost per Portion (Rs)', 'Effective Date'])
    sheet.addRow(['Margherita Pizza', 'Regular', 85.5, '01/12/2026'])

    const bytes = await workbook.xlsx.writeBuffer()
    const file = new File([new Uint8Array(bytes)], 'FoodCost_Template_Prahladnagar.xlsx')
    const report = await parseReport(file, 'food-cost-hash')

    expect(report.reportType).toBe('food-cost-template')
    expect(report.outlet).toBe('Prahladnagar')
    expect(report.rows[0]).toMatchObject({
      date: '2026-12-01',
      reference: 'Margherita Pizza',
      details: 'Regular',
      amountPaise: 8550,
    })
  })

  it('parses Indian slash-separated cash movement dates', async () => {
    const workbook = new ExcelJS.Workbook()
    const sheet = workbook.addWorksheet('Cash Movements')
    sheet.addRow(['Day', 'Time', 'Outlet', 'Type', 'Detail', 'By', 'Amount'])
    sheet.addRow(['01/12/2026', '10:00', 'La Milano Prahladnagar', 'Expense', 'Supplies', 'Manager', 35])
    sheet.addRow(['05 Dec', '11:00', 'La Milano Prahladnagar', 'Drop', 'Cash drop', 'Manager', 100])

    const bytes = await workbook.xlsx.writeBuffer()
    const file = new File([new Uint8Array(bytes)], 'cash-movement_2026-12-01_2026-12-05.xlsx')
    const report = await parseReport(file, 'cash-hash')

    expect(report.rows[0]).toMatchObject({
      date: '2026-12-01',
      outlet: 'Prahladnagar',
      amountPaise: 3500,
    })
    expect(report.rows[1].date).toBe('2026-12-05')
    expect(report.warnings).toHaveLength(0)

    const restored = normalizeSavedReports([{
      ...report,
      outlet: 'PRAHLADNAGAR',
      periodStart: null,
      periodEnd: null,
      rows: report.rows.map((row) => ({ ...row, date: null, outlet: 'La Milano Prahladnagar' })),
    }])[0]
    expect(restored.outlet).toBe('Prahladnagar')
    expect(restored.periodStart).toBe('2026-12-01')
    expect(restored.periodEnd).toBe('2026-12-05')
    expect(restored.rows[0]).toMatchObject({ date: '2026-12-01', outlet: 'Prahladnagar' })
    expect(restored.rows[1]).toMatchObject({ date: '2026-12-05', outlet: 'Prahladnagar' })
  })

  it('imports daily outlet payment modes without treating the all-outlets total as another outlet', async () => {
    const workbook = new ExcelJS.Workbook()
    workbook.addWorksheet('Overview').addRow(['Outlet(s)', 'PRAHLADNAGAR'])
    const sheet = workbook.addWorksheet('Payment Mode Breakdown')
    sheet.addRow([
      'Outlet', 'Date', 'POS (Card)', 'POS (Cash)', 'POS (UPI)', 'Mobile App (Online)',
      'Swiggy', 'Toing', 'Zomato', 'Collected', 'Refund: POS (Card)', 'Refund: POS (Cash)',
      'Refund: POS (UPI)', 'Refund: Mobile App (Online)', 'Refunds', 'Total',
    ])
    sheet.addRow([
      'PRAHLADNAGAR', '01-Dec-2026', 1275, 5098, 8047, 11587.91,
      1515.75, 973, 3490.85, 31987.51, 0, 0, 0, 0, 0, 31987.51,
    ])
    sheet.addRow([
      'All outlets', null, 1275, 5098, 8047, 11587.91,
      1515.75, 973, 3490.85, 31987.51, 0, 0, 0, 0, 0, 31987.51,
    ])

    const bytes = await workbook.xlsx.writeBuffer()
    const file = new File([new Uint8Array(bytes)], 'mode-summary_2026-12-01_2026-12-05.xlsx')
    const report = await parseReport(file, 'mode-summary-hash')

    expect(report.reportType).toBe('payment-mode-summary')
    expect(report.outlet).toBe('Prahladnagar')
    expect(report.restaurantId).toBeNull()
    expect(report.rows).toHaveLength(1)
    expect(report.rows[0]).toMatchObject({
      date: '2026-12-01',
      amountPaise: 3198751,
      outlet: 'Prahladnagar',
    })
  })
})
