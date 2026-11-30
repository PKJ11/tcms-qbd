import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getScannedDocumentUrl } from '@/modules/qualification'
import { canViewQualificationRecord } from '@/lib/qualification-access'

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string; docId: string } }
) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }

  // The document must belong to the qualification in the URL
  const doc = await prisma.scannedDocument.findUnique({
    where:  { id: params.docId },
    select: { qualificationId: true, qualification: { select: { personId: true } } },
  })
  if (!doc || doc.qualificationId !== params.id) {
    return NextResponse.json({ message: 'Document not found' }, { status: 404 })
  }

  // Same visibility as the qualification record itself
  const parties = await prisma.qualificationRecord.findUnique({
    where:  { id: params.id },
    select: {
      type:        true,
      person:      { select: { id: true } },
      initiatedBy: { select: { id: true } },
      supervisor:  { select: { id: true } },
      signatories: { select: { signedBy: { select: { id: true } }, assignedTo: { select: { id: true } } } },
    },
  })
  if (!parties || !canViewQualificationRecord(session.user, parties)) {
    return NextResponse.json({ message: 'You do not have access to this document' }, { status: 403 })
  }

  try {
    const url = await getScannedDocumentUrl(params.docId)
    return NextResponse.json({ url })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get URL'
    return NextResponse.json({ message }, { status: 400 })
  }
}
