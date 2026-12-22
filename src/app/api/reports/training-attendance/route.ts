import { NextRequest, NextResponse } from 'next/server'
import { getSelectedYear } from '@/lib/year-filter'
import { requireExportJustification } from '@/lib/export-audit'
import { excelResponse } from '@/modules/reports/excel'
import { getSession }                from '@/lib/auth'
import { getTrainingAttendanceRecord } from '@/modules/reports'
import { PERMISSIONS, hasAnyRole }   from '@/lib/permissions'
import { resolveScopeFilter }        from '@/lib/subordinates'
import { readArchivedParam } from '@/lib/archive'
import { formatDate }                from '@/lib/utils'
import { TrainingAttendancePdf }     from '@/modules/reports/pdf/TrainingAttendancePdf'
import { renderReportPdf }           from '@/modules/reports/pdf/render'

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
  const { archived, denied } = readArchivedParam(session.user, searchParams)
  if (denied) return denied
  const topicId        = searchParams.get('topicId')
  const dateParam       = searchParams.get('date') || undefined
  const subordinateIds  = await resolveScopeFilter(session.user, searchParams.get('scope'))

  // A Trainer/Guest Trainer only ever sees the trainees they themselves
  // assigned the topic to — their attendance record covers the sessions
  // they ran, not another trainer's.
  const assignedById = hasAnyRole(session.user, PERMISSIONS.ASSIGN_TRAINING)
    ? session.user.id
    : undefined

  if (!topicId) {
    if (format === 'csv' || format === 'pdf') {
      return NextResponse.json({ message: 'Select a training topic first' }, { status: 400 })
    }
    return NextResponse.json({ record: null, needsFilters: true })
  }

  let record
  try {
    record = await getTrainingAttendanceRecord({
      year: getSelectedYear(),
      archived,
      topicId,
      date: dateParam,
      subordinateIds,
      assignedById,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to build attendance record'
    return NextResponse.json({ message }, { status: 400 })
  }

  if (format === 'csv') {
    const exportDenied = await requireExportJustification(req, session.user, { report: 'Training Attendance Record', format: 'EXCEL' })
    if (exportDenied) return exportDenied
    const headers = ['Sr. No', 'Name of Trainee', 'Department', 'Assigned on', 'Sign/Date']
    const rows    = record.attendees.map((a, i) => [
      String(i + 1),
      a.name,
      a.department ?? '',
      formatDate(a.assignedAt),
      a.completedAt ? formatDate(a.completedAt) : '',
    ])
    return excelResponse(headers, rows, 'training-attendance', 'Training Attendance')
  }

  if (format === 'pdf') {
    const exportDenied = await requireExportJustification(req, session.user, { report: 'Training Attendance Record', format: 'PDF' })
    if (exportDenied) return exportDenied
    const buffer = await renderReportPdf(
      TrainingAttendancePdf({
        record,
        printedByName: session.user.name,
      })
    )
    return new NextResponse(buffer, {
      headers: {
        'Content-Type':        'application/pdf',
        'Content-Disposition': 'attachment; filename="training-attendance.pdf"',
      },
    })
  }

  return NextResponse.json({ record })
}
