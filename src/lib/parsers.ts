import ExcelJS from 'exceljs'
export type DetectedTable = { sheet: string; headers: string[] }
export async function detectExcelTables(file: File): Promise<DetectedTable[]> {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await file.arrayBuffer())
  return workbook.worksheets.map((sheet) => {
    const headers: string[] = []
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber > 20 || headers.length > 0) return
      row.eachCell((cell) => {
        const value = String(cell.value ?? '').trim()
        if (value) headers.push(value)
      })
    })
    return { sheet: sheet.name, headers }
  })
}
export async function sha256(file: File): Promise<string> {
  const bytes = await file.arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
