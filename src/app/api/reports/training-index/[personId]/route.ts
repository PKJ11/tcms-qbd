import { NextRequest, NextResponse }   from 'next/server'
import { getSelectedYear } from '@/lib/year-filter'
import { requireExportJustification } from '@/lib/export-audit'
import { excelResponse } from '@/modules/reports/excel'
import { getSession }                  from '@/lib/auth'
import {
  getTrainingIndex,
} from '@/modules/reports'
import { hasAnyRole, canViewArchive } from '@/lib/permissions'
import { isInTeam, REPORT_OVERSIGHT_ROLES } from '@/lib/subordinates'
import { prisma }        from '@/lib/prisma'
import { TrainingIndexPdf } from '@/modules/reports/pdf/TrainingIndexPdf'
import { renderReportPdf }  from '@/modules/reports/pdf/render'
import { formatDate } from '@/lib/utils'

const TRAINING_TYPE_LABELS: Record<string, string> = {
  MATERIAL_MCQ:         'Material + MCQ',
  MATERIAL_ONLY:        'Material only',
  ACKNOWLEDGEMENT_ONLY: 'Acknowledgement only',
}

export async function GET(
  req: NextRequest,
  { params }: { params: { personId: string } }
) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }

  const isOversight = hasAnyRole(session.user, REPORT_OVERSIGHT_ROLES)
  const isSelf       = params.personId === session.user.id
  const isOwnTeam    = !isOversight && !isSelf && await isInTeam(session.user.id, params.personId)

  // Non-oversight users can only view their own index or someone in their reporting chain
  if (!isOversight && !isSelf && !isOwnTeam) {
    return NextResponse.json({ message: 'You do not have permission to perform this action.' }, { status: 403 })
  }

  // A deactivated user's training index belongs to the archival list —
  // QA department Trainers/Trainees and the Viewer only.
  const target = await prisma.person.findUnique({
    where:  { id: params.personId },
    select: { isActive: true },
  })
  if (!target) {
    return NextResponse.json({ message: 'Person not found' }, { status: 404 })
  }
  if (!target.isActive && !canViewArchive(session.user)) {
    return NextResponse.json(
      { message: 'This user is deactivated. Only QA department Trainers/Trainees and the Viewer can see archived data.' },
      { status: 403 }
    )
  }

  const { searchParams } = new URL(req.url)
  const format           = searchParams.get('format')
  const entries          = await getTrainingIndex(params.personId, getSelectedYear())

  if (format === 'csv') {
    const exportDenied = await requireExportJustification(req, session.user, { report: 'Training Index', format: 'EXCEL', recordId: params.personId })
    if (exportDenied) return exportDenied
    const headers = [
      'Topic', 'Trigger', 'Status', 'Assigned date',
      'Due date', 'Completed date', 'Score', 'Outcome', 'Assigned by',
      'Training type', 'Documents studied', 'Questions version', 'Attempts', 'Attempt-wise marks',
    ]
    const rows = entries.map((e) => [
      e.topicName,
      e.trigger,
      e.status,
      formatDate(e.assignedAt),
      formatDate(e.dueDate),
      (e.completedAt ? formatDate(e.completedAt) : ''),
      e.score?.toString() ?? '',
      e.outcome           ?? '',
      e.assignedBy,
      TRAINING_TYPE_LABELS[e.trainingType] ?? e.trainingType,
      e.documents
        .map((d) => `${d.title}${d.version ? ` ${d.version}` : ''}${d.confirmedAt ? ` (read ${formatDate(d.confirmedAt)})` : ' (not confirmed)'}`)
        .join('; '),
      e.questionVersion ?? '',
      String(e.attempts.length),
      e.attempts.map((t) => `#${t.attemptNo}: ${t.score}% ${t.outcome}`).join('; '),
    ])

    return excelResponse(headers, rows, `training-index-${params.personId}`, 'Training Index')
  }

  if (format === 'pdf') {
    const exportDenied = await requireExportJustification(req, session.user, { report: 'Training Index', format: 'PDF', recordId: params.personId })
    if (exportDenied) return exportDenied
    const person = await prisma.person.findUnique({
      where:  { id: params.personId },
      select: {
        name: true, employeeId: true,
        department: { select: { name: true } },
      },
    })

    const buffer = await renderReportPdf(
      TrainingIndexPdf({
        entries,
        personName:       person?.name ?? '—',
        personEmployeeId: person?.employeeId ?? '—',
        personDepartment: person?.department?.name ?? '—',
        printedByName:    session.user.name,
      })
    )
    return new NextResponse(buffer, {
      headers: {
        'Content-Type':        'application/pdf',
        'Content-Disposition': `attachment; filename="training-index-${params.personId}.pdf"`,
      },
    })
  }

  return NextResponse.json({ entries })
}