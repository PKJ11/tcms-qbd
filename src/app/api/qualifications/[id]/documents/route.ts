import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { uploadScannedDocument } from '@/modules/qualification'
import { prisma } from '@/lib/prisma'
import { canManageQualifications } from '@/lib/permissions'
import { canViewQualificationRecord } from '@/lib/qualification-access'

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }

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
    return NextResponse.json({ message: 'You do not have access to this qualification record' }, { status: 403 })
  }

  const documents = await prisma.scannedDocument.findMany({
    where:   { qualificationId: params.id },
    select:  {
      id:          true,
      fileName:    true,
      fileType:    true,
      description: true,
      uploadedAt:  true,
      uploadedBy:  { select: { id: true, name: true } },
      removedAt:     true,
      removedReason: true,
      removedBy:     { select: { id: true, name: true } },
    },
    orderBy: { uploadedAt: 'desc' },
  })

  return NextResponse.json({ documents })
}

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await getSession()

  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }
  if (!canManageQualifications(session.user)) {
    return NextResponse.json({ message: 'You do not have permission to perform this action.' }, { status: 403 })
  }

  try {
    const formData    = await req.formData()
    const file        = formData.get('file')        as File   | null
    const description = formData.get('description') as string | null

    if (!file || !description) {
      return NextResponse.json(
        { message: 'File and description are required' },
        { status: 400 }
      )
    }

    const arrayBuffer = await file.arrayBuffer()
    const buffer      = Buffer.from(arrayBuffer)

    const doc = await uploadScannedDocument(
      params.id,
      buffer,
      file.name,
      file.size,
      file.name.split('.').pop() ?? 'pdf',
      description,
      session.user.id
    )

    return NextResponse.json({ doc }, { status: 201 })

  } catch (error) {
    const message = error instanceof Error ? error.message : 'Upload failed'
    return NextResponse.json({ message }, { status: 400 })
  }
}