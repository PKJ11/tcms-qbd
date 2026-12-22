import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { getMaterialPreview } from '@/modules/content'
import { assertMaterialNotLocked, MaterialLockedError } from '@/modules/assessment/session'

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string; versionId: string } }
) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }

  try {
    // Locked for this user while their test on the topic is open
    await assertMaterialNotLocked(session.user.id, params.id)
    const preview = await getMaterialPreview(params.id, params.versionId, session.user.id)
    return NextResponse.json(preview)

  } catch (error) {
    if (error instanceof MaterialLockedError) {
      return NextResponse.json({ message: error.message, locked: true }, { status: 423 })
    }
    const message = error instanceof Error ? error.message : 'Failed to load preview'
    return NextResponse.json({ message }, { status: 400 })
  }
}
