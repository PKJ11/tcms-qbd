import { NextRequest, NextResponse } from 'next/server'
import { getSession }   from '@/lib/auth'
import { updateDefaultTopicListTopics, renameDefaultTopicList, deactivateDefaultTopicList } from '@/modules/default-topics'
import { PERMISSIONS, hasAnyRole } from '@/lib/permissions'

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession()

  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }
  if (!hasAnyRole(session.user, PERMISSIONS.MANAGE_DEFAULT_TOPICS)) {
    return NextResponse.json({ message: 'You do not have permission to perform this action.' }, { status: 403 })
  }

  const body = await req.json()
  const { justification, name, topicIds } = body

  if (!justification) {
    return NextResponse.json(
      { message: 'Justification is required' },
      { status: 400 }
    )
  }

  try {
    if (typeof name === 'string') {
      const group = await renameDefaultTopicList(params.id, name, justification, session.user.id)
      return NextResponse.json({ group })
    }

    const group = await updateDefaultTopicListTopics(params.id, { topicIds: topicIds ?? [] }, justification, session.user.id)
    return NextResponse.json({ group })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update default topics list'
    return NextResponse.json({ message }, { status: 400 })
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession()

  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }
  if (!hasAnyRole(session.user, PERMISSIONS.MANAGE_DEFAULT_TOPICS)) {
    return NextResponse.json({ message: 'You do not have permission to perform this action.' }, { status: 403 })
  }

  const { searchParams } = new URL(req.url)
  const justification = searchParams.get('justification')

  if (!justification) {
    return NextResponse.json(
      { message: 'Justification is required' },
      { status: 400 }
    )
  }

  try {
    const group = await deactivateDefaultTopicList(params.id, justification, session.user.id)
    return NextResponse.json({ group })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to deactivate default topics list'
    return NextResponse.json({ message }, { status: 400 })
  }
}
