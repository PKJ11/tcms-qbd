import { NextResponse } from 'next/server'

// Excel (.xlsx) export for report tables — replaces the old CSV exports.
// Server-only (route handlers). Bold, shaded header row frozen at the top,
// columns sized to their content, every value written as text exactly as
// the report shows it.

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export async function excelResponse(
  headers:   string[],
  rows:      string[][],
  fileName:  string,          // without extension
  sheetName  = 'Report'
): Promise<NextResponse> {
  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'TCMS'
  workbook.created = new Date()

  // Sheet names: max 31 chars, no : \ / ? * [ ]
  const sheet = workbook.addWorksheet(sheetName.replace(/[:\\/?*[\]]/g, ' ').slice(0, 31) || 'Report', {
    views: [{ state: 'frozen', ySplit: 1 }],
  })

  sheet.addRow(headers)
  for (const row of rows) sheet.addRow(row.map((v) => v ?? ''))

  const header = sheet.getRow(1)
  header.font      = { bold: true }
  header.alignment = { vertical: 'middle' }
  header.eachCell((cell) => {
    cell.fill   = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE9ECE9' } }
    cell.border = { bottom: { style: 'thin', color: { argb: 'FF9CA3AF' } } }
  })

  // Column widths from the longest value (capped), wrap long text
  headers.forEach((h, i) => {
    const longest = Math.max(h.length, ...rows.map((r) => String(r[i] ?? '').length))
    const col = sheet.getColumn(i + 1)
    col.width = Math.min(Math.max(longest + 2, 8), 60)
    if (longest > 60) col.alignment = { wrapText: true, vertical: 'top' }
  })

  const buffer = await workbook.xlsx.writeBuffer()
  const safeName = fileName.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'report'

  return new NextResponse(buffer as ArrayBuffer, {
    headers: {
      'Content-Type':        XLSX_MIME,
      'Content-Disposition': `attachment; filename="${safeName}.xlsx"`,
    },
  })
}
