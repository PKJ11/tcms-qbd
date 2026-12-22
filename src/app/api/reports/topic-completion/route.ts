import { NextRequest, NextResponse } from 'next/server'
import { getSelectedYear } from '@/lib/year-filter'
import { requireExportJustification } from '@/lib/export-audit'
import { excelResponse } from '@/modules/reports/excel'
import { getSession } from '@/lib/auth'
import { getTopicsForReport, getTopicCompletionReport } from '@/modules/reports'
import { PERMISSIONS, hasAnyRole } from '@/lib/permissions'
import { resolveScopeFilter } from '@/lib/subordinates'
import { formatDate } from '@/lib/utils'
import { TopicCompletionPdf } from '@/modules/reports/pdf/TopicCompletionPdf'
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
  const topicId = searchParams.get('topicId')
  const format  = searchParams.get('format')

  if (!topicId) {
    const topics = await getTopicsForReport()
    return NextResponse.json({ topics })
  }

  const scope = searchParams.get('scope')
  const orgFilters = {
    departmentId: searchParams.get('departmentId') ?? undefined,
    unitId:       searchParams.get('unitId')       ?? undefined,
    sectionId:    searchParams.get('sectionId')    ?? undefined,
  }

  // "mine" is a 4th view — everyone *this* user personally assigned the
  // topic to, regardless of reporting hierarchy — distinct from the
  // all/team/reportees person-scoped views resolved below.
  const report = scope === 'mine'
    ? await getTopicCompletionReport(topicId, { assignedById: session.user.id, ...orgFilters, year: getSelectedYear() })
    : await getTopicCompletionReport(topicId, { subordinateIds: await resolveScopeFilter(session.user, scope), ...orgFilters, year: getSelectedYear() })

  if (!report) {
    return NextResponse.json({ message: 'Topic not found' }, { status: 404 })
  }

  if (format === 'csv') {
    const exportDenied = await requireExportJustification(req, session.user, { report: 'Topic Completion Report', format: 'EXCEL' })
    if (exportDenied) return exportDenied
    const headers = ['Topic', 'Employee ID', 'Trainee', 'Status', 'Assigned', 'Due', 'Completed', 'Assigned by', 'Questions version', 'Material version(s)']
    const rows = report.trainees.map((t) => [
      report.topicName,
      t.employeeId,
      t.name,
      t.status,
      formatDate(t.assignedAt),
      formatDate(t.dueDate),
      (t.completedAt ? formatDate(t.completedAt) : ''),
      t.assignedBy,
      t.questionBankVersionLabel ?? '',
      t.materialVersionLabels.join('; '),
    ])
    return excelResponse(headers, rows, `topic-completion-${report.topicName}`, 'Topic Completion')
  }

  if (format === 'pdf') {
    const exportDenied = await requireExportJustification(req, session.user, { report: 'Topic Completion Report', format: 'PDF' })
    if (exportDenied) return exportDenied
    const buffer = await renderReportPdf(
      TopicCompletionPdf({
        report,
        preparedByName: session.user.name,
        preparedDate:   formatDate(new Date()),
      })
    )
    return new NextResponse(buffer, {
      headers: {
        'Content-Type':        'application/pdf',
        'Content-Disposition': `attachment; filename="topic-completion-${report.topicName}.pdf"`,
      },
    })
  }

  return NextResponse.json({ report })
}
