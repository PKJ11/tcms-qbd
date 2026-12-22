import { NextRequest, NextResponse }   from 'next/server'
import { getSelectedYear } from '@/lib/year-filter'
import { requireExportJustification } from '@/lib/export-audit'
import { excelResponse } from '@/modules/reports/excel'
import { getSession }                  from '@/lib/auth'
import {
  getOverdueReport,
} from '@/modules/reports'
import { PERMISSIONS, hasAnyRole } from '@/lib/permissions'
import { resolveScopeFilter }      from '@/lib/subordinates'
import { readArchivedParam } from '@/lib/archive'
import { formatDate }              from '@/lib/utils'
import { OverdueReportPdf }        from '@/modules/reports/pdf/OverdueReportPdf'
import { renderReportPdf }         from '@/modules/reports/pdf/render'

export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }
  if (!hasAnyRole(session.user, PERMISSIONS.VIEW_REPORTS)) {
    return NextResponse.json({ message: 'You do not have permission to perform this action.' }, { status: 403 })
  }

  const { searchParams } = new URL(req.url)
  const format           = searchParams.get('format')
  const { archived, denied } = readArchivedParam(session.user, searchParams)
  if (denied) return denied
  const subordinateIds   = await resolveScopeFilter(session.user, searchParams.get('scope'))

  const rows = await getOverdueReport({
    year: getSelectedYear(),
    archived,
    departmentId: searchParams.get('departmentId') ?? undefined,
    unitId:       searchParams.get('unitId')       ?? undefined,
    sectionId:    searchParams.get('sectionId')    ?? undefined,
    subordinateIds,
  })

  if (format === 'csv') {
    const exportDenied = await requireExportJustification(req, session.user, { report: 'Overdue Report', format: 'EXCEL' })
    if (exportDenied) return exportDenied
    const headers = [
      'Employee ID', 'Name', 'Department', 'Section',
      'Manager', 'Topic', 'Trigger', 'Due date', 'Days overdue',
    ]
    const csvRows = rows.map((r) => [
      r.person.employeeId,
      r.person.name,
      r.person.department ?? '',
      r.person.section    ?? '',
      r.person.manager    ?? '',
      r.assignment.topicName,
      r.assignment.trigger,
      formatDate(r.assignment.dueDate),
      r.assignment.daysOverdue.toString(),
    ])

    return excelResponse(headers, csvRows, 'overdue-report', 'Overdue Report')
  }

  if (format === 'pdf') {
    const exportDenied = await requireExportJustification(req, session.user, { report: 'Overdue Report', format: 'PDF' })
    if (exportDenied) return exportDenied
    const buffer = await renderReportPdf(
      OverdueReportPdf({
        rows,
        preparedByName: session.user.name,
        preparedDate:   formatDate(new Date()),
      })
    )
    return new NextResponse(buffer, {
      headers: {
        'Content-Type':        'application/pdf',
        'Content-Disposition': 'attachment; filename="overdue-report.pdf"',
      },
    })
  }

  return NextResponse.json({ rows })
}