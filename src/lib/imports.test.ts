import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { parseMoneyToPaise, parseReport } from './imports'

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
      'Order type',
      'Order status',
      'Net order value',
      'Order level Payout',
      'Subtotal (items total)',
      'Total GST collected',
    ])
    sheet.addRow(['12345', '2026-12-01', 'Test outlet', 'Delivery', 'Delivered', 500, 400, 450, 25])

    const bytes = await workbook.xlsx.writeBuffer()
    const file = new File([new Uint8Array(bytes)], 'Zomato_2026-12-01.xlsx')
    const report = await parseReport(file, 'hash')

    expect(report.reportType).toBe('zomato-settlement')
    expect(report.rows).toHaveLength(1)
    expect(report.rows[0]).toMatchObject({
      date: '2026-12-01',
      reference: '12345',
      status: 'Delivered',
      salesPaise: 50000,
      payoutPaise: 40000,
    })
  })
})
