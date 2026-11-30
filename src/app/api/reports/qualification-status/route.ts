import { NextRequest, NextResponse }   from 'next/server'
import { requireExportJustification } from '@/lib/export-audit'
import { excelResponse } from '@/modules/reports/excel'
import { getSession }                  from '@/lib/auth'
import {
  getQualificationStatusBoard,
} from '@/modules/reports'
import { PERMISSIONS, hasAnyRole, canViewReviewerQualifications } from '@/lib/permissions'
import { parseKind } from '@/modules/qualification/kinds'
import { readArchivedParam } from '@/lib/archive'
import { resolveScopeFilter }      from '@/lib/subordinates'
import { formatDate }              from '@/lib/utils'
import { QualificationStatusPdf }  from '@/modules/reports/pdf/QualificationStatusPdf'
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
  const kind             = parseKind(searchParams.get('type'))
  const isReviewer       = kind === 'REVIEWER'

  // Reviewer qualification report — Viewer and QA department only
  if (isReviewer && !canViewReviewerQualifications(session.user)) {
    return NextResponse.json(
      { message: 'Only the Viewer and QA department can see reviewer qualifications.' },
      { status: 403 }
    )
  }
  const { archived, denied } = readArchivedParam(session.user, searchParams)
  if (denied) return denied

  const subordinateIds   = await resolveScopeFilter(session.user, searchParams.get('scope'))
  const fileBase         = `${isReviewer ? 'reviewer' : 'analyst'}-qualification-status${archived ? '-archived' : ''}`

  const rows = await getQualificationStatusBoard({
    type:         kind,
    archived,
    departmentId: searchParams.get('departmentId') ?? undefined,
    unitId:       searchParams.get('unitId')       ?? undefined,
    sectionId:    searchParams.get('sectionId')    ?? undefined,
    status:       searchParams.get('status') ?? undefined,
    subordinateIds,
  })

  if (format === 'csv') {
    const exportDenied = await requireExportJustification(req, session.user, { report: `${kind === 'REVIEWER' ? 'Reviewer' : 'Analyst'} Qualification Status`, format: 'EXCEL' })
    if (exportDenied) return exportDenied
    const headers = isReviewer
      ? ['Employee ID', 'Name', 'Department', 'Status', 'Outcome', 'Reviewed by', 'Approved date', 'Certificate no.']
      : ['Employee ID', 'Name', 'Department', 'Technique', 'Status', 'Outcome', 'Approved date', 'Certificate no.']
    const csvRows = rows.map((r) => [
      r.person.employeeId,
      r.person.name,
      r.person.department ?? '',
      ...(isReviewer ? [] : [r.technique]),
      r.status,
      r.outcome          ?? '',
      ...(isReviewer ? [r.reviewedBy ?? ''] : []),
      (r.approvedAt ? formatDate(r.approvedAt) : ''),
      r.certNumber ?? '',
    ])

    return excelResponse(headers, csvRows, `${fileBase}`, 'Qualification Status')
  }

  if (format === 'pdf') {
    const exportDenied = await requireExportJustification(req, session.user, { report: `${kind === 'REVIEWER' ? 'Reviewer' : 'Analyst'} Qualification Status`, format: 'PDF' })
    if (exportDenied) return exportDenied
    const buffer = await renderReportPdf(
      QualificationStatusPdf({
        rows,
        preparedByName: session.user.name,
        preparedDate:   formatDate(new Date()),
        kind,
        archived,
      })
    )
    return new NextResponse(buffer, {
      headers: {
        'Content-Type':        'application/pdf',
        'Content-Disposition': `attachment; filename="${fileBase}.pdf"`,
      },
    })
  }

  return NextResponse.json({ rows })
}