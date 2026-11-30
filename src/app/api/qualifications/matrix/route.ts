import { NextRequest, NextResponse }   from 'next/server'
import { requireExportJustification } from '@/lib/export-audit'
import { getSession }                  from '@/lib/auth'
import { getCompetencyMatrix }         from '@/modules/qualification'
import { hasOrgWideQualificationAccess } from '@/lib/qualification-access'
import { formatDate }                  from '@/lib/utils'
import { CompetencyMatrixPdf }         from '@/modules/reports/pdf/CompetencyMatrixPdf'
import { renderReportPdf }             from '@/modules/reports/pdf/render'

export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }

  const { searchParams } = new URL(req.url)
  const format = searchParams.get('format')

  // Trainers / Guest Trainers / Viewer: organisation-wide. Trainees: own row only.
  const matrix = hasOrgWideQualificationAccess(session.user)
    ? await getCompetencyMatrix({ departmentId: searchParams.get('departmentId') ?? undefined })
    : await getCompetencyMatrix({ subordinateIds: [session.user.id] })

  if (format === 'pdf') {
    const exportDenied = await requireExportJustification(req, session.user, { report: 'Competency Matrix', format: 'PDF' })
    if (exportDenied) return exportDenied
    const buffer = await renderReportPdf(
      CompetencyMatrixPdf({
        persons:    matrix.persons,
        techniques: matrix.techniques,
        preparedByName: session.user.name,
        preparedDate:   formatDate(new Date()),
      })
    )
    return new NextResponse(buffer, {
      headers: {
        'Content-Type':        'application/pdf',
        'Content-Disposition': 'attachment; filename="competency-matrix.pdf"',
      },
    })
  }

  return NextResponse.json(matrix)
}