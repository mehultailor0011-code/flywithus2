import { cashShortExcessPaise } from './money'
import { channelFromRegister, sumImportedFieldPaise } from './imports'
import type { ImportedRow, ParsedReport } from './imports'
import type {
  CashInwardState,
  DailyExpense,
  ManualFoodCost,
  MonthlyExpense,
} from './cloudStorage'
import type { DateRange } from './dateRange'
import { isWithinDateRange } from './dateRange'

export type DashboardChannelName = 'orderloop' | 'zomato' | 'swiggy'

export type DashboardChannelAmounts = {
  netPayoutPaise: number | null
  subtotalPaise: number | null
  netOrderValuePaise: number | null
  payoutProvisional: boolean
}

export type DashboardDay = {
  date: string
  outlet: string
  channels: Record<DashboardChannelName, DashboardChannelAmounts>
  foodCostPaise: number | null
  channelFoodCostPaise: Record<DashboardChannelName, number | null>
  dailyExpensesPaise: number | null
  monthlyExpensesPaise: number | null
  expensesPaise: number | null
  cashInwardPaise: number | null
  tallyShortExcessPaise: number | null
  afterFoodCostPaise: number | null
  afterExpensesPaise: number | null
  pending: string[]
}

export type DashboardItem = {
  item: string
  orderloopQty: number | null
  zomatoQty: number | null
  swiggyQty: number | null
  totalQty: number | null
}

export type DashboardTotals = {
  channels: Record<DashboardChannelName, DashboardChannelAmounts>
  netPayoutPaise: number | null
  foodCostPaise: number | null
  channelFoodCostPaise: Record<DashboardChannelName, number | null>
  expensesPaise: number | null
  cashInwardPaise: number | null
  tallyShortExcessPaise: number | null
  afterFoodCostPaise: number | null
  afterExpensesPaise: number | null
}

export type DashboardData = {
  rows: DashboardDay[]
  totals: DashboardTotals
  topItems: DashboardItem[]
  topItemsComplete: boolean
  topItemsMissing: string[]
  swiggyAdsPending: boolean
  hasToingOrders: boolean
}

type ChannelName = DashboardChannelName
type MutableChannel = {
  payout: number
  subtotal: number
  netOrderValue: number
  payoutKnown: boolean
  subtotalKnown: boolean
  netOrderKnown: boolean
  covered: boolean
  payoutProvisional: boolean
}
type MutableDay = {
  date: string
  outlet: string
  channels: Record<ChannelName, MutableChannel>
  cashCovered: boolean
  cashSalesPaise: number | null
  cashInwardPaise: number | null
  cashExpensePaise: number
  hasCashExpenseCoverage: boolean
  manualDailyExpensePaise: number
  hasManualDailyExpense: boolean
  fixedExpensePaise: number
  hasMonthlyExpense: boolean
  channelFoodCostPaise: Record<ChannelName, number | null>
  pending: string[]
}
type WeightedPaise = { key: string; weight: number }
type Quantity = { item: string; values: Record<ChannelName, number | null> }
type QuantitySummary = {
  quantities: Quantity[]
  foodCostPaise: Record<ChannelName, number | null>
  complete: boolean
  missing: string[]
}

const channelNames: ChannelName[] = ['orderloop', 'zomato', 'swiggy']
const directQuantityLabels = ['delivery', 'dine in qsr', 'takeaway', 'mobile app', 'pos']

function normalized(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

function amountField(row: ImportedRow, label: string): string {
  const expected = normalized(label)
  const field = row.fields.find((candidate) => {
    const separator = candidate.indexOf(':')
    return separator >= 0 && normalized(candidate.slice(0, separator)).startsWith(expected)
  })
  return field ? field.slice(field.indexOf(':') + 1).trim() : ''
}

function parseQuantity(value: string): number | null {
  if (!value) return 0
  const cleaned = value.replace(/[,\s]/g, '')
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) return null
  const quantity = Number(cleaned)
  return Number.isFinite(quantity) && quantity >= 0 ? quantity : null
}

function dateList(reports: ParsedReport[], range: DateRange): string[] {
  if (range.from && range.to) {
    const dates: string[] = []
    const current = new Date(`${range.from}T12:00:00Z`)
    const end = new Date(`${range.to}T12:00:00Z`)
    while (current <= end) {
      dates.push(current.toISOString().slice(0, 10))
      current.setUTCDate(current.getUTCDate() + 1)
    }
    return dates
  }

  const found = new Set<string>()
  for (const report of reports) {
    for (const row of report.rows) if (row.date) found.add(row.date)
    if (report.periodStart && report.periodEnd) {
      const current = new Date(`${report.periodStart}T12:00:00Z`)
      const end = new Date(`${report.periodEnd}T12:00:00Z`)
      while (current <= end) {
        found.add(current.toISOString().slice(0, 10))
        current.setUTCDate(current.getUTCDate() + 1)
      }
    }
  }
  return [...found].filter((date) => isWithinDateRange(date, range)).sort()
}

