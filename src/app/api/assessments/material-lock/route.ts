import { NextRequest, NextResponse } from 'next/server'
import { getSession }          from '@/lib/auth'
import { prisma }              from '@/lib/prisma'
import { lockedTopicIdsFor }   from '@/modules/assessment/session'

// Is this material locked for the signed-in user because they have a test
// open on its topic? Polled by open material viewers so a document opened
// before the test started is hidden as soon as the test begins.
export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }
  const materialId = req.nextUrl.searchParams.get('materialId')
  if (!materialId) return NextResponse.json({ message: 'materialId required' }, { status: 400 })

  const locked = await lockedTopicIdsFor(session.user.id)
  if (locked.length === 0) return NextResponse.json({ locked: false })
  const material = await prisma.trainingMaterial.findUnique({
    where:  { id: materialId },
    select: { topicId: true },
  })
  return NextResponse.json({ locked: !!material && locked.includes(material.topicId) })
}
