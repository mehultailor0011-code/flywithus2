import ExcelJS from 'exceljs'

export type ReportType =
  | 'orderloop-register'
  | 'orderloop-items'
  | 'orderloop-channels'
  | 'cash-movements'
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
  periodStart: string | null
  periodEnd: string | null
  columns: string[]
  rows: ImportedRow[]
  warnings: string[]
}

type SheetTable = { sheet: ExcelJS.Worksheet; headerRow: number; headers: string[] }

function cellText(value: ExcelJS.CellValue | undefined): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object' && 'result' in value) return cellText(value.result)
  if (value instanceof Date) return value.toISOString()
  return String(value).trim()
}

function normalized(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

function findTable(
  workbook: ExcelJS.Workbook,
  sheetLabel: string,
  requiredHeaders: string[],
): SheetTable | null {
  const wantedSheet = normalized(sheetLabel)
  for (const sheet of workbook.worksheets) {
    if (!normalized(sheet.name).includes(wantedSheet)) continue
    for (let rowNumber = 1; rowNumber <= Math.min(sheet.rowCount, 30); rowNumber += 1) {
      const row = sheet.getRow(rowNumber)
      const headers = Array.from({ length: row.cellCount }, (_, index) =>
        cellText(row.getCell(index + 1).value),
      )
      const labels = headers.map(normalized)
      if (requiredHeaders.every((header) => labels.some((label) => label === normalized(header)))) {
        return { sheet, headerRow: rowNumber, headers }
      }
    }
  }
  return null
}

function column(headers: string[], label: string): number {
  const target = normalized(label)
  const index = headers.findIndex((header) => normalized(header) === target)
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
  return Number(fileName.match(/\b(20\d{2})\b/)?.[1]) || null
}

function monthNumber(value: string): number | null {
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
  const found = months.findIndex((month) => value.toLowerCase().startsWith(month))
  return found < 0 ? null : found + 1
}

function parseDate(value: string, fileName: string): string | null {
  if (!value) return null
  const iso = value.match(/(20\d{2})-(\d{1,2})-(\d{1,2})/)
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`

  const short = value.match(/(\d{1,2})\s+([A-Za-z]{3,})/)
  if (!short) return null
  const month = monthNumber(short[2])
  const year = yearInFilename(fileName)
  if (!month || !year) return null
  return `${year}-${String(month).padStart(2, '0')}-${short[1].padStart(2, '0')}`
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
): ParsedReport {
  const [periodStart, periodEnd] = dateSpan(rows)
  return {
    hash,
    fileName: file.name,
    reportType,
    outlet: outlet || rows.find((row) => row.outlet)?.outlet || 'Unknown outlet',
    periodStart,
    periodEnd,
    columns: table.headers.filter(Boolean),
    rows,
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

export async function parseReport(file: File, hash: string): Promise<ParsedReport> {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await file.arrayBuffer())
  const warnings: string[] = []
  const overviewOutlet = overviewValue(workbook, 'Outlet(s)')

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
    return report(file, hash, 'orderloop-register', register, rows, '', warnings)
  }

  const itemTable = findTable(workbook, 'Item Sales Detail', ['Item', 'Qty', 'Gross', 'Net'])
  if (itemTable) {
    const rows = nonEmptyDataRows(itemTable)
      .filter((row) => valueAt(row, itemTable.headers, 'Item') && valueAt(row, itemTable.headers, 'Item').toLowerCase() !== 'all items')
      .map((row) => makeRow(file.name, row, itemTable.headers, {
        reference: 'Item', details: 'Variant', amount: 'Gross', sales: 'Net',
      }))
    return report(file, hash, 'orderloop-items', itemTable, rows, overviewOutlet)
  }

  const channelTable = findTable(workbook, 'Item x Channel Quantity Matrix', ['Item', 'Total'])
  if (channelTable) {
    const rows = nonEmptyDataRows(channelTable)
      .filter((row) => valueAt(row, channelTable.headers, 'Item'))
      .map((row) => makeRow(file.name, row, channelTable.headers, {
        reference: 'Item', amount: 'Total',
      }))
    warnings.push('This is a report-period aggregate; it has no per-day values and is not included in daily sales totals.')
    return report(file, hash, 'orderloop-channels', channelTable, rows, overviewOutlet, warnings)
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
    return report(file, hash, 'cash-movements', cashTable, rows, '', warnings)
  }

  const zomatoTable = findTable(workbook, 'Order Level', ['Order ID', 'Order Date', 'Order status'])
  if (zomatoTable) {
    const rows = nonEmptyDataRows(zomatoTable)
      .filter((row) => valueAt(row, zomatoTable.headers, 'Order ID') && /^\d+$/.test(valueAt(row, zomatoTable.headers, 'Order ID')))
      .map((row) => makeRow(file.name, row, zomatoTable.headers, {
        date: 'Order Date', outlet: 'Res. name', channel: 'Order type', reference: 'Order ID',
        status: 'Order status', sales: 'Net order value',
        payout: 'Order level Payout', amount: 'Subtotal (items total)', gst: 'Total GST collected',
      }))
    if (rows.some((row) => !row.date)) warnings.push('Some order dates could not be determined.')
    warnings.push('The supplied Zomato Summary contains #REF! values; this preview uses Order Level data instead.')
    return report(file, hash, 'zomato-settlement', zomatoTable, rows, '', warnings)
  }

  const swiggyTable = findTable(workbook, 'Order Level', [
    'Order ID', 'Order Date', 'Order Status', 'Order Category', 'Total Customer Paid',
  ])
  if (swiggyTable) {
    const rows = nonEmptyDataRows(swiggyTable)
      .filter((row) => valueAt(row, swiggyTable.headers, 'Order ID') && /^\d+$/.test(valueAt(row, swiggyTable.headers, 'Order ID')))
      .map((row) => makeRow(file.name, row, swiggyTable.headers, {
        date: 'Order Date', channel: 'Order Category', reference: 'Order ID',
        status: 'Order Status', sales: 'Total Customer Paid',
        payout: 'Net Payout for Order', amount: 'Item Total', gst: 'GST Collected',
      }))
    warnings.push('This settlement workbook contains Swiggy and Toing order categories; they remain distinct in the preview.')
    return report(file, hash, 'swiggy-settlement', swiggyTable, rows, '', warnings)
  }

  throw new Error(`Could not recognize this workbook. Sheets found: ${workbook.worksheets.map((sheet) => sheet.name).join(', ') || 'none'}`)
}

export function reportLabel(type: ReportType): string {
  const labels: Record<ReportType, string> = {
    'orderloop-register': 'Orderloop bill register',
    'orderloop-items': 'Orderloop item sales',
    'orderloop-channels': 'Orderloop by-channel item summary',
    'cash-movements': 'Orderloop cash movements',
    'zomato-settlement': 'Zomato settlement',
    'swiggy-settlement': 'Swiggy / Toing settlement',
  }
  return labels[type]
}

export function channelFromRegister(value: string): 'direct' | 'zomato' | 'swiggy' | 'other' {
  const channel = normalized(value)
  if (channel === 'zomato') return 'zomato'
  if (channel === 'swiggy') return 'swiggy'
  if (channel === 'toing') return 'other'
  return 'direct'
}
