import { NextRequest, NextResponse } from 'next/server'
import { getSession }   from '@/lib/auth'
import { getDefaultTopicLists, createDefaultTopicList } from '@/modules/default-topics'
import { PERMISSIONS, hasAnyRole } from '@/lib/permissions'

export async function GET() {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }
  if (!hasAnyRole(session.user, PERMISSIONS.MANAGE_DEFAULT_TOPICS)) {
    return NextResponse.json({ message: 'You do not have permission to perform this action.' }, { status: 403 })
  }

  const groups = await getDefaultTopicLists(session.user.id)
  return NextResponse.json({ groups })
}

export async function POST(req: NextRequest) {
  const session = await getSession()

  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }
  if (!hasAnyRole(session.user, PERMISSIONS.MANAGE_DEFAULT_TOPICS)) {
    return NextResponse.json({ message: 'You do not have permission to perform this action.' }, { status: 403 })
  }

  const body = await req.json()
  const { justification, ...input } = body

  if (!justification) {
    return NextResponse.json(
      { message: 'Justification is required' },
      { status: 400 }
    )
  }

  try {
    const group = await createDefaultTopicList(input, justification, session.user.id)
    return NextResponse.json({ group }, { status: 201 })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create default topics list'
    return NextResponse.json({ message }, { status: 400 })
  }
}
