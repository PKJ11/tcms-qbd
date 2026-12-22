import { NextRequest, NextResponse } from 'next/server'
import { getSelectedYear } from '@/lib/year-filter'
import { requireExportJustification } from '@/lib/export-audit'
import { excelResponse } from '@/modules/reports/excel'
import { getSession } from '@/lib/auth'
import { getSopSelfReadoutList } from '@/modules/reports'
import { PERMISSIONS, hasAnyRole } from '@/lib/permissions'
import { resolveScopeFilter } from '@/lib/subordinates'
import { formatDate } from '@/lib/utils'
import { SopSelfReadoutPdf } from '@/modules/reports/pdf/SopSelfReadoutPdf'
import { renderReportPdf } from '@/modules/reports/pdf/render'

export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }
  if (!hasAnyRole(session.user, PERMISSIONS.VIEW_REPORTS)) {
    return NextResponse.json({ message: 'You do not have permission to perform this action.' }, { status: 403 })
  }

  const { searchParams } = new URL(req.url)
  const format         = searchParams.get('format')
  const subordinateIds = await resolveScopeFilter(session.user, searchParams.get('scope'))

  const data = await getSopSelfReadoutList({ subordinateIds, year: getSelectedYear() })

  if (format === 'csv') {
    const exportDenied = await requireExportJustification(req, session.user, { report: 'List of SOPs Self Readout', format: 'EXCEL' })
    if (exportDenied) return exportDenied
    const headers = ['Sr. No.', 'Title', 'SOP read on (Date)', 'Emp. Name', 'Date of Trainee']
    const rows    = data.rows.map((r, i) => [
      String(i + 1),
      r.title,
      r.readOn ? formatDate(r.readOn) : '—',
      r.empName,
      r.completedAt ? formatDate(r.completedAt) : 'N/A',
    ])
    return excelResponse(headers, rows, 'list-of-sops-self-readout', 'SOP Self Readout')
  }

  if (format === 'pdf') {
    const exportDenied = await requireExportJustification(req, session.user, { report: 'List of SOPs Self Readout', format: 'PDF' })
    if (exportDenied) return exportDenied
    const buffer = await renderReportPdf(
      SopSelfReadoutPdf({
        rows:           data.rows,
        preparedByName: session.user.name,
        preparedDate:   formatDate(new Date()),
      })
    )
    return new NextResponse(buffer, {
      headers: {
        'Content-Type':        'application/pdf',
        'Content-Disposition': 'attachment; filename="list-of-sops-self-readout.pdf"',
      },
    })
  }

  return NextResponse.json({ rows: data.rows })
}
