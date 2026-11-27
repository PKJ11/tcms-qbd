import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'

// A trainee flagged after repeated retraining failures (job-reassignment review,
// SOP QbD-QA-SOP-007 Section 5.11) is reviewed and resolved by the RESPECTIVE
// Trainer — not by the Administrator. The respective Trainers of a flagged
// trainee are the active Trainers who
//   - assigned that trainee the training on the flagged topic, or
//   - belong to the same department as the trainee.

type Db = Pick<Prisma.TransactionClient, 'person' | 'trainingAssignment'>

export async function getRespectiveTrainerIds(
  db: Db,
  personId: string,
  topicId: string | null
): Promise<string[]> {
  const person = await db.person.findUnique({
    where:  { id: personId },
    select: { departmentId: true },
  })
  if (!person) return []

  const assignedBy = topicId
    ? await db.trainingAssignment.findMany({
        where:    { personId, topicId },
        select:   { assignedById: true },
        distinct: ['assignedById'],
      })
    : []

  const trainers = await db.person.findMany({
    where: {
      isActive: true,
      id:       { not: personId },
      roles:    { some: { role: 'TRAINER' } },
      OR: [
        { departmentId: person.departmentId },
        { id: { in: assignedBy.map((a) => a.assignedById) } },
      ],
    },
    select: { id: true },
  })
  return trainers.map((t) => t.id)
}

export async function isRespectiveTrainer(
  trainerId: string,
  personId: string,
  topicId: string | null
): Promise<boolean> {
  const ids = await getRespectiveTrainerIds(prisma, personId, topicId)
  return ids.includes(trainerId)
}
