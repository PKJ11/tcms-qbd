import { NextResponse } from 'next/server'
import { requireExportJustification } from '@/lib/export-audit'
import { excelResponse } from '@/modules/reports/excel'
import { getSession }   from '@/lib/auth'
import { getTrainersList } from '@/modules/reports'
import { PERMISSIONS, hasAnyRole } from '@/lib/permissions'
import { formatDate } from '@/lib/utils'
import { readArchivedParam } from '@/lib/archive'
import { TrainersListPdf } from '@/modules/reports/pdf/TrainersListPdf'
import { renderReportPdf } from '@/modules/reports/pdf/render'

export async function GET(req: Request) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }
  if (!hasAnyRole(session.user, PERMISSIONS.VIEW_REPORTS)) {
    return NextResponse.json({ message: 'You do not have permission to perform this action.' }, { status: 403 })
  }

  const { searchParams } = new URL(req.url)
  const format  = searchParams.get('format')
  const { archived, denied } = readArchivedParam(session.user, searchParams)
  if (denied) return denied
  const trainers = await getTrainersList({ archived })

  if (format === 'csv') {
    const exportDenied = await requireExportJustification(req, session.user, { report: 'List of Trainers', format: 'EXCEL' })
    if (exportDenied) return exportDenied
    const headers = ['Sr. No.', 'Name of Trainer', 'Designation', 'Department']
    const rows    = trainers.map((t, i) => [String(i + 1), t.name, t.designation ?? '', t.department ?? ''])
    return excelResponse(headers, rows, 'list-of-trainers', 'List of Trainers')
  }

  if (format === 'pdf') {
    const exportDenied = await requireExportJustification(req, session.user, { report: 'List of Trainers', format: 'PDF' })
    if (exportDenied) return exportDenied
    const buffer = await renderReportPdf(
      TrainersListPdf({
        trainers,
        preparedByName: session.user.name,
        preparedDate:   formatDate(new Date()),
      })
    )
    return new NextResponse(buffer, {
      headers: {
        'Content-Type':        'application/pdf',
        'Content-Disposition': 'attachment; filename="list-of-trainers.pdf"',
      },
    })
  }

  return NextResponse.json({ trainers })
}