function daysInMonth(month: string): number {
  const [year, monthNumber] = month.split('-').map(Number)
  return new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
}

function keyFor(date: string, outlet: string): string {
  return `${date}|${outlet}`
}

function emptyChannel(): MutableChannel {
  return {
    payout: 0,
    subtotal: 0,
    netOrderValue: 0,
    payoutKnown: true,
    subtotalKnown: true,
    netOrderKnown: true,
    covered: false,
    payoutProvisional: false,
  }
}

function emptyDay(date: string, outlet: string): MutableDay {
  return {
    date,
    outlet,
    channels: {
      orderloop: emptyChannel(),
      zomato: emptyChannel(),
      swiggy: emptyChannel(),
    },
    cashCovered: false,
    cashSalesPaise: null,
    cashInwardPaise: null,
    cashExpensePaise: 0,
    hasCashExpenseCoverage: false,
    manualDailyExpensePaise: 0,
    hasManualDailyExpense: false,
    fixedExpensePaise: 0,
    hasMonthlyExpense: false,
    channelFoodCostPaise: { orderloop: null, zomato: null, swiggy: null },
    pending: [],
  }
}

function addAmount(target: MutableDay, channel: ChannelName, key: 'payout' | 'subtotal' | 'netOrderValue', amount: number | null) {
  if (amount === null) {
    if (key === 'payout') target.channels[channel].payoutKnown = false
    if (key === 'subtotal') target.channels[channel].subtotalKnown = false
    if (key === 'netOrderValue') target.channels[channel].netOrderKnown = false
    return
  }
  target.channels[channel][key] += amount
}

function reportOutletNames(report: ParsedReport): string[] {
  return [...new Set([report.outlet, ...report.rows.map((row) => row.outlet)].filter(Boolean))]
}

function forReportPeriod(report: ParsedReport, action: (date: string, outlet: string) => void) {
  const names = reportOutletNames(report)
  if (report.periodStart && report.periodEnd) {
    const current = new Date(`${report.periodStart}T12:00:00Z`)
    const end = new Date(`${report.periodEnd}T12:00:00Z`)
    while (current <= end) {
      for (const outlet of names) action(current.toISOString().slice(0, 10), outlet)
      current.setUTCDate(current.getUTCDate() + 1)
    }
    return
  }
  for (const row of report.rows) if (row.date) action(row.date, row.outlet || report.outlet)
}

