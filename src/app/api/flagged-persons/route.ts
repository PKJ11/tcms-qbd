import { NextResponse }  from 'next/server'
import { getSession }    from '@/lib/auth'
import { prisma }        from '@/lib/prisma'
import { hasRole } from '@/lib/permissions'
import { getRespectiveTrainerIds } from '@/lib/flagged-persons'

// Flagged trainees (job-reassignment review) — listed only for their respective Trainer.
export async function GET() {
  const session = await getSession()

  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }
  if (!hasRole(session.user, 'TRAINER')) {
    return NextResponse.json({ message: 'You do not have permission to perform this action.' }, { status: 403 })
  }

  const flagged = await prisma.person.findMany({
    where:  { flaggedForJobReassignment: true },
    select: { id: true, flagTopicId: true },
  })
  const mine: string[] = []
  for (const f of flagged) {
    const trainerIds = await getRespectiveTrainerIds(prisma, f.id, f.flagTopicId)
    if (trainerIds.includes(session.user.id)) mine.push(f.id)
  }

  const persons = await prisma.person.findMany({
    where: { id: { in: mine }, flaggedForJobReassignment: true },
    select: {
      id:             true,
      name:           true,
      employeeId:     true,
      designation:    true,
      flaggedAt:      true,
      flagReason:     true,
      flagCycleCount: true,
      flagTopicId:    true,
      department:     { select: { name: true } },
      manager:        { select: { name: true } },
    },
    orderBy: { flaggedAt: 'desc' },
  })

  // Fetch topic names for each flagged person
  const topicIds = persons
    .map((p) => p.flagTopicId)
    .filter((id): id is string => !!id)

  const topics = topicIds.length > 0
    ? await prisma.trainingTopic.findMany({
        where:  { id: { in: topicIds } },
        select: { id: true, name: true },
      })
    : []

  const topicMap = new Map(topics.map((t) => [t.id, t.name]))

  const enriched = persons.map((p) => ({
    ...p,
    flagTopicName: p.flagTopicId ? topicMap.get(p.flagTopicId) ?? null : null,
  }))

  return NextResponse.json({ persons: enriched })
}