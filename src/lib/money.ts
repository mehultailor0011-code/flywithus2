export type Paise = number
export const cashDenominations = [500, 200, 100, 50, 20, 10, 5, 2, 1] as const

export function rupeesToPaise(value: number): Paise {
  return Math.round(value * 100)
}

export function denominationCountsToPaise(counts: Record<string, number>): Paise | null {
  let total = 0
  for (const [denomination, count] of Object.entries(counts)) {
    const rupees = Number(denomination)
    if (!cashDenominations.some((value) => value === rupees) ||
      !Number.isSafeInteger(count) || count < 0) return null
    const amount = rupees * count * 100
    if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(total + amount)) return null
    total += amount
  }
  return total
}

export function cashShortExcessPaise(
  cashInwardPaise: Paise | null,
  cashSalesPaise: Paise | null,
  cashExpensesPaise: Paise | null,
): Paise | null {
  if (cashInwardPaise === null || cashSalesPaise === null) return null
  const expectedCash = cashSalesPaise - (cashExpensesPaise ?? 0)
  const difference = cashInwardPaise - expectedCash
  return Number.isSafeInteger(difference) ? difference : null
}

export function paiseToRupees(value: Paise): number {
  return value / 100
}
export function formatPaise(value: Paise): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paiseToRupees(value))
}
export function exGstSales(grossPaise: Paise, gstPercent = 5): Paise {
  return Math.round((grossPaise * 100) / (100 + gstPercent))
}
