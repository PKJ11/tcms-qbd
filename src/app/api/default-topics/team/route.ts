import { NextResponse } from 'next/server'
import { getSession }   from '@/lib/auth'
import { getTeamOverview } from '@/modules/default-topics'
import { PERMISSIONS, hasAnyRole } from '@/lib/permissions'

// Trainer's full reporting chain (direct + indirect reports), grouped by
// department, for the "My Team" tab's interactive view + chart.
export async function GET() {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }
  if (!hasAnyRole(session.user, PERMISSIONS.MANAGE_DEFAULT_TOPICS)) {
    return NextResponse.json({ message: 'You do not have permission to perform this action.' }, { status: 403 })
  }

  const overview = await getTeamOverview(session.user.id)
  return NextResponse.json(overview)
}
