import { describe, expect, it } from 'vitest'
import { exGstSales, formatPaise, rupeesToPaise } from './money'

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
})
