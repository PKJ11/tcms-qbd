// Active test sessions — lock the trainee's material while a test is open.
//
// A session is opened when a trainee starts a test and closed when they
// submit it. While it is open, that trainee (same user id, any tab, any
// browser) cannot open any training material of the topic under test; other
// users are not affected. A test that is left (tab closed, page left) or that
// runs past SESSION_MINUTES is recorded as a failed attempt.
//
// Plain server module (no 'use server'): nothing here is a callable action.

import { prisma }        from '@/lib/prisma'
import { logAuditEvent } from '@/modules/audit-trail'
import { handleNeedsRetraining } from './outcome'

export const SESSION_MINUTES = 30

export type SessionEndReason = 'SUBMITTED' | 'ABANDONED' | 'EXPIRED'

export class MaterialLockedError extends Error {
  constructor() {
    super('This material is locked while your test for this training is in progress. Submit the test to unlock it.')
    this.name = 'MaterialLockedError'
  }
}

// Open, unexpired session of an assignment, if any.
export async function getOpenSession(assignmentId: string) {
  return prisma.assessmentSession.findFirst({
    where:   { assignmentId, endedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { startedAt: 'desc' },
  })
}

export async function openSession(input: {
  assignmentId: string; personId: string; topicId: string; attemptNo: number
}) {
  const now = new Date()
  return prisma.assessmentSession.create({
    data: {
      ...input,
      startedAt: now,
      expiresAt: new Date(now.getTime() + SESSION_MINUTES * 60_000),
    },
  })
}

// Close a session as submitted. Returns false when it was already closed
// (double submit, or it expired / was abandoned meanwhile).
export async function closeSessionSubmitted(sessionId: string): Promise<boolean> {
  const r = await prisma.assessmentSession.updateMany({
    where: { id: sessionId, endedAt: null },
    data:  { endedAt: new Date(), endReason: 'SUBMITTED' },
  })
  return r.count === 1
}

// Record a session that was not submitted as a failed attempt (score 0) and
// close it. Safe to call twice: only the call that claims the session records
// the attempt.
async function failSession(sessionId: string, reason: 'ABANDONED' | 'EXPIRED'): Promise<boolean> {
  const session = await prisma.assessmentSession.findUnique({ where: { id: sessionId } })
  if (!session || session.endedAt) return false

  const assignment = await prisma.trainingAssignment.findUnique({
    where:  { id: session.assignmentId },
    select: {
      id: true, personId: true, topicId: true, status: true, questionBankVersionId: true,
      questionBankVersion: { select: { bank: { select: { id: true, maxAttempts: true } } } },
    },
  })

  const bank    = assignment?.questionBankVersion?.bank
  const outcome = bank && session.attemptNo >= bank.maxAttempts ? 'NEEDS_RETRAINING' : 'FAIL'

  // Claim the session and record the attempt together: only the call that
  // claims it records anything, and a failure leaves the session open.
  const recorded = await prisma.$transaction(async (tx) => {
    const claimed = await tx.assessmentSession.updateMany({
      where: { id: sessionId, endedAt: null },
      data:  { endedAt: new Date(), endReason: reason },
    })
    if (claimed.count === 0) return null

    // Nothing to record against (training withdrawn / already finished, or
    // no question version) — the session is just closed.
    if (!assignment || !bank || ['COMPLETED', 'FAILED', 'CANCELLED'].includes(assignment.status)) {
      return false
    }
    const already = await tx.assessmentAttempt.count({ where: { assignmentId: assignment.id } })
    if (already >= session.attemptNo) return false        // this attempt was recorded already

    await tx.assessmentAttempt.create({
      data: {
        personId:      assignment.personId,
        bankId:        bank.id,
        bankVersionId: assignment.questionBankVersionId!,
        assignmentId:  assignment.id,
        attemptNo:     session.attemptNo,
        score:         0,
        outcome,
        answers:       {},
        startedAt:     session.startedAt,
        submittedAt:   new Date(),
      },
    })
    if (outcome === 'NEEDS_RETRAINING') {
      await handleNeedsRetraining(tx, {
        assignmentId: assignment.id,
        personId:     assignment.personId,
        topicId:      assignment.topicId,
        maxAttempts:  bank.maxAttempts,
      })
    } else {
      await tx.trainingAssignment.update({
        where: { id: assignment.id },
        data:  { status: 'IN_PROGRESS' },
      })
    }
    return true
  })
  if (recorded === null) return false
  if (!recorded || !assignment) return true

  const why = reason === 'EXPIRED'
    ? `not submitted within ${SESSION_MINUTES} minutes`
    : 'test left or closed before submitting'
  await logAuditEvent({
    userId:        assignment.personId,
    action:        'CREATE',
    module:        'ASSESSMENT',
    recordId:      assignment.id,
    recordType:    'AssessmentAttempt',
    beforeValue:   null,
    afterValue:    { attemptNo: session.attemptNo, score: 0, outcome, reason },
    justification: `Assessment attempt ${session.attemptNo} recorded as failed — ${why}`,
  })
  return true
}

// The trainee left the test page or closed the tab.
export async function abandonSession(assignmentId: string, personId: string): Promise<boolean> {
  const open = await prisma.assessmentSession.findFirst({
    where: { assignmentId, personId, endedAt: null },
  })
  if (!open) return false
  return failSession(open.id, 'ABANDONED')
}

// Record every open session that has run out of time. Narrow it to one
// person or assignment where the caller only needs those.
export async function finaliseExpiredSessions(filter: { personId?: string; assignmentId?: string } = {}) {
  const expired = await prisma.assessmentSession.findMany({
    where:  { endedAt: null, expiresAt: { lte: new Date() }, ...filter },
    select: { id: true },
  })
  let n = 0
  for (const s of expired) if (await failSession(s.id, 'EXPIRED')) n++
  return n
}

// Topic ids this person currently has an open test for.
export async function lockedTopicIdsFor(personId: string): Promise<string[]> {
  await finaliseExpiredSessions({ personId })
  const open = await prisma.assessmentSession.findMany({
    where:  { personId, endedAt: null },
    select: { topicId: true },
  })
  return [...new Set(open.map((s) => s.topicId))]
}

// Throws MaterialLockedError when this person has an open test on the topic
// the material belongs to.
export async function assertMaterialNotLocked(personId: string, materialId: string) {
  const locked = await lockedTopicIdsFor(personId)
  if (locked.length === 0) return
  const material = await prisma.trainingMaterial.findUnique({
    where:  { id: materialId },
    select: { topicId: true },
  })
  if (material && locked.includes(material.topicId)) throw new MaterialLockedError()
}

// Background sweep — started from instrumentation.ts.
declare global {
  // eslint-disable-next-line no-var
  var __tcmsAssessmentSessionTimer: ReturnType<typeof setInterval> | undefined
}

export function startAssessmentSessionSweeper() {
  if (globalThis.__tcmsAssessmentSessionTimer) return
  const tick = async () => {
    try {
      const n = await finaliseExpiredSessions()
      // eslint-disable-next-line no-console
      if (n > 0) console.log(`[assessment-sessions] ${n} expired test(s) recorded as failed`)
    } catch (error) {
      console.error('[assessment-sessions] sweep failed', error)
    }
  }
  globalThis.__tcmsAssessmentSessionTimer = setInterval(tick, 60_000)
}
