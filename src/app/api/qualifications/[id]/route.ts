import { NextRequest, NextResponse } from 'next/server'
import { requireExportJustification } from '@/lib/export-audit'
import { getSession } from '@/lib/auth'
import {
  getQualificationById,
  signQualification,
  rejectQualification,
  returnQualification,
  resubmitQualification,
} from '@/modules/qualification'
import { canManageQualifications } from '@/lib/permissions'
import { canViewQualificationRecord } from '@/lib/qualification-access'
import { formatDate } from '@/lib/utils'
import { QualificationRecordPdf } from '@/modules/reports/pdf/QualificationRecordPdf'
import { renderReportPdf } from '@/modules/reports/pdf/render'

export async function GET(
  req: NextRequest,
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

  const format = req.nextUrl.searchParams.get('format')

  if (format === 'pdf') {
    const exportDenied = await requireExportJustification(req, session.user, { report: 'Qualification Record', format: 'PDF', recordId: params.id })
    if (exportDenied) return exportDenied
    const buffer = await renderReportPdf(
      QualificationRecordPdf({
        qual: qualification,
        preparedByName: session.user.name,
        preparedDate:   formatDate(new Date()),
      })
    )
    return new NextResponse(buffer, {
      headers: {
        'Content-Type':        'application/pdf',
        'Content-Disposition': `attachment; filename="qualification-${params.id}.pdf"`,
      },
    })
  }

  return NextResponse.json({ qualification })
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }

  const body = await req.json()
  const { justification, action, password, nextAssigneeId, changesRequired } = body

  if (!justification) {
    return NextResponse.json(
      { message: 'Justification is required' },
      { status: 400 }
    )
  }

  try {
    if (action === 'sign') {
      if (!password) {
        return NextResponse.json(
          { message: 'Password is required to sign off' },
          { status: 400 }
        )
      }
      const result = await signQualification(params.id, justification, password, session.user.id, nextAssigneeId)
      return NextResponse.json({
        message:      result.willApprove ? 'Qualification fully approved' : 'Step signed successfully',
        fullyApproved: result.willApprove,
      })
    }

    // Approver decisions other than "approve" — the assigned approver of the
    // current step only (checked in the action), password as e-signature.
    if (action === 'return' || action === 'reject') {
      if (!password) {
        return NextResponse.json({ message: 'Password is required' }, { status: 400 })
      }
      if (action === 'return') {
        if (!changesRequired) {
          return NextResponse.json({ message: 'Describe the changes required' }, { status: 400 })
        }
        await returnQualification(params.id, justification, changesRequired, password, session.user.id)
        return NextResponse.json({ message: 'Qualification returned for changes' })
      }
      await rejectQualification(params.id, justification, password, session.user.id)
      return NextResponse.json({ message: 'Qualification rejected' })
    }

    // Creator side — resubmit a returned record (QA department Trainer/Trainee)
    if (action === 'resubmit') {
      if (!canManageQualifications(session.user)) {
        return NextResponse.json({ message: 'You do not have permission to perform this action.' }, { status: 403 })
      }
      await resubmitQualification(params.id, justification, session.user.id)
      return NextResponse.json({ message: 'Qualification resubmitted' })
    }

    return NextResponse.json({ message: 'Unknown action' }, { status: 400 })

  } catch (error) {
    const message = error instanceof Error ? error.message : 'Operation failed'
    return NextResponse.json({ message }, { status: 400 })
  }
}