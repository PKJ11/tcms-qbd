import { NextResponse } from 'next/server'
import { getSession }   from '@/lib/auth'
import { getActiveTopicsForGrouping, getMyGroupingScope } from '@/modules/default-topics'
import { PERMISSIONS, hasAnyRole } from '@/lib/permissions'

// Dropdown/palette data for the Default Topics builder — active topics plus
// the trainer's own department/unit ("their team") + that unit's sections.
export async function GET() {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }
  if (!hasAnyRole(session.user, PERMISSIONS.MANAGE_DEFAULT_TOPICS)) {
    return NextResponse.json({ message: 'You do not have permission to perform this action.' }, { status: 403 })
  }

  const [topics, scope] = await Promise.all([
    getActiveTopicsForGrouping(),
    getMyGroupingScope(session.user.id),
  ])

  return NextResponse.json({ topics, scope })
}