export function allocatePaiseByWeight(totalPaise: number, weights: WeightedPaise[]): Map<string, number> | null {
  if (!Number.isSafeInteger(totalPaise) || weights.some((item) =>
    !Number.isSafeInteger(item.weight) || item.weight < 0,
  )) return null
  const totalWeight = weights.reduce((sum, item) => sum + BigInt(item.weight), 0n)
  const allocation = new Map(weights.map(({ key }) => [key, 0]))
  if (totalPaise === 0) return allocation
  if (totalWeight === 0n || weights.length === 0) return null

  const amount = BigInt(Math.abs(totalPaise))
  const shares = weights.map((item, index) => {
    const product = amount * BigInt(item.weight)
    return {
      key: item.key,
      index,
      paise: product / totalWeight,
      remainder: product % totalWeight,
    }
  })
  let remaining = amount - shares.reduce((sum, share) => sum + share.paise, 0n)
  const byLargestRemainder = [...shares].sort((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
  )
  for (const share of byLargestRemainder) {
    if (remaining === 0n) break
    share.paise += 1n
    remaining -= 1n
  }
  const sign = totalPaise < 0 ? -1 : 1
  for (const share of shares) {
    const amountPaise = Number(share.paise) * sign
    if (!Number.isSafeInteger(amountPaise)) return null
    allocation.set(share.key, amountPaise)
  }
  return allocation
}

function sumField(rows: ImportedRow[], label: string, fallback: (row: ImportedRow) => number | null): number | null {
  return sumImportedFieldPaise(rows, label, fallback)
}

function deliveredRows(report: ParsedReport, platform: 'zomato' | 'swiggy'): ImportedRow[] {
  return report.rows.filter((row) =>
    row.status.trim().toLowerCase() === 'delivered' &&
    (platform === 'zomato' || row.channel.trim().toLowerCase() === 'swiggy'),
  )
}

function rowsByDayAndOutlet(rows: ImportedRow[], reportOutlet: string): Map<string, ImportedRow[]> {
  const groups = new Map<string, ImportedRow[]>()
  for (const row of rows) {
    if (!row.date) continue
    const outlet = row.outlet || reportOutlet
    const key = keyFor(row.date, outlet)
    const group = groups.get(key) ?? []
    group.push(row)
    groups.set(key, group)
  }
  return groups
}

function addPlatformReport(
  report: ParsedReport,
  platform: 'zomato' | 'swiggy',
  buckets: Map<string, MutableDay>,
) {
  const rows = deliveredRows(report, platform)
  const groups = rowsByDayAndOutlet(rows, report.outlet)
  const allRowsHaveDates = rows.every((row) => Boolean(row.date))
  if (groups.size === 0) {
    forReportPeriod(report, (date, outlet) => {
      const day = buckets.get(keyFor(date, outlet))
      if (day) day.channels[platform].payoutKnown = false
    })
    return
  }

  for (const [key, group] of groups) {
    const day = buckets.get(key)
    if (!day) continue
    const name: ChannelName = platform
    const payoutLabel = platform === 'zomato' ? 'Order level Payout' : 'Net Payout for Order'
    const subtotalLabel = platform === 'zomato' ? 'Subtotal (items total)' : 'Total Customer Paid'
    const netOrderLabel = platform === 'zomato' ? 'Net order value' : 'Item Total'
    addAmount(day, name, 'subtotal', sumField(group, subtotalLabel, (row) => row.amountPaise))
    addAmount(day, name, 'netOrderValue', sumField(group, netOrderLabel, (row) => row.salesPaise))
    const orderPayout = sumField(group, payoutLabel, (row) => row.payoutPaise)

    if (platform === 'swiggy') {
      if (report.swiggyAdsPaise == null) {
        addAmount(day, name, 'payout', orderPayout)
        day.channels.swiggy.payoutProvisional = true
      }
      continue
    }

    if (!report.zomatoSummary || !allRowsHaveDates) {
      day.channels.zomato.payoutKnown = false
      continue
    }
    const dailySales = sumField(group, netOrderLabel, (row) => row.salesPaise)
    const totalSales = sumField(rows, netOrderLabel, (row) => row.salesPaise)
    const totalOrderPayout = sumField(rows, payoutLabel, (row) => row.payoutPaise)
    if (dailySales === null || totalSales !== report.zomatoSummary.netOrderValuePaise ||
      totalOrderPayout === null) {
      day.channels.zomato.payoutKnown = false
      continue
    }
    const adjustment = totalOrderPayout - report.zomatoSummary.netPayoutPaise
    const allocations = allocatePaiseByWeight(adjustment, [...groups].map(([groupKey, dayRows]) => ({
      key: groupKey,
      weight: sumField(dayRows, netOrderLabel, (row) => row.salesPaise) ?? 0,
    })))
    const allocated = allocations?.get(key)
    addAmount(day, 'zomato', 'payout', orderPayout === null || allocated === undefined ? null : orderPayout - allocated)
  }

  if (platform === 'swiggy' && report.swiggyAdsPaise !== null && report.swiggyAdsPaise !== undefined) {
    if (!allRowsHaveDates) {
      for (const group of groups.values()) {
        const first = group[0]
        if (first?.date) {
          const day = buckets.get(keyFor(first.date, first.outlet || report.outlet))
          if (day) day.channels.swiggy.payoutKnown = false
        }
      }
      return
    }
    const totalSales = sumField(rows, 'Item Total', (row) => row.salesPaise)
    if (totalSales === null) {
      for (const key of groups.keys()) {
        const day = buckets.get(key)
        if (day) day.channels.swiggy.payoutKnown = false
      }
      return
    }
    const allocations = allocatePaiseByWeight(report.swiggyAdsPaise, [...groups].map(([key, group]) => ({
      key,
      weight: sumField(group, 'Item Total', (row) => row.salesPaise) ?? 0,
    })))
    if (!allocations) {
      for (const key of groups.keys()) {
        const day = buckets.get(key)
        if (day) day.channels.swiggy.payoutKnown = false
      }
      return
    }
    for (const [key, group] of groups) {
      const day = buckets.get(key)
      const payout = sumField(group, 'Net Payout for Order', (row) => row.payoutPaise)
      const allocation = allocations.get(key)
      if (day) addAmount(day, 'swiggy', 'payout', payout === null || allocation === undefined ? null : payout - allocation)
    }
  }
}

function daySequence(start: string, end: string): string[] {
  const dates: string[] = []
  const current = new Date(`${start}T12:00:00Z`)
  const last = new Date(`${end}T12:00:00Z`)
  while (current <= last) {
    dates.push(current.toISOString().slice(0, 10))
    current.setUTCDate(current.getUTCDate() + 1)
  }
  return dates
}

function quantityHeaders(report: ParsedReport, channel: ChannelName): string[] {
  return report.columns.filter((column) => {
    const label = normalized(column)
    if (channel === 'orderloop') return directQuantityLabels.includes(label)
    return label === channel
  })
}

function fieldByHeader(row: ImportedRow, header: string): string {
  const expected = normalized(header)
  const field = row.fields.find((candidate) => {
    const separator = candidate.indexOf(':')
    return separator >= 0 && normalized(candidate.slice(0, separator)) === expected
  })
  return field ? field.slice(field.indexOf(':') + 1).trim() : ''
}

function reportQuantities(report: ParsedReport): {
  quantities: Map<string, Record<ChannelName, number | null>>
  available: Record<ChannelName, boolean>
} {
  const headers = Object.fromEntries(channelNames.map((channel) => [channel, quantityHeaders(report, channel)])) as Record<ChannelName, string[]>
  const available = Object.fromEntries(channelNames.map((channel) => [
    channel,
    channel === 'orderloop'
      ? directQuantityLabels.every((label) => headers[channel].some((header) => normalized(header) === label))
      : headers[channel].length > 0,
  ])) as Record<ChannelName, boolean>
  const quantities = new Map<string, Record<ChannelName, number | null>>()
  for (const row of report.rows) {
    const item = row.reference.trim()
    if (!item || normalized(item) === 'all items') continue
    const values: Record<ChannelName, number | null> = { orderloop: 0, zomato: 0, swiggy: 0 }
    for (const channel of channelNames) {
      if (!available[channel]) {
        values[channel] = null
        continue
      }
      for (const header of headers[channel]) {
        const quantity = parseQuantity(fieldByHeader(row, header))
        if (quantity === null) {
          values[channel] = null
          break
        }
        values[channel] = (values[channel] ?? 0) + quantity
      }
    }
    const existing = quantities.get(normalized(item))
    if (existing) {
      for (const channel of channelNames) {
        existing[channel] = existing[channel] === null || values[channel] === null
          ? null
          : existing[channel]! + values[channel]!
      }
    } else {
      quantities.set(normalized(item), { ...values })
    }
  }
  return { quantities, available }
}

function foodCostRows(imports: ParsedReport[], manualCosts: ManualFoodCost[]) {
  const imported = imports.filter((report) => report.reportType === 'food-cost-template').flatMap((report) =>
    report.rows.flatMap((row) => row.amountPaise === null ? [] : [{
      outlet: row.outlet || report.outlet,
      item: row.reference,
      variant: row.details,
      cost: row.amountPaise!,
      effective: row.date ?? '',
    }]),
  )
  return [...imported, ...manualCosts]
}

function costForItem(
  costs: ReturnType<typeof foodCostRows>,
  outlet: string,
  item: string,
  from: string,
  to = from,
): number | null {
  const matches = costs.filter((row) =>
    normalized(row.outlet) === normalized(outlet) &&
    normalized(row.item) === normalized(item) &&
    !normalized(row.variant) &&
    row.effective &&
    row.effective <= to,
  )
  const eligible = matches.filter((row) => row.effective <= from)
  if (!eligible.length) return null
  const latestDate = eligible.reduce((latest, row) => row.effective > latest ? row.effective : latest, '')
  const latestValues = new Set(eligible.filter((row) => row.effective === latestDate).map((row) => row.cost))
  if (latestValues.size !== 1) return null
  const cost = [...latestValues][0]
  if (matches.some((row) => row.effective > from && row.effective <= to && row.cost !== cost)) return null
  return cost ?? null
}

function calcFoodCost(
  quantities: Map<string, Record<ChannelName, number | null>>,
  displayNames: Map<string, string>,
  costs: ReturnType<typeof foodCostRows>,
  outlet: string,
  from: string,
  to: string,
  available: Record<ChannelName, boolean>,
): Record<ChannelName, number | null> {
  const totals: Record<ChannelName, number | null> = { orderloop: 0, zomato: 0, swiggy: 0 }
  for (const channel of channelNames) {
    if (!available[channel]) {
      totals[channel] = null
      continue
    }
    for (const [key, values] of quantities) {
      const quantity = values[channel]
      if (quantity === null) {
        totals[channel] = null
        break
      }
      if (quantity === 0) continue
      const cost = costForItem(costs, outlet, displayNames.get(key) ?? key, from, to)
      if (cost === null) {
        totals[channel] = null
        break
      }
      totals[channel] = (totals[channel] ?? 0) + Math.round(cost * quantity)
    }
  }
  return totals
}

function itemReportForDate(reports: ParsedReport[], outlet: string, date: string): ParsedReport | undefined {
  return reports.filter((report) =>
    report.reportType === 'orderloop-channels' &&
    normalized(report.outlet) === normalized(outlet) &&
    report.periodStart === date &&
    report.periodEnd === date,
  ).at(-1)
}

function rangeItemReports(
  reports: ParsedReport[],
  outlet: string,
  range: DateRange,
): { reports: ParsedReport[]; complete: boolean } {
  if (!range.from || !range.to) return { reports: [], complete: false }
  const outletReports = reports.filter((report) =>
    report.reportType === 'orderloop-channels' && normalized(report.outlet) === normalized(outlet),
  )
  const fullRangeReport = outletReports.filter((report) =>
    report.periodStart === range.from && report.periodEnd === range.to,
  ).at(-1)
  if (fullRangeReport) return { reports: [fullRangeReport], complete: true }
  const dates = daySequence(range.from, range.to)
  const perDayReports = dates.map((date) => itemReportForDate(outletReports, outlet, date))
  return {
    reports: perDayReports.filter((report): report is ParsedReport => Boolean(report)),
    complete: perDayReports.every(Boolean),
  }
}

function selectedQuantitySummary(
  reports: ParsedReport[],
  outlets: string[],
  range: DateRange,
  costs: ReturnType<typeof foodCostRows>,
): QuantitySummary {
  const combined = new Map<string, Record<ChannelName, number | null>>()
  const displayNames = new Map<string, string>()
  const completeByChannel: Record<ChannelName, boolean> = { orderloop: true, zomato: true, swiggy: true }
  const missing = new Set<string>()
  let selectionComplete = Boolean(range.from && range.to && outlets.length)
  const rangeCostByChannel: Record<ChannelName, number | null> = { orderloop: 0, zomato: 0, swiggy: 0 }

  for (const outlet of outlets) {
    const selected = rangeItemReports(reports, outlet, range)
    if (!selected.complete) {
      selectionComplete = false
      missing.add(`${outlet}: daily/by-channel item quantities`)
    }
    for (const report of selected.reports) {
      const parsed = reportQuantities(report)
      for (const channel of channelNames) {
        if (!parsed.available[channel]) {
          completeByChannel[channel] = false
          missing.add(`${channel}: quantity column unavailable`)
        }
      }
      for (const [key, values] of parsed.quantities) {
        for (const channel of channelNames) {
          if (values[channel] === null) {
            completeByChannel[channel] = false
            missing.add(`${outlet}: ${channel} quantities invalid or missing`)
          }
        }
        if (!displayNames.has(key)) displayNames.set(key, report.rows.find((row) => normalized(row.reference) === key)?.reference ?? key)
        const current = combined.get(key) ?? { orderloop: 0, zomato: 0, swiggy: 0 }
        for (const channel of channelNames) {
          current[channel] = current[channel] === null || values[channel] === null
            ? null
            : current[channel]! + values[channel]!
        }
        combined.set(key, current)
      }
      if (selected.complete) {
        const from = report.periodStart ?? range.from!
        const to = report.periodEnd ?? range.to!
        const outletQuantities = parsed.quantities
        const outletNames = new Map([...outletQuantities.keys()].map((key) => [
          key,
          report.rows.find((row) => normalized(row.reference) === key)?.reference ?? key,
        ]))
        const reportCost = calcFoodCost(outletQuantities, outletNames, costs, outlet, from, to, parsed.available)
        for (const channel of channelNames) {
          if (reportCost[channel] === null) {
            rangeCostByChannel[channel] = null
            completeByChannel[channel] = false
            missing.add(`${outlet}: ${channel} food cost`)
          } else if (rangeCostByChannel[channel] !== null) {
            rangeCostByChannel[channel] = (rangeCostByChannel[channel] ?? 0) + reportCost[channel]!
          }
        }
      }
    }
  }

  const items = [...combined.entries()].map(([key, values]) => ({
    item: displayNames.get(key) ?? key,
    values,
  }))
  const complete = selectionComplete && channelNames.every((channel) => completeByChannel[channel])
  if (!selectionComplete) {
    for (const channel of channelNames) rangeCostByChannel[channel] = null
  }
  for (const channel of channelNames) {
    if (!completeByChannel[channel]) rangeCostByChannel[channel] = null
  }
  return {
    quantities: items.map(({ item, values }) => ({ item, values })),
    foodCostPaise: rangeCostByChannel,
    complete,
    missing: [...missing],
  }
}

function asPublicChannel(channel: MutableChannel, covered: boolean): DashboardChannelAmounts {
  return {
    netPayoutPaise: covered && channel.payoutKnown ? channel.payout : null,
    subtotalPaise: covered && channel.subtotalKnown ? channel.subtotal : null,
    netOrderValuePaise: covered && channel.netOrderKnown ? channel.netOrderValue : null,
    payoutProvisional: channel.payoutProvisional,
  }
}

function sumComplete(values: Array<number | null>): number | null {
  return values.length === 0 || values.some((value) => value === null)
    ? null
    : values.reduce<number>((sum, value) => sum + (value ?? 0), 0)
}

export function buildDashboardData(input: {
  imports: ParsedReport[]
  manualFoodCosts: ManualFoodCost[]
  dailyExpenses: DailyExpense[]
  monthlyExpenses: MonthlyExpense[]
  cashState: CashInwardState
  dateRange: DateRange
  outlet: string
}): DashboardData {
  const { imports, manualFoodCosts, dailyExpenses, monthlyExpenses, cashState, dateRange, outlet: selectedOutlet } = input
  const relevantImports = imports.filter((report) =>
    ['orderloop-register', 'zomato-settlement', 'swiggy-settlement', 'payment-mode-summary', 'cash-movements']
      .includes(report.reportType),
  )
  const outletNames = [...new Set([
    ...relevantImports.flatMap((report) => [report.outlet, ...report.rows.map((row) => row.outlet)]),
    ...dailyExpenses.map((expense) => expense.outlet),
    ...monthlyExpenses.map((expense) => expense.outlet),
    ...Object.keys(cashState.values).map((key) => key.slice(key.indexOf('|') + 1)),
    ...(selectedOutlet === 'All outlets' ? [] : [selectedOutlet]),
  ].filter(Boolean))]
  const selectedOutlets = selectedOutlet === 'All outlets'
    ? outletNames
    : outletNames.filter((name) => normalized(name) === normalized(selectedOutlet))
  const dates = dateList(relevantImports, dateRange)
  const buckets = new Map<string, MutableDay>()
  for (const date of dates) {
    for (const outlet of selectedOutlets) buckets.set(keyFor(date, outlet), emptyDay(date, outlet))
  }

  const getDay = (date: string, outlet: string) => {
    if (!isWithinDateRange(date, dateRange) ||
      (selectedOutlet !== 'All outlets' && normalized(outlet) !== normalized(selectedOutlet))) return null
    const key = keyFor(date, outlet)
    const day = buckets.get(key) ?? emptyDay(date, outlet)
    buckets.set(key, day)
    return day
  }

  for (const report of imports) {
    if (report.reportType === 'orderloop-register') {
      forReportPeriod(report, (date, outlet) => {
        const day = getDay(date, outlet)
        if (day) day.channels.orderloop.covered = true
      })
      for (const row of report.rows) {
        if (!row.date || channelFromRegister(row.channel) !== 'direct') continue
        const day = getDay(row.date, row.outlet || report.outlet)
        if (!day) continue
        day.channels.orderloop.covered = true
        addAmount(day, 'orderloop', 'payout', row.amountPaise)
        addAmount(day, 'orderloop', 'subtotal', row.amountPaise)
        addAmount(day, 'orderloop', 'netOrderValue', row.salesPaise)
      }
    } else if (report.reportType === 'zomato-settlement' || report.reportType === 'swiggy-settlement') {
      forReportPeriod(report, (date, outlet) => {
        const day = getDay(date, outlet)
        if (day) day.channels[report.reportType === 'zomato-settlement' ? 'zomato' : 'swiggy'].covered = true
      })
      addPlatformReport(report, report.reportType === 'zomato-settlement' ? 'zomato' : 'swiggy', buckets)
    } else if (report.reportType === 'payment-mode-summary') {
      for (const row of report.rows) {
        if (!row.date || !row.outlet) continue
        const day = getDay(row.date, row.outlet)
        if (!day) continue
        day.cashCovered = true
        day.cashSalesPaise = parseCash(row)
      }
    } else if (report.reportType === 'cash-movements') {
      forReportPeriod(report, (date, outlet) => {
        const day = getDay(date, outlet)
        if (day) day.hasCashExpenseCoverage = true
      })
      for (const row of report.rows) {
        if (!row.date || row.channel.trim().toLowerCase() !== 'expense') continue
        const day = getDay(row.date, row.outlet || report.outlet)
        if (day) day.cashExpensePaise += row.amountPaise ?? 0
      }
    }
  }

  for (const expense of dailyExpenses) {
    const day = getDay(expense.date, expense.outlet)
    if (!day) continue
    day.manualDailyExpensePaise += expense.amountPaise
    day.hasManualDailyExpense = true
  }
  for (const expense of monthlyExpenses) {
    const totalDays = daysInMonth(expense.month)
    const remainder = expense.amountPaise % totalDays
    for (const date of dates) {
      if (date.slice(0, 7) !== expense.month.slice(0, 7)) continue
      const day = getDay(date, expense.outlet)
      if (!day) continue
      const dayOfMonth = Number(date.slice(8, 10))
      day.fixedExpensePaise += Math.floor(expense.amountPaise / totalDays) + (dayOfMonth <= remainder ? 1 : 0)
      day.hasMonthlyExpense = true
    }
  }
  for (const day of buckets.values()) {
    const key = keyFor(day.date, day.outlet)
    day.cashInwardPaise = cashState.values[key] ?? null
  }

  const costs = foodCostRows(imports, manualFoodCosts)
  const saleOutlets = [...new Set(imports.filter((report) =>
    ['orderloop-register', 'zomato-settlement', 'swiggy-settlement'].includes(report.reportType),
  ).flatMap((report) => reportOutletNames(report)))].filter((name) =>
    selectedOutlet === 'All outlets' || normalized(name) === normalized(selectedOutlet),
  )
  const rangeItems = selectedQuantitySummary(imports, saleOutlets, dateRange, costs)
  const dayItems = new Map<string, QuantitySummary>()
  for (const day of buckets.values()) {
    const report = itemReportForDate(imports, day.outlet, day.date)
    if (!report) continue
    const parsed = reportQuantities(report)
    const displayNames = new Map([...parsed.quantities.keys()].map((key) => [
      key,
      report.rows.find((row) => normalized(row.reference) === key)?.reference ?? key,
    ]))
    const foodCostPaise = calcFoodCost(parsed.quantities, displayNames, costs, day.outlet, day.date, day.date, parsed.available)
    dayItems.set(keyFor(day.date, day.outlet), {
      quantities: [...parsed.quantities.entries()].map(([key, values]) => ({
        item: displayNames.get(key) ?? key,
        values,
      })),
      foodCostPaise,
      complete: channelNames.every((channel) =>
        parsed.available[channel] && foodCostPaise[channel] !== null,
      ),
      missing: channelNames.filter((channel) => !parsed.available[channel] || foodCostPaise[channel] === null)
        .map((channel) => `${channel} item quantities/food costs`),
    })
  }

  const rows: DashboardDay[] = [...buckets.values()]
    .sort((a, b) => a.date.localeCompare(b.date) || a.outlet.localeCompare(b.outlet))
    .map((day) => {
      const channels = Object.fromEntries(channelNames.map((channel) => [
        channel,
        asPublicChannel(day.channels[channel], day.channels[channel].covered),
      ])) as Record<ChannelName, DashboardChannelAmounts>
      const itemData = dayItems.get(keyFor(day.date, day.outlet))
      const channelFoodCostPaise = itemData?.foodCostPaise ??
        { orderloop: null, zomato: null, swiggy: null }
      const foodCostPaise = sumComplete(channelNames.map((channel) => channelFoodCostPaise[channel]))
      const dailyExpensesPaise = day.hasCashExpenseCoverage || day.hasManualDailyExpense
        ? day.cashExpensePaise + day.manualDailyExpensePaise
        : null
      const monthlyExpensesPaise = day.hasMonthlyExpense ? day.fixedExpensePaise : null
      const expensesPaise = dailyExpensesPaise !== null && monthlyExpensesPaise !== null
        ? dailyExpensesPaise + monthlyExpensesPaise
        : null
      const channelPayout = channelNames.map((channel) => channels[channel].netPayoutPaise)
      const netPayoutPaise = sumComplete(channelPayout)
      const afterFoodCostPaise = netPayoutPaise !== null && foodCostPaise !== null
        ? netPayoutPaise - foodCostPaise
        : null
      const afterExpensesPaise = afterFoodCostPaise !== null && expensesPaise !== null
        ? afterFoodCostPaise - expensesPaise
        : null
      const tallyShortExcessPaise = day.cashInwardPaise !== null &&
        day.cashSalesPaise !== null && day.hasCashExpenseCoverage
        ? cashShortExcessPaise(day.cashInwardPaise, day.cashSalesPaise, day.cashExpensePaise)
        : null
      const pending = [...day.pending]
      for (const channel of channelNames) {
        if (!day.channels[channel].covered) pending.push(`${channel} report missing`)
        else if (channels[channel].netPayoutPaise === null) pending.push(`${channel} payout needs report data`)
      }
      if (foodCostPaise === null) pending.push(...(itemData?.missing ?? ['daily item quantities/food-cost mapping']))
      if (expensesPaise === null) pending.push('daily expense report or monthly fixed expenses missing')
      if (day.cashInwardPaise === null) pending.push('cash inward missing')
      if (tallyShortExcessPaise === null) pending.push('payment-mode or cash-expense data missing for tally')
      return {
        date: day.date,
        outlet: day.outlet,
        channels,
        foodCostPaise,
        channelFoodCostPaise,
        dailyExpensesPaise,
        monthlyExpensesPaise,
        expensesPaise,
        cashInwardPaise: day.cashInwardPaise,
        tallyShortExcessPaise,
        afterFoodCostPaise,
        afterExpensesPaise,
        pending: [...new Set(pending)],
      }
    })

  const channelTotals = Object.fromEntries(channelNames.map((channel) => {
    const entries = rows.map((row) => row.channels[channel])
    return [channel, {
      netPayoutPaise: sumComplete(entries.map((entry) => entry.netPayoutPaise)),
      subtotalPaise: sumComplete(entries.map((entry) => entry.subtotalPaise)),
      netOrderValuePaise: sumComplete(entries.map((entry) => entry.netOrderValuePaise)),
      payoutProvisional: entries.some((entry) => entry.payoutProvisional),
    }]
  })) as Record<ChannelName, DashboardChannelAmounts>
  const netPayoutPaise = sumComplete(channelNames.map((channel) => channelTotals[channel].netPayoutPaise))
  const dailyFoodCost = sumComplete(rows.map((row) => row.foodCostPaise))
  const channelFoodCostPaise = Object.fromEntries(channelNames.map((channel) => [
    channel,
    sumComplete(rows.map((row) => row.channelFoodCostPaise[channel])) ?? rangeItems.foodCostPaise[channel],
  ])) as Record<ChannelName, number | null>
  const foodCostPaise = dailyFoodCost ?? sumComplete(channelNames.map((channel) => channelFoodCostPaise[channel]))
  const expensesPaise = sumComplete(rows.map((row) => row.expensesPaise))
  const cashInwardPaise = sumComplete(rows.map((row) => row.cashInwardPaise))
  const tallyShortExcessPaise = sumComplete(rows.map((row) => row.tallyShortExcessPaise))
  const afterFoodCostPaise = netPayoutPaise !== null && foodCostPaise !== null
    ? netPayoutPaise - foodCostPaise
    : null
  const afterExpensesPaise = afterFoodCostPaise !== null && expensesPaise !== null
    ? afterFoodCostPaise - expensesPaise
    : null

  const topItems = rangeItems.quantities.map(({ item, values }) => ({
    item,
    orderloopQty: values.orderloop,
    zomatoQty: values.zomato,
    swiggyQty: values.swiggy,
    totalQty: values.orderloop === null || values.zomato === null || values.swiggy === null
      ? null
      : values.orderloop + values.zomato + values.swiggy,
  })).sort((a, b) => {
    if (a.totalQty === null) return 1
    if (b.totalQty === null) return -1
    return b.totalQty - a.totalQty || a.item.localeCompare(b.item)
  }).slice(0, 10)

  return {
    rows,
    totals: {
      channels: channelTotals,
      netPayoutPaise,
      foodCostPaise,
      channelFoodCostPaise,
      expensesPaise,
      cashInwardPaise,
      tallyShortExcessPaise,
      afterFoodCostPaise,
      afterExpensesPaise,
    },
    topItems,
    topItemsComplete: rangeItems.complete,
    topItemsMissing: rangeItems.missing,
    swiggyAdsPending: rows.some((row) => row.channels.swiggy.payoutProvisional),
    hasToingOrders: imports.some((report) => report.reportType === 'swiggy-settlement' &&
      report.rows.some((row) => row.channel.trim().toLowerCase() === 'toing' &&
        row.date !== null && isWithinDateRange(row.date, dateRange) &&
        (selectedOutlet === 'All outlets' ||
          normalized(row.outlet || report.outlet) === normalized(selectedOutlet)))),
  }
}

function parseCash(row: ImportedRow): number | null {
  const value = amountField(row, 'POS (Cash)')
  if (!value) return null
  const cleaned = value.replace(/[₹,\s]/g, '')
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null
  const paise = Math.round(Number(cleaned) * 100)
  return Number.isSafeInteger(paise) ? paise : null
}
