export type DateRange = {
  from: string
  to: string
}

export function isWithinDateRange(date: string, range: DateRange): boolean {
  return (!range.from || date >= range.from) && (!range.to || date <= range.to)
}

export function overlapsDateRange(start: string | null, end: string | null, range: DateRange): boolean {
  if (!start || !end) return false
  return (!range.from || end >= range.from) && (!range.to || start <= range.to)
}
