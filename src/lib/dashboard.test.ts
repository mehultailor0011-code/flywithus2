import { describe, expect, it } from 'vitest'
import { allocatePaiseByWeight, buildDashboardData } from './dashboard'
import type { ParsedReport } from './imports'

const date = '2026-01-01'
const outlet = 'Prahladnagar'

function report(overrides: Partial<ParsedReport> & Pick<ParsedReport, 'reportType'>): ParsedReport {
  return {
    hash: overrides.hash ?? overrides.reportType,
    fileName: `${overrides.reportType}.xlsx`,
    outlet,
    periodStart: date,
    periodEnd: date,
    columns: [],
    rows: [],
    warnings: [],
    ...overrides,
  }
}

function importedRow(input: Partial<ParsedReport['rows'][number]> = {}): ParsedReport['rows'][number] {
  return {
    date,
    outlet,
    channel: '',
    reference: '',
    status: '',
    salesPaise: null,
    payoutPaise: null,
    gstPaise: null,
    amountPaise: null,
    details: '',
    fields: [],
    ...input,
  }
}

describe('dashboard aggregation', () => {
  it('allocates integer paise proportionally and reconciles every paise', () => {
    expect(allocatePaiseByWeight(100, [
      { key: 'a', weight: 1 },
      { key: 'b', weight: 1 },
      { key: 'c', weight: 1 },
    ])).toEqual(new Map([['a', 34], ['b', 33], ['c', 33]]))
    expect(allocatePaiseByWeight(10, [
      { key: 'a', weight: 1 },
      { key: 'b', weight: 3 },
    ])).toEqual(new Map([['a', 3], ['b', 7]]))
  })

  it('deducts Swiggy Ads once and totals channel food cost and expenses', () => {
    const imports: ParsedReport[] = [
      report({
        reportType: 'orderloop-register',
        rows: [importedRow({
          channel: 'Delivery',
          reference: 'B-1',
          status: 'Paid',
          salesPaise: 11000,
          amountPaise: 12000,
        })],
      }),
      report({
        reportType: 'zomato-settlement',
        zomatoSummary: { subtotalPaise: 15000, netOrderValuePaise: 12000, netPayoutPaise: 8000 },
        rows: [importedRow({
          channel: 'Delivery',
          reference: 'Z-1',
          status: 'Delivered',
          salesPaise: 12000,
          payoutPaise: 10000,
          amountPaise: 15000,
          fields: [
            'Subtotal (items total): 150.00',
            'Net order value: 120.00',
            'Order level Payout: 100.00',
          ],
        })],
      }),
      report({
        reportType: 'swiggy-settlement',
        swiggyAdsPaise: 3000,
        rows: [importedRow({
          channel: 'Swiggy',
          reference: 'S-1',
          status: 'Delivered',
          salesPaise: 18000,
          payoutPaise: 13000,
          amountPaise: 19000,
          fields: [
            'Item Total: 180.00',
            'Total Customer Paid: 190.00',
            'Net Payout for Order: 130.00',
          ],
        })],
      }),
      report({
        reportType: 'orderloop-channels',
        columns: ['Item', 'Delivery', 'Swiggy', 'Dine-in (QSR)', 'Toing', 'Takeaway', 'Zomato', 'Total', 'Mobile App', 'POS'],
        rows: [importedRow({
          reference: 'Pizza',
          fields: [
            'Item: Pizza',
            'Delivery: 1',
            'Swiggy: 3',
            'Dine-in (QSR): 0',
            'Toing: 0',
            'Takeaway: 0',
            'Zomato: 2',
            'Total: 6',
            'Mobile App: 0',
            'POS: 0',
          ],
        })],
      }),
      report({
        reportType: 'payment-mode-summary',
        rows: [importedRow({
          channel: 'Payment Mode Summary',
          fields: ['POS (Cash): 100.00'],
        })],
      }),
      report({
        reportType: 'cash-movements',
        rows: [],
      }),
    ]
    const data = buildDashboardData({
      imports,
      manualFoodCosts: [{
        id: 'pizza-cost',
        outlet,
        item: 'Pizza',
        variant: '',
        cost: 1000,
        effective: date,
      }],
      dailyExpenses: [{
        id: 'daily-1',
        outlet,
        date,
        description: 'Supplies',
        amountPaise: 1000,
      }],
      monthlyExpenses: [{
        id: 'monthly-1',
        outlet,
        month: date,
        category: 'Rent',
        amountPaise: 3100,
      }],
      cashState: { values: { [`${date}|${outlet}`]: 9000 }, denominations: {} },
      dateRange: { from: date, to: date },
      outlet: 'All outlets',
    })

    expect(data.rows).toHaveLength(1)
    expect(data.rows[0].channels.orderloop.netPayoutPaise).toBe(12000)
    expect(data.rows[0].channels.zomato.netPayoutPaise).toBe(8000)
    expect(data.rows[0].channels.swiggy.netPayoutPaise).toBe(10000)
    expect(data.totals.netPayoutPaise).toBe(30000)
    expect(data.totals.channelFoodCostPaise).toEqual({ orderloop: 1000, zomato: 2000, swiggy: 3000 })
    expect(data.totals.foodCostPaise).toBe(6000)
    expect(data.totals.expensesPaise).toBe(1100)
    expect(data.totals.afterFoodCostPaise).toBe(24000)
    expect(data.totals.afterExpensesPaise).toBe(22900)
    expect(data.rows[0].tallyShortExcessPaise).toBe(-1000)
    expect(data.topItems).toEqual([{
      item: 'Pizza',
      orderloopQty: 1,
      zomatoQty: 2,
      swiggyQty: 3,
      totalQty: 6,
    }])
    expect(data.topItemsComplete).toBe(true)
  })

  it('allocates fixed monthly expense paise exactly and keeps missing item data pending', () => {
    const dates = { from: '2026-02-01', to: '2026-02-28' }
    const data = buildDashboardData({
      imports: [],
      manualFoodCosts: [],
      dailyExpenses: [],
      monthlyExpenses: [{
        id: 'monthly-1',
        outlet,
        month: '2026-02-01',
        category: 'Rent',
        amountPaise: 1000,
      }],
      cashState: { values: {}, denominations: {} },
      dateRange: dates,
      outlet: 'All outlets',
    })

    expect(data.rows).toHaveLength(28)
    expect(data.rows.reduce((sum, row) => sum + (row.monthlyExpensesPaise ?? 0), 0)).toBe(1000)
    expect(data.topItemsComplete).toBe(false)
    expect(data.totals.foodCostPaise).toBeNull()
    expect(data.totals.expensesPaise).toBeNull()
  })

  it('filters displayed days without changing the full-period adjustment allocation', () => {
    const first = '2026-03-01'
    const second = '2026-03-02'
    const zomato = report({
      reportType: 'zomato-settlement',
      periodStart: first,
      periodEnd: second,
      zomatoSummary: { subtotalPaise: 44000, netOrderValuePaise: 40000, netPayoutPaise: 30000 },
      rows: [
        importedRow({
          date: first,
          status: 'Delivered',
          salesPaise: 10000,
          payoutPaise: 8000,
          amountPaise: 11000,
          fields: [
            'Subtotal (items total): 110.00',
            'Net order value: 100.00',
            'Order level Payout: 80.00',
          ],
        }),
        importedRow({
          date: second,
          status: 'Delivered',
          salesPaise: 30000,
          payoutPaise: 24000,
          amountPaise: 33000,
          fields: [
            'Subtotal (items total): 330.00',
            'Net order value: 300.00',
            'Order level Payout: 240.00',
          ],
        }),
      ],
    })
    const data = buildDashboardData({
      imports: [zomato],
      manualFoodCosts: [],
      dailyExpenses: [],
      monthlyExpenses: [],
      cashState: { values: {}, denominations: {} },
      dateRange: { from: second, to: second },
      outlet: 'All outlets',
    })

    expect(data.rows.map((row) => row.date)).toEqual([second])
    expect(data.rows[0].channels.zomato.netPayoutPaise).toBe(22500)
  })
})
