import ExcelJS from 'exceljs'

export type ReportType =
  | 'orderloop-register'
  | 'orderloop-items'
  | 'orderloop-channels'
  | 'cash-movements'
  | 'food-cost-template'
  | 'payment-mode-summary'
  | 'zomato-settlement'
  | 'swiggy-settlement'

export type ImportedRow = {
  date: string | null
  outlet: string
  channel: string
  reference: string
  status: string
  salesPaise: number | null
  payoutPaise: number | null
  gstPaise: number | null
  amountPaise: number | null
  details: string
  fields: string[]
}

export type ParsedReport = {
  hash: string
  fileName: string
  reportType: ReportType
  outlet: string
  restaurantId?: string | null
  periodStart: string | null
  periodEnd: string | null
  columns: string[]
  rows: ImportedRow[]
  warnings: string[]
  zomatoSummary?: ZomatoSettlementSummary
  swiggyAdsPaise?: number | null
}

export type ZomatoSettlementSummary = {
  subtotalPaise: number
  netOrderValuePaise: number
  netPayoutPaise: number
}

export type OutletPlatformMapping = {
  outlet: string
  orderloopId: string | null
  zomatoResId: string | null
  swiggyRid: string | null
}

type SheetTable = { sheet: ExcelJS.Worksheet; headerRow: number; headers: string[] }

function cellText(value: ExcelJS.CellValue | undefined): string {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'object') {
    if ('result' in value) return cellText(value.result)
    if ('richText' in value && Array.isArray(value.richText)) {
      return value.richText.map((run) => run.text).join('').trim()
    }
    if ('text' in value && typeof value.text === 'string') return value.text.trim()
  }
  return String(value).trim()
}

function normalized(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

function headerMatches(value: string, label: string): boolean {
  const actual = normalized(value)
  const expected = normalized(label)
  return actual === expected || actual.startsWith(`${expected} `)
}

function findTable(
  workbook: ExcelJS.Workbook,
  sheetLabel: string,
  requiredHeaders: string[],
): SheetTable | null {
  const wantedSheet = normalized(sheetLabel)
  for (const sheet of workbook.worksheets) {
    if (!normalized(sheet.name).includes(wantedSheet)) continue
    for (let rowNumber = 1; rowNumber <= Math.min(sheet.rowCount, 100); rowNumber += 1) {
      const row = sheet.getRow(rowNumber)
      const headers = Array.from({ length: row.cellCount }, (_, index) =>
        cellText(row.getCell(index + 1).value),
      )
      if (requiredHeaders.every((header) => headers.some((label) => headerMatches(label, header)))) {
        return { sheet, headerRow: rowNumber, headers }
      }
    }
  }
  return null
}

function column(headers: string[], label: string): number {
  const index = headers.findIndex((header) => headerMatches(header, label))
  return index < 0 ? -1 : index + 1
}

function valueAt(row: ExcelJS.Row, headers: string[], label: string): string {
  const index = column(headers, label)
  return index < 0 ? '' : cellText(row.getCell(index).value)
}

export function parseMoneyToPaise(input: string): number | null {
  const cleaned = input.replace(/[₹,\s]/g, '').replace(/[^\d.-]/g, '')
  if (!cleaned || cleaned === '-' || cleaned === '.') return null
  const match = cleaned.match(/^(-?)(\d+)(?:\.(\d+))?$/)
  if (!match) return null
  const sign = match[1] === '-' ? -1n : 1n
  const whole = BigInt(match[2])
  const fraction = (match[3] ?? '').padEnd(3, '0')
  const firstTwo = BigInt(fraction.slice(0, 2))
  const rounded = firstTwo + (Number(fraction[2] ?? '0') >= 5 ? 1n : 0n)
  const paise = sign * (whole * 100n + rounded)
  const result = Number(paise)
  return Number.isSafeInteger(result) ? result : null
}

function yearInFilename(fileName: string): number | null {
  return Number(fileName.match(/(20\d{2})/)?.[1]) || null
}

function monthNumber(value: string): number | null {
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
  const found = months.findIndex((month) => value.toLowerCase().startsWith(month))
  return found < 0 ? null : found + 1
}

function parseDate(value: string, fileName: string): string | null {
  if (!value) return null
  const iso = value.match(/(20\d{2})-(\d{1,2})-(\d{1,2})/)
  if (iso) return validDate(Number(iso[1]), Number(iso[2]), Number(iso[3]))

  const slashDate = value.match(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/)
  if (slashDate) return validDate(Number(slashDate[3]), Number(slashDate[2]), Number(slashDate[1]))

  const namedDate = value.match(/\b(\d{1,2})[ -]([A-Za-z]{3,})[ ,.-]+(20\d{2})\b/)
  if (namedDate) {
    const month = monthNumber(namedDate[2])
    if (month) return validDate(Number(namedDate[3]), month, Number(namedDate[1]))
  }

  const excelSerial = Number(value)
  if (/^\d{5}(?:\.\d+)?$/.test(value) && Number.isFinite(excelSerial)) {
    const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(excelSerial) * 86_400_000)
    return date.toISOString().slice(0, 10)
  }

  const short = value.match(/(\d{1,2})\s+([A-Za-z]{3,})/)
  if (short) {
    const month = monthNumber(short[2])
    const year = yearInFilename(fileName)
    if (month && year) return validDate(year, month, Number(short[1]))
  }
  const monthFirst = value.match(/([A-Za-z]{3,})\s+(\d{1,2})[,\s]+(20\d{2})/)
  if (monthFirst) {
    const month = monthNumber(monthFirst[1])
    if (month) return validDate(Number(monthFirst[3]), month, Number(monthFirst[2]))
  }
  return null
}

function validDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function dateSpan(rows: ImportedRow[]): [string | null, string | null] {
  const dates = rows.map((row) => row.date).filter((date): date is string => Boolean(date)).sort()
  return [dates[0] ?? null, dates.at(-1) ?? null]
}

function overviewValue(workbook: ExcelJS.Workbook, label: string): string {
  for (const sheet of workbook.worksheets) {
    if (!normalized(sheet.name).includes('overview')) continue
    let found = ''
    sheet.eachRow((row) => {
      row.eachCell((cell, columnNumber) => {
        if (normalized(cellText(cell.value)) !== normalized(label)) return
        for (let nextColumn = columnNumber + 1; nextColumn <= row.cellCount; nextColumn += 1) {
          const value = cellText(row.getCell(nextColumn).value)
          if (value) {
            found = value
            return
          }
        }
      })
    })
    if (found) return found
  }
  return ''
}

function summaryValue(workbook: ExcelJS.Workbook, label: string): string {
  for (const sheet of workbook.worksheets) {
    if (!normalized(sheet.name).includes('summary')) continue
    let found = ''
    sheet.eachRow((row, rowNumber) => {
      row.eachCell((cell, columnNumber) => {
        if (normalized(cellText(cell.value)) !== normalized(label)) return
        for (let nextColumn = columnNumber + 1; nextColumn <= row.cellCount; nextColumn += 1) {
          const value = cellText(row.getCell(nextColumn).value)
          if (value) {
            found = value
            return
          }
        }
        const below = cellText(sheet.getRow(rowNumber + 1).getCell(columnNumber).value)
        if (below) found = below
      })
    })
    if (found) return found
  }
  return ''
}

function isRestaurantIdLabel(value: string): boolean {
  return ['restaurant id', 'res id', 'rest id', 'outlet id', 'store id', 'restaurant rid'].includes(normalized(value))
}

