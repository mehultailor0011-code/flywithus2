import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { normalizeSavedReports, parseMoneyToPaise, parseReport } from './imports'

describe('report imports', () => {
  it('converts report money strings to integer paise', () => {
    expect(parseMoneyToPaise('₹1,234.56')).toBe(123456)
    expect(parseMoneyToPaise('12.345')).toBe(1235)
    expect(parseMoneyToPaise('not available')).toBeNull()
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
