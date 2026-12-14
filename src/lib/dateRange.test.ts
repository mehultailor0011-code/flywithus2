import { describe, expect, it } from 'vitest'
import { isWithinDateRange, overlapsDateRange } from './dateRange'

describe('date range filtering', () => {
  it('includes both selected boundary dates and excludes dates outside the range', () => {
    const range = { from: '2026-12-02', to: '2026-12-04' }
    expect(isWithinDateRange('2026-12-02', range)).toBe(true)
    expect(isWithinDateRange('2026-12-04', range)).toBe(true)
    expect(isWithinDateRange('2026-12-01', range)).toBe(false)
    expect(isWithinDateRange('2026-12-05', range)).toBe(false)
  })

  it('includes report periods that overlap the selected range', () => {
    expect(overlapsDateRange('2026-11-30', '2026-12-06', {
      from: '2026-12-01',
      to: '2026-12-05',
    })).toBe(true)
    expect(overlapsDateRange('2026-11-20', '2026-11-29', {
      from: '2026-12-01',
      to: '2026-12-05',
    })).toBe(false)
  })
})