function inlineRestaurantId(value: string): string | null {
  const match = value.match(/^\s*(?:restaurant\s+id|res\.?\s*id|rest\.?\s*id|outlet\s+id|store\s+id|restaurant\s+rid)\s*[-:#]\s*([a-z0-9_-]+)\s*$/i)
  return match?.[1] ?? null
}

function isRestaurantIdValue(value: string): boolean {
  const id = value.trim()
  return id.length > 0 && /^[a-z0-9_-]+$/i.test(id)
}

function workbookRestaurantId(workbook: ExcelJS.Workbook): string | null {
  for (const sheet of workbook.worksheets) {
    for (let rowNumber = 1; rowNumber <= Math.min(sheet.rowCount, 100); rowNumber += 1) {
      const row = sheet.getRow(rowNumber)
      for (let columnNumber = 1; columnNumber <= row.cellCount; columnNumber += 1) {
        const label = cellText(row.getCell(columnNumber).value)
        const inlineId = inlineRestaurantId(label)
        if (inlineId) return inlineId
        if (!isRestaurantIdLabel(label)) continue
        const adjacent = cellText(row.getCell(columnNumber + 1).value)
        if (isRestaurantIdValue(adjacent)) return adjacent
        const below = cellText(sheet.getRow(rowNumber + 1).getCell(columnNumber).value)
        if (isRestaurantIdValue(below)) return below
      }
    }
  }
  return null
}

function swiggyOutletFromSummary(workbook: ExcelJS.Workbook): string {
  const summary = workbook.worksheets.find((sheet) => normalized(sheet.name).includes('summary'))
  if (!summary) return ''

  const values: string[] = []
  let restaurantIdRow = 0
  let restaurantIdColumn = 0
  summary.eachRow((row, rowNumber) => {
    row.eachCell((cell, columnNumber) => {
      const value = cellText(cell.value)
      const inlineId = inlineRestaurantId(value)
      if (inlineId || isRestaurantIdLabel(value)) {
        restaurantIdRow = rowNumber
        restaurantIdColumn = columnNumber
      }
      if (value) values.push(value)
    })
  })

  const knownOutlet = values.find((value) => {
    const canonical = canonicalOutletName(value, '')
    return canonical === 'Prahladnagar' || canonical === 'Bodakdev'
  })
  if (knownOutlet) return knownOutlet

  if (restaurantIdRow) {
    const precedingValues: string[] = []
    for (let rowNumber = restaurantIdRow - 1; rowNumber >= Math.max(1, restaurantIdRow - 5); rowNumber -= 1) {
      const value = cellText(summary.getRow(rowNumber).getCell(restaurantIdColumn).value)
      if (value) precedingValues.push(value)
    }
    return precedingValues[1] ?? precedingValues[0] ?? ''
  }
  return ''
}

function swiggyAdsInvestmentFromSummary(workbook: ExcelJS.Workbook): number | null {
  for (const sheet of workbook.worksheets) {
    if (!normalized(sheet.name).includes('growth investments')) continue
    for (let rowNumber = 1; rowNumber <= sheet.rowCount; rowNumber += 1) {
      const row = sheet.getRow(rowNumber)
      for (let columnNumber = 1; columnNumber <= row.cellCount; columnNumber += 1) {
        if (normalized(cellText(row.getCell(columnNumber).value)) !== 'total ads investments') continue
        for (let headerRowNumber = rowNumber - 1; headerRowNumber >= Math.max(1, rowNumber - 10); headerRowNumber -= 1) {
          const headers = sheet.getRow(headerRowNumber)
          for (let headerColumn = 1; headerColumn <= headers.cellCount; headerColumn += 1) {
            if (normalized(cellText(headers.getCell(headerColumn).value)) === 'total amount') {
              return parseMoneyToPaise(cellText(row.getCell(headerColumn).value))
            }
          }
        }
      }
    }
  }
  return null
}

function swiggyAdsAmount(workbook: ExcelJS.Workbook): number | null {
  const table = findTable(workbook, 'Payout Breakup', ['Particulars', 'Total'])
  const adsRow = table && nonEmptyDataRows(table).find((row) =>
    normalized(valueAt(row, table.headers, 'Particulars')).includes('growth investment in ads'),
  )
  const breakupAmount = adsRow ? parseMoneyToPaise(valueAt(adsRow, table!.headers, 'Total')) : null
  const summaryAmount = swiggyAdsInvestmentFromSummary(workbook)
  if (summaryAmount !== null && summaryAmount > 0) return summaryAmount
  return breakupAmount ?? summaryAmount
}

function swiggyAdsWarning(workbook: ExcelJS.Workbook): string {
  const amount = swiggyAdsAmount(workbook)
  if (amount === null) {
    return 'No Growth Investment in Ads amount was found. Order-level payouts are kept as reported; upload Ads data later to reconcile it.'
  }
  if (amount === 0) return 'The report lists ₹0.00 for Growth Investment in Ads; no Ads adjustment is applied.'
  return `The report lists ₹${(amount / 100).toFixed(2)} for Growth Investment in Ads separately; it is not included in the order-level payout values.`
}

function zomatoAdjustmentTotal(workbook: ExcelJS.Workbook, label: string): number {
  const sheet = workbook.worksheets.find((worksheet) =>
    normalized(worksheet.name).includes('addition deductions details'),
  )
  if (!sheet) return 0

  let amountColumn = 0
  for (let rowNumber = 1; rowNumber <= sheet.rowCount; rowNumber += 1) {
    const row = sheet.getRow(rowNumber)
    const values = Array.from({ length: row.cellCount }, (_, index) =>
      normalized(cellText(row.getCell(index + 1).value)),
    )
    if (values.includes('total amount')) amountColumn = values.indexOf('total amount') + 1

    const isTargetTotal = values.includes(normalized(label))
    if (isTargetTotal && amountColumn) {
      return parseMoneyToPaise(cellText(row.getCell(amountColumn).value)) ?? 0
    }
  }
  return 0
}

function moneyToMilliRupees(input: string): bigint | null {
  const cleaned = input.replace(/[₹,\s]/g, '').replace(/[^\d.-]/g, '')
  const match = cleaned.match(/^(-?)(\d+)(?:\.(\d+))?$/)
  if (!match) return null
  const fractional = match[3] ?? ''
  let mills = BigInt(fractional.slice(0, 3).padEnd(3, '0'))
  if (Number(fractional[3] ?? '0') >= 5) mills += 1n
  const rupeesInMills = BigInt(match[2]) * 1000n + mills
  return match[1] === '-' ? -rupeesInMills : rupeesInMills
}

function milliRupeesToPaise(value: bigint): number | null {
  const absolute = value < 0n ? -value : value
  const roundedPaise = (absolute + 5n) / 10n
  const paise = value < 0n ? -roundedPaise : roundedPaise
  const result = Number(paise)
  return Number.isSafeInteger(result) ? result : null
}

export function sumImportedFieldPaise(
  rows: ImportedRow[],
  label: string,
  fallback: (row: ImportedRow) => number | null,
): number | null {
  let sum = 0n
  for (const row of rows) {
    const raw = storedField(row.fields, label)
    if (raw) {
      const mills = moneyToMilliRupees(raw)
      if (mills === null) return null
      sum += mills
    } else {
      const paise = fallback(row)
      if (paise === null) return null
      sum += BigInt(paise) * 10n
    }
  }
  return milliRupeesToPaise(sum)
}

function zomatoSettlementSummary(workbook: ExcelJS.Workbook, rows: ImportedRow[]): ZomatoSettlementSummary | undefined {
  const deliveredRows = rows.filter((row) => row.status.trim().toLowerCase() === 'delivered')
  const hasAdjustmentsSheet = workbook.worksheets.some((worksheet) =>
    normalized(worksheet.name).includes('addition deductions details'),
  )
  if (!deliveredRows.length || deliveredRows.some((row) =>
    row.salesPaise === null || row.amountPaise === null || row.payoutPaise === null,
  ) || !hasAdjustmentsSheet) return undefined

  const subtotalPaise = sumImportedFieldPaise(deliveredRows, 'Subtotal (items total)', (row) => row.amountPaise)
  const netOrderValuePaise = sumImportedFieldPaise(deliveredRows, 'Net order value', (row) => row.salesPaise)
  const orderLevelPayoutPaise = sumImportedFieldPaise(deliveredRows, 'Order level Payout', (row) => row.payoutPaise)
  if (subtotalPaise === null || netOrderValuePaise === null || orderLevelPayoutPaise === null) return undefined
  const additionsPaise = zomatoAdjustmentTotal(workbook, 'Total Additions')
  const adsPaise = zomatoAdjustmentTotal(workbook, 'Total Ads & miscellaneous services')
  const hyperpurePaise = zomatoAdjustmentTotal(workbook, 'Total Hyperpure')
  const previousAdjustmentsPaise = zomatoAdjustmentTotal(workbook, 'Total adjustments from previous weeks')
  const otherDeductionsPaise = zomatoAdjustmentTotal(workbook, 'Total deductions')

  return {
    subtotalPaise,
    netOrderValuePaise,
    netPayoutPaise: orderLevelPayoutPaise + additionsPaise - adsPaise -
      hyperpurePaise - previousAdjustmentsPaise - otherDeductionsPaise,
  }
}

function makeRow(
  fileName: string,
  row: ExcelJS.Row,
  headers: string[],
  fields: {
    date?: string
    outlet?: string
    channel?: string
    reference?: string
    status?: string
    sales?: string
    payout?: string
    gst?: string
    amount?: string
    details?: string
  },
): ImportedRow {
  const read = (label?: string) => label ? valueAt(row, headers, label) : ''
  return {
    date: parseDate(read(fields.date), fileName),
    outlet: read(fields.outlet),
    channel: read(fields.channel),
    reference: read(fields.reference),
    status: read(fields.status),
    salesPaise: parseMoneyToPaise(read(fields.sales)),
    payoutPaise: parseMoneyToPaise(read(fields.payout)),
    gstPaise: parseMoneyToPaise(read(fields.gst)),
    amountPaise: parseMoneyToPaise(read(fields.amount)),
    details: read(fields.details),
    fields: headers.map((header, index) => {
      const value = cellText(row.getCell(index + 1).value)
      return value ? `${header}: ${value}` : ''
    }).filter(Boolean),
  }
}

function report(
  file: File,
  hash: string,
  reportType: ReportType,
  table: SheetTable,
  rows: ImportedRow[],
  outlet: string,
  warnings: string[] = [],
  workbookRestaurantId: string | null = null,
): ParsedReport {
  const [rowStart, rowEnd] = dateSpan(rows)
  const filenameDates = [...file.name.matchAll(/(20\d{2})-(\d{1,2})-(\d{1,2})/g)]
    .map((match) => validDate(Number(match[1]), Number(match[2]), Number(match[3])))
    .filter((date): date is string => Boolean(date))
    .sort()
  const periodStart = rowStart ?? filenameDates[0] ?? null
  const periodEnd = rowEnd ?? filenameDates.at(-1) ?? periodStart
  const outletName = outlet || rows.find((row) => row.outlet)?.outlet || ''
  const canonicalOutlet = canonicalOutletName(outletName, file.name)
  const mappedRows = rows.map((row) => ({
    ...row,
    outlet: canonicalOutlet === 'Unknown outlet' ? row.outlet : canonicalOutlet,
  }))
  const restaurantId = restaurantIdFromRows(mappedRows) ?? workbookRestaurantId
  return {
    hash,
    fileName: file.name,
    reportType,
    outlet: canonicalOutlet,
    restaurantId,
    periodStart,
    periodEnd,
    columns: table.headers.filter(Boolean),
    rows: mappedRows,
    warnings,
  }
}

function nonEmptyDataRows(table: SheetTable): ExcelJS.Row[] {
  const rows: ExcelJS.Row[] = []
  table.sheet.eachRow((row, rowNumber) => {
    if (rowNumber > table.headerRow) rows.push(row)
  })
  return rows
}

function orderLevelColumns(workbook: ExcelJS.Workbook): string[] {
  const sheet = workbook.worksheets.find((worksheet) => normalized(worksheet.name).includes('order level'))
  if (!sheet) return []

  const knownLabels = ['Order ID', 'Order Date', 'Net order value', 'Item Total', 'Net Bill Value']
  let bestHeaders: string[] = []
  let bestScore = 0
  for (let rowNumber = 1; rowNumber <= Math.min(sheet.rowCount, 100); rowNumber += 1) {
    const headers = Array.from({ length: sheet.getRow(rowNumber).cellCount }, (_, index) =>
      cellText(sheet.getRow(rowNumber).getCell(index + 1).value),
    ).filter(Boolean)
    const score = headers.filter((header) => knownLabels.some((label) => headerMatches(header, label))).length
    if (score > bestScore) {
      bestHeaders = headers
      bestScore = score
    }
  }
  return bestHeaders
}

export async function parseReport(file: File, hash: string): Promise<ParsedReport> {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await file.arrayBuffer())
  const warnings: string[] = []
  const overviewOutlet = overviewValue(workbook, 'Outlet(s)')
  const restaurantId = workbookRestaurantId(workbook)

  const paymentModeTable = findTable(workbook, 'Payment Mode Breakdown', [
    'Outlet', 'Date', 'POS (Card)', 'POS (Cash)', 'POS (UPI)',
    'Mobile App (Online)', 'Swiggy', 'Toing', 'Zomato', 'Total',
  ])
  if (paymentModeTable) {
    const rows = nonEmptyDataRows(paymentModeTable)
      .filter((row) => {
        const outlet = valueAt(row, paymentModeTable.headers, 'Outlet')
        return outlet && normalized(outlet) !== 'all outlets' &&
          parseMoneyToPaise(valueAt(row, paymentModeTable.headers, 'Total')) !== null
      })
      .map((row) => makeRow(file.name, row, paymentModeTable.headers, {
        date: 'Date', outlet: 'Outlet', channel: 'Payment Mode Summary',
        reference: 'Outlet', sales: 'Total', amount: 'Total',
      }))
    return report(file, hash, 'payment-mode-summary', paymentModeTable, rows, overviewOutlet, [], restaurantId)
  }

  const register = findTable(workbook, 'Bill Register', ['Bill #', 'Time', 'Outlet', 'Channel', 'Total'])
  if (register) {
    const rows = nonEmptyDataRows(register)
      .filter((row) => valueAt(row, register.headers, 'Bill #') && parseMoneyToPaise(valueAt(row, register.headers, 'Total')) !== null)
      .map((row) => makeRow(file.name, row, register.headers, {
        date: 'Time', outlet: 'Outlet', channel: 'Channel', reference: 'Bill #',
        status: 'Status', sales: 'Taxable value', gst: 'Tax', amount: 'Total',
        details: 'Payment',
      }))
    if (rows.some((row) => !row.date)) warnings.push('Some bill dates could not be determined from the file name and report cells.')
    return report(file, hash, 'orderloop-register', register, rows, '', warnings, restaurantId)
  }

  const itemTable = findTable(workbook, 'Item Sales Detail', ['Item', 'Qty', 'Gross', 'Net'])
  if (itemTable) {
    const rows = nonEmptyDataRows(itemTable)
      .filter((row) => valueAt(row, itemTable.headers, 'Item') && valueAt(row, itemTable.headers, 'Item').toLowerCase() !== 'all items')
      .map((row) => makeRow(file.name, row, itemTable.headers, {
        reference: 'Item', details: 'Variant', amount: 'Gross', sales: 'Net',
      }))
    return report(file, hash, 'orderloop-items', itemTable, rows, overviewOutlet, [], restaurantId)
  }

  const channelTable = findTable(workbook, 'Item x Channel Quantity Matrix', ['Item', 'Total'])
  if (channelTable) {
    const rows = nonEmptyDataRows(channelTable)
      .filter((row) => valueAt(row, channelTable.headers, 'Item'))
      .map((row) => makeRow(file.name, row, channelTable.headers, {
        reference: 'Item', amount: 'Total',
      }))
    const platformTable = findTable(workbook, 'Item x Platform Quantity Matrix', ['Item', 'Total'])
    if (platformTable) {
      const byItem = new Map(rows.map((row) => [normalized(row.reference), row]))
      for (const platformRow of nonEmptyDataRows(platformTable)) {
        const item = valueAt(platformRow, platformTable.headers, 'Item')
        if (!item) continue
        const key = normalized(item)
        const channelRow = byItem.get(key)
        const platformFields = makeRow(file.name, platformRow, platformTable.headers, {
          reference: 'Item', amount: 'Total',
        })
        if (channelRow) {
          channelRow.fields.push(...platformFields.fields)
        } else {
          rows.push(platformFields)
          byItem.set(key, platformFields)
        }
      }
      const parsed = report(file, hash, 'orderloop-channels', channelTable, rows, overviewOutlet, [
        'This is a report-period aggregate; it has no per-day values and is not included in daily sales totals.',
      ], restaurantId)
      parsed.columns = [...new Set([...channelTable.headers, ...platformTable.headers].filter(Boolean))]
      return parsed
    }
    warnings.push('This is a report-period aggregate; it has no per-day values and is not included in daily sales totals.')
    return report(file, hash, 'orderloop-channels', channelTable, rows, overviewOutlet, warnings, restaurantId)
  }

  const cashTable = findTable(workbook, 'Cash Movements', ['Day', 'Time', 'Outlet', 'Type', 'Amount'])
  if (cashTable) {
    const rows = nonEmptyDataRows(cashTable)
      .filter((row) => valueAt(row, cashTable.headers, 'Type') && parseMoneyToPaise(valueAt(row, cashTable.headers, 'Amount')) !== null)
      .map((row) => makeRow(file.name, row, cashTable.headers, {
        date: 'Day', outlet: 'Outlet', channel: 'Type', reference: 'Detail',
        status: 'By', amount: 'Amount', details: 'Time',
      }))
    if (rows.some((row) => !row.date)) warnings.push('Some movement dates could not be determined from the file name and report cells.')
    return report(file, hash, 'cash-movements', cashTable, rows, '', warnings, restaurantId)
  }

  const foodCostTable = findFoodCostTable(workbook)
  if (foodCostTable) {
    const itemHeader = foodCostTable.headers.find((header) => {
      const label = normalized(header)
      return ['item', 'menu item', 'product', 'dish'].some((candidate) =>
        label === candidate || label.startsWith(`${candidate} `) || label.endsWith(` ${candidate}`),
      )
    })!
    const costHeader = foodCostTable.headers.find((header) => isFoodCostHeader(header))!
    const rows = nonEmptyDataRows(foodCostTable)
      .filter((row) => valueAt(row, foodCostTable.headers, itemHeader) &&
        parseMoneyToPaise(valueAt(row, foodCostTable.headers, costHeader)) !== null)
      .map((row) => makeRow(file.name, row, foodCostTable.headers, {
        date: findHeader(foodCostTable.headers, ['Effective Date', 'Effective From', 'Valid From', 'Start Date']),
        reference: itemHeader,
        details: findHeader(foodCostTable.headers, ['Variant', 'Size']),
        amount: costHeader,
      }))
    if (!rows.length) warnings.push('The Food Cost sheet has item and cost columns, but no rows with both values.')
    warnings.push('Food-cost template amounts are interpreted as rupees and shown in paise.')
    return report(file, hash, 'food-cost-template', foodCostTable, rows, overviewOutlet, [], restaurantId)
  }

  const zomatoTable = findTable(workbook, 'Order Level', ['Order ID', 'Order Date', 'Net order value'])
  if (zomatoTable) {
    const orderDate = findHeader(zomatoTable.headers, ['Order Date'])
    const outlet = findHeader(zomatoTable.headers, ['Res. name', 'Restaurant name', 'Outlet name'])
    const status = findHeader(zomatoTable.headers, ['Order status', 'Order Status'])
    const subtotal = findHeader(zomatoTable.headers, ['Subtotal (items total)', 'Subtotal (item total)', 'Item subtotal'])
    const payout = findHeader(zomatoTable.headers, ['Order level Payout'])
    const gst = findHeader(zomatoTable.headers, ['Total GST collected'])
    const rows = nonEmptyDataRows(zomatoTable)
      .filter((row) => valueAt(row, zomatoTable.headers, 'Order ID') && /^\d+$/.test(valueAt(row, zomatoTable.headers, 'Order ID')))
      .map((row) => makeRow(file.name, row, zomatoTable.headers, {
        date: orderDate, outlet, channel: findHeader(zomatoTable.headers, ['Order type']), reference: 'Order ID',
        status, sales: 'Net order value',
        payout, amount: subtotal, gst,
      }))
    if (rows.some((row) => !row.date)) warnings.push('Some order dates could not be determined.')
    if (!outlet) warnings.push('No restaurant-name column was found in Order Level; the outlet name is read from Summary or must be selected before saving.')
    if (!status) warnings.push('No order-status column was found; delivery/cancellation status is unavailable.')
    if (!subtotal) warnings.push('No subtotal (items total) column was found.')
    if (!payout) warnings.push('No Order level Payout column was found.')
    if (!gst) warnings.push('No Total GST collected column was found.')
    warnings.push('The supplied Zomato Summary contains #REF! values; this preview uses Order Level data instead.')
    const parsed = report(file, hash, 'zomato-settlement', zomatoTable, rows, outlet ? '' : summaryValue(workbook, 'Res Name'), warnings, restaurantId)
    parsed.zomatoSummary = zomatoSettlementSummary(workbook, rows)
    if (parsed.zomatoSummary) {
      warnings.push('Net payout includes report-level additions and deductions; those adjustments are not allocated to individual days.')
    } else {
      warnings.push('A report-period net payout could not be calculated because required delivered-order or adjustment details are missing.')
    }
    return parsed
  }

  const swiggyTable = findTable(workbook, 'Order Level', [
    'Order ID', 'Order Date', 'Order Status', 'Order Category',
    'Item Total', 'Total Customer Paid', 'Net Payout for Order',
  ])
  if (swiggyTable) {
    const rows = nonEmptyDataRows(swiggyTable)
      .filter((row) => valueAt(row, swiggyTable.headers, 'Order ID') && /^\d+$/.test(valueAt(row, swiggyTable.headers, 'Order ID')))
      .map((row) => makeRow(file.name, row, swiggyTable.headers, {
        date: 'Order Date', channel: 'Order Category', reference: 'Order ID',
        status: 'Order Status', sales: 'Item Total',
        payout: 'Net Payout for Order', amount: 'Total Customer Paid', gst: 'GST Collected',
      }))
    warnings.push('This settlement workbook contains Swiggy and Toing order categories; they remain distinct in the preview.')
    const swiggyAdsPaise = swiggyAdsAmount(workbook)
    warnings.push(swiggyAdsWarning(workbook))
    const parsed = report(file, hash, 'swiggy-settlement', swiggyTable, rows, swiggyOutletFromSummary(workbook), warnings, restaurantId)
    parsed.swiggyAdsPaise = swiggyAdsPaise
    return parsed
  }

  const sheetNames = workbook.worksheets.map((sheet) => sheet.name).join(', ') || 'none'
  const detectedHeaders = orderLevelColumns(workbook)
  const orderLevelHint = detectedHeaders.length
    ? ` Order Level columns detected: ${detectedHeaders.join(' · ')}.`
    : ''
  throw new Error(`Could not recognize this workbook. Sheets found: ${sheetNames}.${orderLevelHint}`)
}

function canonicalOutletName(outlet: string, fileName: string): string {
  const searchable = normalized(`${outlet} ${fileName}`)
  const knownOutlets = [
    'Prahladnagar', 'Surdhara', 'Vastrapur', 'Bodakdev', 'Shyamal',
    'Maninagar', 'Ghodasar', 'Bapunagar', 'Nikol', 'Paldi',
  ]
  const matchedOutlet = knownOutlets.find((name) =>
    searchable.replace(/\s+/g, '').includes(name.toLowerCase().replace(/\s+/g, '')),
  )
  if (matchedOutlet) return matchedOutlet
  return outlet || 'Unknown outlet'
}

export function mappedOutletForReport(
  report: ParsedReport,
  mappings: OutletPlatformMapping[],
): string | null {
  if (!report.restaurantId) return null
  const restaurantId = report.restaurantId.trim().toLowerCase()
  const mapping = mappings.find((item) => {
    const mappedId = report.reportType === 'zomato-settlement'
      ? item.zomatoResId
      : report.reportType === 'swiggy-settlement'
        ? item.swiggyRid
        : ['orderloop-register', 'orderloop-items', 'orderloop-channels', 'cash-movements'].includes(report.reportType)
          ? item.orderloopId
          : null
    return mappedId?.trim().toLowerCase() === restaurantId
  })
  return mapping?.outlet ?? null
}

function restaurantIdFromRows(rows: ImportedRow[]): string | null {
  for (const row of rows) {
    for (const field of row.fields) {
      const separator = field.indexOf(':')
      if (separator < 0) continue
      const label = normalized(field.slice(0, separator))
      if (!['restaurant id', 'res id', 'rest id', 'outlet id', 'store id', 'restaurant rid'].includes(label)) continue
      const id = field.slice(separator + 1).trim()
      if (id) return id
    }
  }
  return null
}

function storedField(fields: string[], label: string): string {
  const field = fields.find((value) => {
    const separator = value.indexOf(':')
    return separator >= 0 && headerMatches(value.slice(0, separator), label)
  })
  if (!field) return ''
  return field.slice(field.indexOf(':') + 1).trim()
}

export function normalizeSavedReports(reports: ParsedReport[]): ParsedReport[] {
  return reports.map((saved) => {
    const outlet = canonicalOutletName(saved.outlet, saved.fileName)
    const dateLabels = saved.reportType === 'cash-movements'
      ? ['Day']
      : saved.reportType === 'orderloop-register'
        ? ['Time', 'Date']
        : saved.reportType === 'zomato-settlement' || saved.reportType === 'swiggy-settlement'
          ? ['Order Date']
          : ['Effective Date', 'Effective From', 'Valid From', 'Start Date']
    const rows = saved.rows.map((row) => {
      const rawDate = dateLabels.map((label) => storedField(row.fields, label)).find(Boolean) ?? ''
      return {
        ...row,
        date: row.date ?? parseDate(rawDate, saved.fileName),
        outlet: outlet === 'Unknown outlet' ? row.outlet : outlet,
      }
    })
    const [rowStart, rowEnd] = dateSpan(rows)
    const filenameDates = [...saved.fileName.matchAll(/(20\d{2})-(\d{1,2})-(\d{1,2})/g)]
      .map((match) => validDate(Number(match[1]), Number(match[2]), Number(match[3])))
      .filter((date): date is string => Boolean(date))
      .sort()
    return {
      ...saved,
      outlet,
      rows,
      restaurantId: saved.restaurantId ?? restaurantIdFromRows(rows),
      periodStart: saved.periodStart ?? rowStart ?? filenameDates[0] ?? null,
      periodEnd: saved.periodEnd ?? rowEnd ?? filenameDates.at(-1) ?? saved.periodStart ?? null,
    }
  })
}

export function reportLabel(type: ReportType): string {
  const labels: Record<ReportType, string> = {
    'orderloop-register': 'Orderloop bill register',
    'orderloop-items': 'Orderloop item sales',
    'orderloop-channels': 'Orderloop by-channel item summary',
    'cash-movements': 'Orderloop cash movements',
    'food-cost-template': 'Food cost template',
    'payment-mode-summary': 'Orderloop payment mode summary',
    'zomato-settlement': 'Zomato settlement',
    'swiggy-settlement': 'Swiggy / Toing settlement',
  }
  return labels[type]
}

function findFoodCostTable(workbook: ExcelJS.Workbook): SheetTable | null {
  for (const sheet of workbook.worksheets) {
    if (!normalized(sheet.name).includes('food cost')) continue
    for (let rowNumber = 1; rowNumber <= Math.min(sheet.rowCount, 100); rowNumber += 1) {
      const row = sheet.getRow(rowNumber)
      const headers = Array.from({ length: row.cellCount }, (_, index) =>
        cellText(row.getCell(index + 1).value),
      )
      const hasItem = headers.some((header) => {
        const label = normalized(header)
        return ['item', 'menu item', 'product', 'dish'].some((candidate) =>
          label === candidate || label.startsWith(`${candidate} `) || label.endsWith(` ${candidate}`),
        )
      })
      if (hasItem && headers.some(isFoodCostHeader)) return { sheet, headerRow: rowNumber, headers }
    }
  }
  return null
}

function isFoodCostHeader(header: string): boolean {
  const label = normalized(header)
  if (!label.includes('cost') || /(source|type|percent|percentage|margin)/.test(label)) return false
  return true
}

function findHeader(headers: string[], candidates: string[]): string {
  return headers.find((header) => candidates.some((candidate) => headerMatches(header, candidate))) ?? ''
}

export function channelFromRegister(value: string): 'direct' | 'zomato' | 'swiggy' | 'other' {
  const channel = normalized(value)
  if (channel === 'zomato') return 'zomato'
  if (channel === 'swiggy') return 'swiggy'
  if (channel === 'toing') return 'other'
  return 'direct'
}
