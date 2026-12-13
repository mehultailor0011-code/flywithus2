import { describe, expect, it } from 'vitest'
import { buildMatchReviewItems, matchDecisionKey } from './match'
import type { ImportedRow, ParsedReport } from './imports'

function row(values: Partial<ImportedRow>): ImportedRow {
  return {
    date: '2026-12-01',
    outlet: 'Prahladnagar',
    channel: '',
    reference: '',
    status: 'Delivered',
    salesPaise: 45923,
    payoutPaise: null,
    gstPaise: null,
    amountPaise: 48200,
    details: '',
    fields: [],
    ...values,
  }
}

function report(
  hash: string,
  reportType: ParsedReport['reportType'],
  rows: ImportedRow[],
  outlet = 'Prahladnagar',
): ParsedReport {
  return {
    hash,
    fileName: `${hash}.xlsx`,
    reportType,
    outlet,
    periodStart: '2026-12-01',
    periodEnd: '2026-12-01',
    columns: [],
    rows,
    warnings: [],
  }
}

describe('matching uploaded reports', () => {
  it('matches on same outlet, channel, date and net value', () => {
    const items = buildMatchReviewItems([
      report('platform-hash', 'zomato-settlement', [row({ reference: 'ZM-1' })]),
      report('register-hash', 'orderloop-register', [
        row({ reference: 'BILL-1', channel: 'Online', salesPaise: 45923, fields: ['Platform: Zomato'] }),
      ]),
    ], {})

    expect(items[0]).toMatchObject({
      platform: 'Zomato',
      matchStatus: 'matched',
      selectedOrderloopKey: 'register-hash:0',
    })
  })

  it('does not reuse an Orderloop bill for multiple platform orders', () => {
    const items = buildMatchReviewItems([
      report('platform-hash', 'zomato-settlement', [
        row({ reference: 'ZM-1' }),
        row({ reference: 'ZM-2' }),
      ]),
      report('register-hash', 'orderloop-register', [
        row({ reference: 'BILL-1', channel: 'Zomato' }),
      ]),
    ], {})

    expect(items.map((item) => item.matchStatus)).toEqual(['matched', 'review'])
    expect(items.map((item) => item.selectedOrderloopKey)).toEqual(['register-hash:0', null])
  })

  it('keeps outlets separate and marks canceled orders excluded', () => {
    const items = buildMatchReviewItems([
      report('platform-hash', 'swiggy-settlement', [
        row({ reference: 'SW-1', channel: 'Swiggy', status: 'Cancelled' }),
      ]),
      report('register-hash', 'orderloop-register', [
        row({ reference: 'BILL-1', channel: 'Swiggy', outlet: 'Bodakdev' }),
      ], 'Bodakdev'),
    ], {})

    expect(items[0].matchStatus).toBe('excluded')
    expect(items[0].orderloopCandidates).toEqual([])
  })

  it('uses and preserves saved manual decisions', () => {
    const reports = [
      report('platform-hash', 'zomato-settlement', [row({ reference: 'ZM-1' })]),
      report('register-hash', 'orderloop-register', [
        row({ reference: 'BILL-1', channel: 'Zomato' }),
      ]),
    ]
    const decision = {
      outlet: 'Prahladnagar',
      platformOrderKey: 'platform-hash:0',
      orderloopOrderKey: 'register-hash:0',
    }

    expect(buildMatchReviewItems(reports, {
      [matchDecisionKey(decision.outlet, decision.platformOrderKey)]: decision,
    })[0]).toMatchObject({ matchStatus: 'matched', hasSavedDecision: true })
  })
})
