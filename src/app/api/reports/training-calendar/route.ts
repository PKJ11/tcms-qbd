import { NextRequest, NextResponse } from 'next/server'
import { requireExportJustification } from '@/lib/export-audit'
import { excelResponse } from '@/modules/reports/excel'
import { getSession }                from '@/lib/auth'
import {
  getTrainingCalendar,
  getAddableTopics,
  addTrainingCalendarTopics,
  renameTrainingCalendarRow,
  deleteTrainingCalendarRow,
  setTrainingCalendarMark,
  setTrainingCalendarCompletion,
  importPreviousYearCalendar,
} from '@/modules/reports'
import { PERMISSIONS, hasAnyRole, hasRole } from '@/lib/permissions'
import { formatDate }              from '@/lib/utils'
import { TrainingCalendarPdf }     from '@/modules/reports/pdf/TrainingCalendarPdf'
import { renderReportPdf }         from '@/modules/reports/pdf/render'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function parseYear(raw: string | null): number {
  const y = Number(raw)
  return Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : new Date().getFullYear()
}

// ── GET — calendar data, or CSV / PDF export; also the department list ──
export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }
  if (!hasAnyRole(session.user, PERMISSIONS.VIEW_REPORTS)) {
    return NextResponse.json({ message: 'You do not have permission to perform this action.' }, { status: 403 })
  }

  const { searchParams } = new URL(req.url)

  // Every calendar belongs to one department + unit
  const departmentId = searchParams.get('departmentId') ?? ''
  const unitId       = searchParams.get('unitId') ?? ''
  if (!departmentId || !unitId) {
    if (searchParams.get('format')) {
      return NextResponse.json({ message: 'Select a department and unit first' }, { status: 400 })
    }
    return NextResponse.json({ data: null, topics: [], needsFilters: true })
  }

  // ?addable=1 → the "Add topics" picker: every Active/Pending topic, each
  // flagged with whether it is already on this department + unit calendar.
  if (searchParams.get('addable')) {
    const topics = await getAddableTopics({ departmentId, unitId })
    return NextResponse.json({ topics })
  }

  const year   = parseYear(searchParams.get('year'))
  const format = searchParams.get('format')
  let data
  try {
    data = await getTrainingCalendar({ year, departmentId, unitId })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load the calendar'
    return NextResponse.json({ message }, { status: 400 })
  }
  const fileBase = `training-calendar-${data.department.name}-${data.unit.name}-${year}`
    .replace(/[^A-Za-z0-9-]+/g, '-')

  if (format === 'csv') {
    const exportDenied = await requireExportJustification(req, session.user, { report: 'Training Calendar', format: 'EXCEL' })
    if (exportDenied) return exportDenied
    const headers = ['Department', 'Unit', 'Sr. No.', 'Topic of Training', ...MONTHS]
    const rows    = data.rows.map((r, i) => [
      data.department.name,
      data.unit.name,
      String(i + 1),
      r.title,
      ...r.months.map((on, i) => (r.completions[i] ? 'Completed' : on ? 'X' : '')),
    ])
    return excelResponse(headers, rows, `${fileBase}`, 'Training Calendar')
  }

  if (format === 'pdf') {
    const exportDenied = await requireExportJustification(req, session.user, { report: 'Training Calendar', format: 'PDF' })
    if (exportDenied) return exportDenied
    const buffer = await renderReportPdf(
      TrainingCalendarPdf({
        data,
        preparedByName: session.user.name,
        preparedDate:   formatDate(new Date()),
      })
    )
    return new NextResponse(buffer, {
      headers: {
        'Content-Type':        'application/pdf',
        'Content-Disposition': `attachment; filename="${fileBase}.pdf"`,
      },
    })
  }

  return NextResponse.json({ data })
}

// ── POST — mutations. Only a Trainer may edit the calendar. ────────────
export async function POST(req: NextRequest) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }
  if (!hasRole(session.user, 'TRAINER')) {
    return NextResponse.json({ message: 'Only a Trainer can edit the training calendar' }, { status: 403 })
  }

  const body   = await req.json().catch(() => null)
  const action = body?.action as string | undefined

  try {
    switch (action) {
      case 'addTopics': {
        if (!Array.isArray(body.topicIds) || !body.departmentId || !body.unitId) {
          return NextResponse.json({ message: 'topicIds[], departmentId and unitId are required' }, { status: 400 })
        }
        const { added } = await addTrainingCalendarTopics({
          topicIds:     body.topicIds,
          departmentId: body.departmentId,
          unitId:       body.unitId,
          actorId:      session.user.id,
        })
        return NextResponse.json({ added }, { status: 201 })
      }

      case 'renameRow': {
        if (!body.rowId || !body.title) {
          return NextResponse.json({ message: 'rowId and title are required' }, { status: 400 })
        }
        await renameTrainingCalendarRow({ rowId: body.rowId, title: body.title })
        return NextResponse.json({ ok: true })
      }

      case 'deleteRow': {
        if (!body.rowId) {
          return NextResponse.json({ message: 'rowId is required' }, { status: 400 })
        }
        await deleteTrainingCalendarRow(body.rowId)
        return NextResponse.json({ ok: true })
      }

      case 'setMark': {
        if (!body.rowId || typeof body.month !== 'number' || typeof body.checked !== 'boolean') {
          return NextResponse.json({ message: 'rowId, month and checked are required' }, { status: 400 })
        }
        await setTrainingCalendarMark({
          rowId:   body.rowId,
          year:    parseYear(String(body.year)),
          month:   body.month,
          checked: body.checked,
          actorId: session.user.id,
        })
        return NextResponse.json({ ok: true })
      }

      case 'setCompleted': {
        if (!body.rowId || typeof body.month !== 'number' || typeof body.completed !== 'boolean') {
          return NextResponse.json({ message: 'rowId, month and completed are required' }, { status: 400 })
        }
        await setTrainingCalendarCompletion({
          rowId:     body.rowId,
          year:      parseYear(String(body.year)),
          month:     body.month,
          completed: body.completed,
          actorId:   session.user.id,
        })
        return NextResponse.json({ ok: true })
      }

      case 'importPreviousYear': {
        if (!body.departmentId || !body.unitId) {
          return NextResponse.json({ message: 'departmentId and unitId are required' }, { status: 400 })
        }
        const { imported } = await importPreviousYearCalendar({
          departmentId: body.departmentId,
          unitId:       body.unitId,
          year:         parseYear(String(body.year)),
          actorId:      session.user.id,
        })
        return NextResponse.json({ imported })
      }

      default:
        return NextResponse.json({ message: 'Unknown action' }, { status: 400 })
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Request failed'
    return NextResponse.json({ message }, { status: 400 })
  }
}
