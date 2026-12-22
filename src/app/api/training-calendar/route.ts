import { NextRequest, NextResponse } from 'next/server'
import { getSession }       from '@/lib/auth'
import { PERMISSIONS, hasAnyRole } from '@/lib/permissions'
import { requireExportJustification } from '@/lib/export-audit'
import { excelResponse }    from '@/modules/reports/excel'
import { formatDate }       from '@/lib/utils'
import { renderReportPdf }  from '@/modules/reports/pdf/render'
import { TrainingCalendarPdf } from '@/modules/reports/pdf/TrainingCalendarPdf'
import {
  CalendarError, getCalendarView, getAddableTopics, listCalendarUnits, listQaTrainers,
  requiredOwnerCount, getActor, getAssignCandidates, getMonthlyReport,
  createCalendar, startRevision, discardCalendar, addItems, updateItem, removeItem,
  submitForReview, returnForCorrection, approveCalendar, assignFromCalendar, setSlotCompleted,
} from '@/modules/training-calendar/service'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function parseYear(raw: unknown): number {
  const y = Number(raw)
  return Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : new Date().getFullYear()
}

function fail(error: unknown) {
  if (error instanceof CalendarError) {
    return NextResponse.json({ message: error.message }, { status: error.status })
  }
  const message = error instanceof Error ? error.message : 'Request failed'
  return NextResponse.json({ message }, { status: 400 })
}

// ── GET ────────────────────────────────────────────────────────────
//   ?meta=1                         units, QA Trainers (reviewers), the viewer's unit
//   ?unit=U1&year=2027[&versionId]  calendar view
//   …&addable=<calendarId>          topic picker
//   …&owners=1                      QA Trainers of the unit (owner picker)
//   ?assign=<slotId>                people to assign a scheduled month to
//   ?report=1&unit&year&month[&departmentId]   monthly report
//   …&format=csv|pdf                export of the calendar version
export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }
  if (!hasAnyRole(session.user, PERMISSIONS.VIEW_REPORTS_MODULE)) {
    return NextResponse.json({ message: 'You do not have permission to perform this action.' }, { status: 403 })
  }
  const sp = req.nextUrl.searchParams

  try {
    if (sp.get('meta')) {
      const [units, reviewers, actor] = await Promise.all([
        listCalendarUnits(), listQaTrainers(), getActor(session.user.id),
      ])
      return NextResponse.json({ units, reviewers, myUnitCode: actor.unitCode })
    }

    if (sp.get('assign')) {
      return NextResponse.json(await getAssignCandidates({ slotId: sp.get('assign')!, actorId: session.user.id }))
    }

    const unitCode = sp.get('unit') ?? ''
    if (!unitCode) return NextResponse.json({ message: 'Select a unit' }, { status: 400 })
    const year = parseYear(sp.get('year'))

    if (sp.get('report')) {
      const actor = await getActor(session.user.id)
      if (!actor.roles.includes('TRAINER') && !actor.roles.includes('VIEWER')) {
        return NextResponse.json({ message: 'You do not have permission to view this report.' }, { status: 403 })
      }
      const month = Number(sp.get('month'))
      if (!Number.isInteger(month) || month < 1 || month > 12) {
        return NextResponse.json({ message: 'Select a month' }, { status: 400 })
      }
      const report = await getMonthlyReport({ unitCode, year, month, departmentId: sp.get('departmentId') || null })
      return NextResponse.json({ report })
    }

    if (sp.get('owners')) {
      const [trainers, required] = await Promise.all([listQaTrainers(unitCode), requiredOwnerCount(unitCode)])
      return NextResponse.json({ trainers, required })
    }

    if (sp.get('addable')) {
      return NextResponse.json({ topics: await getAddableTopics(sp.get('addable')!) })
    }

    const view = await getCalendarView({ unitCode, year, actorId: session.user.id, versionId: sp.get('versionId') })

    const format = sp.get('format')
    if (format === 'csv' || format === 'pdf') {
      if (!view.selected) return NextResponse.json({ message: 'There is no calendar to export' }, { status: 400 })
      const fileBase = `training-calendar-${view.unit.code}-${view.year}-v${view.selected.version}`
        .replace(/[^A-Za-z0-9.-]+/g, '-')
      const denied = await requireExportJustification(req, session.user, {
        report: 'Training Calendar', format: format === 'pdf' ? 'PDF' : 'EXCEL',
      })
      if (denied) return denied

      if (format === 'csv') {
        const headers = ['Unit', 'Version', 'Status', 'Sr. No.', 'Topic of Training', 'Department', ...MONTHS]
        const rows = view.items.map((it, i) => [
          view.unit.name, view.selected!.version, view.selected!.status, String(i + 1),
          it.topicName, it.department,
          ...MONTHS.map((_, mi) => {
            const m = mi + 1
            if (!it.months.includes(m)) return ''
            return it.slots[m]?.completedAt ? 'Completed' : 'X'
          }),
        ])
        return excelResponse(headers, rows, fileBase, 'Training Calendar')
      }

      const buffer = await renderReportPdf(
        TrainingCalendarPdf({ view, preparedByName: session.user.name, preparedDate: formatDate(new Date()) })
      )
      return new NextResponse(buffer, {
        headers: {
          'Content-Type':        'application/pdf',
          'Content-Disposition': `attachment; filename="${fileBase}.pdf"`,
        },
      })
    }

    return NextResponse.json({ view })
  } catch (error) {
    return fail(error)
  }
}

