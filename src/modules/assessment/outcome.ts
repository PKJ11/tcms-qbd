// Outcome handling shared by written tests (submitted or abandoned) and
// oral assessments. A plain server module (no 'use server') so these helpers
// are never exposed as callable server actions.

import type { Prisma } from '@prisma/client'
import { getRespectiveTrainerIds } from '@/lib/flagged-persons'

// ── Exhausted all assessment attempts (written or oral) ───────────
// The system NEVER auto-creates the next training. The failed assignment
// is marked FAILED and everyone is notified — a Trainer reviews and
// assigns retraining manually if appropriate. Once three retraining
// cycles have themselves been failed, the person is flagged for
// job-reassignment review per SOP QbD-QA-SOP-007 Section 5.11.
export async function handleNeedsRetraining(
  tx:   Prisma.TransactionClient,
  opts: { assignmentId: string; personId: string; topicId: string; maxAttempts: number }
) {
  await tx.trainingAssignment.update({
    where: { id: opts.assignmentId },
    data:  { status: 'FAILED' },
  })

  // Failed training cycles so far for this person+topic (this one included).
  // Only FAILED Schedule assignments count — a cycle the person passed
  // (COMPLETED) is not a failed retraining cycle.
  const totalRetrain = await tx.trainingAssignment.count({
    where: {
      personId: opts.personId,
      topicId:  opts.topicId,
      trigger:  'SCHEDULE',
      status:   'FAILED',
    },
  })

  const [person, topic] = await Promise.all([
    tx.person.findUnique({ where: { id: opts.personId }, select: { name: true, employeeId: true } }),
    tx.trainingTopic.findUnique({ where: { id: opts.topicId }, select: { name: true } }),
  ])

  const trainers = await tx.person.findMany({
    where:  { isActive: true, roles: { some: { role: 'TRAINER' } } },
    select: { id: true },
  })

  if (totalRetrain >= 3) {
    // ── 3 cycles exhausted — flag person for job-reassignment review ──
    await tx.person.update({
      where: { id: opts.personId },
      data:  {
        flaggedForJobReassignment: true,
        flaggedAt:      new Date(),
        flagTopicId:    opts.topicId,
        flagCycleCount: totalRetrain,
        flagReason:     `${person?.name ?? 'This analyst'} (${person?.employeeId}) failed "${topic?.name}" training after ${totalRetrain} complete retraining cycles. Job reassignment review required per SOP QbD-QA-SOP-007 Section 5.11.`,
        resolvedAt:       null,
        resolvedById:     null,
        resolutionAction: null,
        resolutionNotes:  null,
      },
    })

    await tx.notification.create({
      data: {
        personId: opts.personId,
        type:     'RETRAINING',
        channel:  'IN_APP',
        title:    'Training escalated to Trainer',
        message:  `You have been unable to achieve competency on "${topic?.name}" after ${totalRetrain} retraining cycles. Your Trainer has been notified and will contact you regarding your job responsibilities.`,
      },
    })

    // Only the respective Trainers review and resolve the flag
    const respective = await getRespectiveTrainerIds(tx, opts.personId, opts.topicId)
    if (respective.length > 0) {
      await tx.notification.createMany({
        data: respective.map((id) => ({
          personId: id,
          type:     'RETRAINING' as const,
          channel:  'IN_APP'     as const,
          title:    `Job reassignment review — ${person?.name} (${person?.employeeId})`,
          link:     '/escalations',
          message:  `${person?.name} has failed "${topic?.name}" training after ${totalRetrain} complete retraining cycles. Per SOP QbD-QA-SOP-007 Section 5.11, job responsibilities must be reviewed. Go to Escalations to take action.`,
        })),
      })
    }
    return
  }

  // ── Under 3 cycles — NOTIFY ONLY. No assignment is created; a Trainer
  // assigns retraining manually if it is warranted. ──
  await tx.notification.create({
    data: {
      personId: opts.personId,
      type:     'RETRAINING',
      channel:  'IN_APP',
      title:    'Assessment not passed',
      message:  `You did not pass "${topic?.name}" after ${opts.maxAttempts} attempts. Your Trainer has been notified and will review whether retraining is assigned — no new assignment has been created automatically.`,
    },
  })

  if (trainers.length > 0) {
    await tx.notification.createMany({
      data: trainers.map((th) => ({
        personId: th.id,
        type:     'RETRAINING' as const,
        channel:  'IN_APP'     as const,
        title:    `Retraining review — ${person?.name} (${person?.employeeId})`,
        message:  `${person?.name} (${person?.employeeId}) failed "${topic?.name}" after ${opts.maxAttempts} attempts. This would be retraining cycle ${totalRetrain + 1} of 3. Review and assign a retraining if appropriate — the system no longer creates it automatically.`,
      })),
    })
  }
}
