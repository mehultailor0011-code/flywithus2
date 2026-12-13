import { describe, expect, it } from 'vitest'
import {
  cashShortExcessPaise,
  denominationCountsToPaise,
  exGstSales,
  formatPaise,
  rupeesToPaise,
} from './money'

describe('money formulas', () => {
  it('converts rupees to integer paise', () => {
    expect(rupeesToPaise(459.23)).toBe(45923)
  })
  it('calculates ex-GST sales by dividing out GST', () => {
    expect(exGstSales(73395, 5)).toBe(69900)
  })
  it('formats paise as Indian rupees', () => {
    expect(formatPaise(1803)).toContain('18.03')
  })
  it('totals cash denomination counts in integer paise and rejects invalid counts', () => {
    expect(denominationCountsToPaise({ 500: 2, 20: 1, 2: 2 })).toBe(102400)
    expect(denominationCountsToPaise({ 50: 1.5 })).toBeNull()
    expect(denominationCountsToPaise({ 7: 1 })).toBeNull()
  })
  it('calculates cash short or excess after cash inward, including when expenses are unavailable', () => {
    expect(cashShortExcessPaise(95000, 100000, 5000)).toBe(0)
    expect(cashShortExcessPaise(90000, 100000, null)).toBe(-10000)
    expect(cashShortExcessPaise(null, 100000, 5000)).toBeNull()
  })
})
