import { NextRequest, NextResponse } from 'next/server'
import { getSession }            from '@/lib/auth'
import { removeScannedDocument } from '@/modules/qualification'
import { canManageQualifications } from '@/lib/permissions'

// Remove an evidence document (soft removal — kept in the record's history).
// Allowed for QA department Trainer/Trainee while the record is returned for
// changes, or in progress with no sign-off yet.
export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string; docId: string } }
) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }
  if (!canManageQualifications(session.user)) {
    return NextResponse.json({ message: 'You do not have permission to perform this action.' }, { status: 403 })
  }

  const { reason } = await req.json().catch(() => ({ reason: '' }))
  if (!reason) {
    return NextResponse.json({ message: 'A reason is required to remove a document' }, { status: 400 })
  }

  try {
    await removeScannedDocument(params.id, params.docId, reason, session.user.id)
    return NextResponse.json({ message: 'Document removed' })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to remove document'
    return NextResponse.json({ message }, { status: 400 })
  }
}