// ── POST — every change; the service checks who may do what ──────────
export async function POST(req: NextRequest) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }
  const body    = await req.json().catch(() => null)
  const action  = body?.action as string | undefined
  const actorId = session.user.id

  try {
    switch (action) {
      case 'create': {
        const cal = await createCalendar({
          unitCode: String(body.unit ?? ''), year: parseYear(body.year), actorId,
          copyPreviousYear: !!body.copyPreviousYear,
        })
        return NextResponse.json({ id: cal.id }, { status: 201 })
      }
      case 'revise': {
        const cal = await startRevision({ unitCode: String(body.unit ?? ''), year: parseYear(body.year), actorId })
        return NextResponse.json({ id: cal.id }, { status: 201 })
      }
      case 'discard':
        await discardCalendar({ calendarId: String(body.calendarId ?? ''), actorId })
        return NextResponse.json({ ok: true })

      case 'addItems': {
        if (!Array.isArray(body.topicIds)) return NextResponse.json({ message: 'topicIds[] is required' }, { status: 400 })
        const r = await addItems({
          calendarId: String(body.calendarId ?? ''), topicIds: body.topicIds.map(String),
          departmentId: body.departmentId ? String(body.departmentId) : null,
          months: Array.isArray(body.months) ? body.months : [], actorId,
        })
        return NextResponse.json(r, { status: 201 })
      }
      case 'updateItem':
        await updateItem({
          itemId: String(body.itemId ?? ''), actorId,
          ...(Array.isArray(body.months) && { months: body.months }),
          ...('departmentId' in body && { departmentId: body.departmentId ? String(body.departmentId) : null }),
        })
        return NextResponse.json({ ok: true })

      case 'removeItem':
        await removeItem({ itemId: String(body.itemId ?? ''), actorId })
        return NextResponse.json({ ok: true })

      case 'submit':
        await submitForReview({ calendarId: String(body.calendarId ?? ''), reviewerId: String(body.reviewerId ?? ''), actorId })
        return NextResponse.json({ ok: true })

      case 'return':
        await returnForCorrection({ calendarId: String(body.calendarId ?? ''), comment: String(body.comment ?? ''), actorId })
        return NextResponse.json({ ok: true })

      case 'approve':
        if (!Array.isArray(body.ownerIds)) return NextResponse.json({ message: 'ownerIds[] is required' }, { status: 400 })
        await approveCalendar({ calendarId: String(body.calendarId ?? ''), ownerIds: body.ownerIds.map(String), actorId })
        return NextResponse.json({ ok: true })

      case 'assign': {
        if (!Array.isArray(body.personIds)) return NextResponse.json({ message: 'personIds[] is required' }, { status: 400 })
        const r = await assignFromCalendar({
          slotId: String(body.slotId ?? ''), personIds: body.personIds.map(String),
          dueDate: String(body.dueDate ?? ''), actorId,
        })
        return NextResponse.json(r, { status: 201 })
      }
      case 'setCompleted':
        await setSlotCompleted({ slotId: String(body.slotId ?? ''), completed: !!body.completed, actorId })
        return NextResponse.json({ ok: true })

      default:
        return NextResponse.json({ message: 'Unknown action' }, { status: 400 })
    }
  } catch (error) {
    return fail(error)
  }
}
