import { describe, expect, it } from 'vitest'
import { matchPlatformOrder } from './match'

describe('platform matching', () => {
  it('matches exact order ID regardless of amount', () => {
    expect(matchPlatformOrder(
      { id: 'platform', paidPaise: 45923, datetime: '2026-12-12T12:00:00', orderId: 'BILL-7' },
      [{ id: 'pos', paidPaise: 45923, datetime: '2026-12-12T12:00:00', orderId: 'BILL-7' }],
    ).status).toBe('matched')
  })
  it('matches a unique amount and date within Rs 1', () => {
    expect(matchPlatformOrder(
      { id: 'platform', paidPaise: 45923, datetime: '2026-12-12T12:00:00' },
      [{ id: 'pos', paidPaise: 45924, datetime: '2026-12-12T13:00:00' }],
    ).status).toBe('matched')
  })
  it('puts duplicate equally-priced orders under review', () => {
    expect(matchPlatformOrder(
      { id: 'platform', paidPaise: 32000, datetime: '2026-12-12T12:00:00' },
      [
        { id: 'pos-1', paidPaise: 32000, datetime: '2026-12-12T11:00:00' },
        { id: 'pos-2', paidPaise: 32000, datetime: '2026-12-12T14:00:00' },
      ],
    ).status).toBe('review')
  })
})
