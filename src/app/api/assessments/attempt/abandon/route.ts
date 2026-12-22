import { NextRequest, NextResponse } from 'next/server'
import { getSession }     from '@/lib/auth'
import { abandonSession } from '@/modules/assessment/session'

// Called (usually by navigator.sendBeacon) when a trainee leaves or closes an
// open test. The attempt is recorded as failed and the material unlocks.
export async function POST(req: NextRequest) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }

  let assignmentId: unknown
  try {
    // sendBeacon posts the JSON as text/plain
    assignmentId = JSON.parse(await req.text())?.assignmentId
  } catch {
    assignmentId = undefined
  }
  if (typeof assignmentId !== 'string' || !assignmentId) {
    return NextResponse.json({ message: 'assignmentId required' }, { status: 400 })
  }

  const recorded = await abandonSession(assignmentId, session.user.id)
  return NextResponse.json({ recorded })
}
