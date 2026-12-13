export type Paise = number
export function rupeesToPaise(value: number): Paise {
  return Math.round(value * 100)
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
