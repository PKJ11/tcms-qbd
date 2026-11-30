import { NextRequest, NextResponse }    from 'next/server'
import { requireExportJustification } from '@/lib/export-audit'
import { getSession }                   from '@/lib/auth'
import { getQualificationById }         from '@/modules/qualification'
import { canViewQualificationRecord }   from '@/lib/qualification-access'
import { QualificationCertificatePdf }  from '@/modules/reports/pdf/QualificationCertificatePdf'
import { renderReportPdf }              from '@/modules/reports/pdf/render'

// Printable certificate of an approved qualification (issued only after the
// final sign-off).
export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }

  const qualification = await getQualificationById(params.id)
  if (!qualification) {
    return NextResponse.json({ message: 'Not found' }, { status: 404 })
  }
  if (!canViewQualificationRecord(session.user, qualification)) {
    return NextResponse.json({ message: 'You do not have access to this qualification record' }, { status: 403 })
  }
  if (qualification.status !== 'APPROVED' || !qualification.certificate) {
    return NextResponse.json(
      { message: 'A certificate is available only after QC sign-off and QA final approval' },
      { status: 400 }
    )
  }

  const exportDenied = await requireExportJustification(_req, session.user, {
    report: 'Qualification Certificate', format: 'PDF', recordId: params.id,
  })
  if (exportDenied) return exportDenied

  const buffer = await renderReportPdf(
    QualificationCertificatePdf({
      qual: { ...qualification, certificate: qualification.certificate },
      printedByName: session.user.name,
    })
  )
  return new NextResponse(buffer, {
    headers: {
      'Content-Type':        'application/pdf',
      'Content-Disposition': `inline; filename="certificate-${qualification.certificate.certNumber}.pdf"`,
    },
  })
}
