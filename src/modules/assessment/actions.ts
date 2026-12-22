'use server'

import { prisma }        from '@/lib/prisma'
import { logAuditEvent } from '@/modules/audit-trail'
import { hasAnyRole }    from '@/lib/permissions'
import {
  createQuestionBankSchema,
  submitAttemptSchema,
} from './schema'
import type {
  CreateQuestionBankInput,
  SubmitAttemptInput,
  QuestionItemSafe,
  AttemptResult,
} from './types'
import type { Prisma } from '@prisma/client'
import { assertTopicContentAccess } from '@/modules/topics'
import { PASSING_PERCENTAGE, QUESTIONS_PER_ATTEMPT, MAX_ATTEMPTS } from './constants'
import { selectAttemptQuestions } from './selection'
import { handleNeedsRetraining } from './outcome'
import {
  getOpenSession, openSession, closeSessionSubmitted, finaliseExpiredSessions,
} from './session'

// Resolve the question bank from the version pinned on an assignment. The
// client also sends a bankId; it must match, but is never used to look the
// bank up, so a trainee can't borrow another bank's attempt limit or pass mark.
async function getPinnedBank(pinnedVersionId: string, clientBankId?: string) {
  const version = await prisma.questionBankVersion.findUnique({
    where:  { id: pinnedVersionId },
    select: {
      bank: {
        select: {
          id: true, passingPercentage: true, questionsPerAttempt: true,
          maxAttempts: true, isActive: true,
        },
      },
    },
  })
  if (!version) throw new Error('Questions not found')
  if (clientBankId && clientBankId !== version.bank.id) {
    throw new Error('This assessment does not belong to the assignment')
  }
  return version.bank
}

// ─────────────────────────────────────────────────────────────────
// QUESTION BANK MANAGEMENT
// ─────────────────────────────────────────────────────────────────

export async function getQuestionBankByTopic(topicId: string) {
  return prisma.questionBank.findUnique({
    where:  { topicId },
    select: {
      id:                  true,
      topicId:             true,
      passingPercentage:   true,
      questionsPerAttempt: true,
      maxAttempts:         true,
      isActive:            true,
      topic:               { select: { id: true, name: true } },
      currentVersionId:    true,
      currentVersion: {
        select: {
          id:           true,
          versionNo:    true,
          versionLabel: true,
          createdAt:    true,
          createdBy:    { select: { id: true, name: true } },
          questions:    { orderBy: { createdAt: 'asc' } },
        },
      },
    },
  })
}

export async function createQuestionBank(
  input:         CreateQuestionBankInput,
  justification: string,
  actorId:       string
) {
  const parsed = createQuestionBankSchema.safeParse(input)
  if (!parsed.success) throw new Error(parsed.error.message)
  const questions = parsed.data.questions

  const topic = await prisma.trainingTopic.findUnique({
    where:  { id: input.topicId },
    select: { id: true, name: true },
  })
  if (!topic) throw new Error('Topic not found')

  await assertTopicContentAccess(input.topicId, actorId)

  const existing = await prisma.questionBank.findUnique({
    where: { topicId: input.topicId },
  })
  if (existing) throw new Error('Questions already exist for this topic')

  // A bank is never created empty — it's created together with its first
  // version (1.0) and the questions staged for it, all in one transaction.
  // The working set is seeded from that same version so editing continues
  // seamlessly afterwards, exactly as it would after any later save.
  const bank = await prisma.$transaction(async (tx) => {
    const created = await tx.questionBank.create({
      data: {
        topicId:             input.topicId,
        passingPercentage:   PASSING_PERCENTAGE,
        questionsPerAttempt: QUESTIONS_PER_ATTEMPT,
        maxAttempts:         MAX_ATTEMPTS,
      },
    })

    const version = await tx.questionBankVersion.create({
      data: {
        bankId:           created.id,
        versionNo:        1,
        versionLabel:     '1.0',
        basedOnVersionId: null,
        createdById:      actorId,
        questions: {
          create: questions.map((q) => ({
            questionText:  q.questionText,
            optionA:       q.optionA,
            optionB:       q.optionB,
            optionC:       q.optionC,
            optionD:       q.optionD,
            correctAnswer: q.correctAnswer,
            isActive:      true,
          })),
        },
      },
      include: { questions: { orderBy: { createdAt: 'asc' } } },
    })

    await tx.questionBankWorkingSet.create({
      data: {
        bankId:        created.id,
        baseVersionId: version.id,
        updatedById:   actorId,
        items: {
          create: version.questions.map((q) => ({
            sourceQuestionId: q.id,
            questionText:     q.questionText,
            optionA:          q.optionA,
            optionB:          q.optionB,
            optionC:          q.optionC,
            optionD:          q.optionD,
            correctAnswer:    q.correctAnswer,
            isActive:         q.isActive,
          })),
        },
      },
    })

    return tx.questionBank.update({
      where:   { id: created.id },
      data:    { currentVersionId: version.id },
      include: { currentVersion: true },
    })
  })

  await logAuditEvent({
    userId:        actorId,
    action:        'CREATE',
    module:        'ASSESSMENT',
    recordId:      bank.id,
    recordType:    'QuestionBank',
    beforeValue:   null,
    afterValue:    {
      topicName:           topic.name,
      versionLabel:        bank.currentVersion?.versionLabel,
      questionCount:       input.questions.length,
      passingPercentage:   PASSING_PERCENTAGE,
      questionsPerAttempt: QUESTIONS_PER_ATTEMPT,
      maxAttempts:         MAX_ATTEMPTS,
    },
    justification,
  })

  return bank
}

// ─────────────────────────────────────────────────────────────────
// ASSESSMENT ATTEMPT FLOW
// ─────────────────────────────────────────────────────────────────

// ── Start an attempt — returns randomised questions WITHOUT answers ──

export async function getAttemptQuestions(
  bankId:       string,
  assignmentId: string,
  personId:     string
): Promise<{
  bank: { id: string; passingPercentage: number; questionsPerAttempt: number; maxAttempts: number }
  questions: QuestionItemSafe[]
  attemptNo: number
  attemptsRemaining: number
  expiresAt: string
}> {
  // A test left open past its time is recorded as failed before anything else
  await finaliseExpiredSessions({ assignmentId })

  // Verify assignment belongs to this person and is in valid state
  const assignment = await prisma.trainingAssignment.findUnique({
    where:  { id: assignmentId },
    select: {
      id: true, personId: true, status: true, topicId: true, questionBankVersionId: true,
      topic: {
        select: {
          materials: { where: { status: 'APPROVED' }, select: { id: true } },
        },
      },
    },
  })
  if (!assignment)                    throw new Error('Assignment not found')
  if (assignment.personId !== personId) throw new Error('Not authorised')
  if (assignment.status === 'COMPLETED') throw new Error('This training is already completed')
  if (!assignment.questionBankVersionId) throw new Error('No question version is pinned for this assignment')

  // The bank always comes from the version pinned on the assignment — never
  // from the client — so attempt limits and the pass mark can't be swapped.
  const bank = await getPinnedBank(assignment.questionBankVersionId, bankId)
  if (!bank.isActive) throw new Error('This assessment is currently inactive')

  // Always draw from the version pinned at assignment time, never whatever
  // the bank currently looks like — that's what makes an attempt traceable.
  const version = await prisma.questionBankVersion.findUnique({
    where:  { id: assignment.questionBankVersionId },
    select: { questions: { where: { isActive: true } } },
  })
  if (!version || version.questions.length === 0) {
    throw new Error('No questions available')
  }

  if (assignment.topic.materials.length > 0) {
    const confirmedCount = await prisma.assignmentMaterialConfirmation.count({
      where: { assignmentId },
    })
    if (confirmedCount < assignment.topic.materials.length) {
      throw new Error('You must review and confirm all training material before attempting the assessment')
    }
  }

  // Check attempt count (every attempt on this assignment, whatever bankId
  // the client sends)
  const previousAttempts = await prisma.assessmentAttempt.count({
    where: { personId, assignmentId },
  })

  // A test already open for this assignment (e.g. a second request while it
  // loads) carries on with the same attempt; otherwise a new one opens. While
  // it is open the topic's material is locked for this person.
  const session = (await getOpenSession(assignmentId)) ??
    (previousAttempts >= bank.maxAttempts ? null : await openSession({
      assignmentId, personId, topicId: assignment.topicId, attemptNo: previousAttempts + 1,
    }))
  if (!session) {
    throw new Error('Maximum attempts exceeded. Please contact your Trainer.')
  }
  const attemptNo = session.attemptNo

  // Select N questions from the active pool of the pinned version. The draw
  // is deterministic per (assignment, attempt) so submitAttempt can re-derive
  // exactly which questions were issued and grade all of them.
  const selected = selectAttemptQuestions(
    version.questions, bank.questionsPerAttempt, assignmentId, attemptNo,
  )

  // Strip correct answers before sending to client
  const safeQuestions: QuestionItemSafe[] = selected.map((q) => ({
    id:           q.id,
    questionText: q.questionText,
    optionA:      q.optionA,
    optionB:      q.optionB,
    optionC:      q.optionC,
    optionD:      q.optionD,
  }))

  return {
    bank: {
      id:                  bank.id,
      passingPercentage:   bank.passingPercentage,
      questionsPerAttempt: bank.questionsPerAttempt,
      maxAttempts:         bank.maxAttempts,
    },
    questions:         safeQuestions,
    attemptNo,
    attemptsRemaining: bank.maxAttempts - attemptNo,
    expiresAt:         session.expiresAt.toISOString(),
  }
}

// ── Submit attempt — grades server-side, never trusts client score ──

export async function submitAttempt(
  input:   SubmitAttemptInput,
  actorId: string
): Promise<AttemptResult> {
  const parsed = submitAttemptSchema.safeParse(input)
  if (!parsed.success) throw new Error(parsed.error.message)

  const assignment = await prisma.trainingAssignment.findUnique({
  where:  { id: input.assignmentId },
  select: {
    id: true, personId: true, topicId: true, status: true, trigger: true, questionBankVersionId: true,
    topic: {
      select: {
        materials: { where: { status: 'APPROVED' }, select: { id: true } },
      },
    },
  },
})
  if (!assignment)                       throw new Error('Assignment not found')
  if (assignment.personId !== actorId)   throw new Error('Not authorised')
  if (!assignment.questionBankVersionId) throw new Error('No question version is pinned for this assignment')

  if (assignment.topic.materials.length > 0) {
    const confirmedCount = await prisma.assignmentMaterialConfirmation.count({
      where: { assignmentId: input.assignmentId },
    })
    if (confirmedCount < assignment.topic.materials.length) {
      throw new Error('You must review and confirm all training material before attempting the assessment')
    }
  }

  // Bank comes from the pinned version, never from the client
  const bank = await getPinnedBank(assignment.questionBankVersionId, input.bankId)

  // Only a test that is still open can be submitted. One left past its time
  // has already been recorded as failed.
  await finaliseExpiredSessions({ assignmentId: input.assignmentId })
  const session = await getOpenSession(input.assignmentId)
  if (!session || session.personId !== actorId) {
    throw new Error('This test is no longer open — it was left, closed or ran out of time, and has been recorded as a failed attempt.')
  }

  // Re-check attempt limit server-side (never trust the client)
  const previousAttempts = await prisma.assessmentAttempt.count({
    where: { personId: actorId, assignmentId: input.assignmentId },
  })
  if (previousAttempts >= bank.maxAttempts) {
    throw new Error('Maximum attempts exceeded')
  }
  const attemptNo = session.attemptNo
  if (attemptNo !== previousAttempts + 1) throw new Error('This attempt has already been recorded')
  // Closing the session first means a double submit records only once
  if (!(await closeSessionSubmitted(session.id))) {
    throw new Error('This test has already been submitted')
  }

  // Re-derive exactly the questions issued for this attempt (same
  // deterministic draw as getAttemptQuestions) from the version pinned on the
  // assignment, and grade against ALL of them. Answers to questions that were
  // not issued are ignored; an issued question left unanswered counts as wrong.
  const pool = await prisma.question.findMany({
    where:  { bankVersionId: assignment.questionBankVersionId, isActive: true },
    select: { id: true, correctAnswer: true },
  })
  if (pool.length === 0) throw new Error('No questions available')
  const questions = selectAttemptQuestions(pool, bank.questionsPerAttempt, input.assignmentId, attemptNo)

  // Grade — pure server-side calculation
  let correctCount = 0
  for (const q of questions) {
    if (input.answers[q.id] === q.correctAnswer) correctCount++
  }
  const totalCount = questions.length
  const score      = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0

  // Persist only the answers to issued questions, so the stored record
  // matches exactly what was graded
  const issuedAnswers: Record<string, string> = {}
  for (const q of questions) {
    if (input.answers[q.id] !== undefined) issuedAnswers[q.id] = input.answers[q.id]
  }
  const passed     = score >= bank.passingPercentage

  // Determine outcome
  let outcome: 'PASS' | 'FAIL' | 'NEEDS_RETRAINING'
  if (passed) {
    outcome = 'PASS'
  } else if (attemptNo >= bank.maxAttempts) {
    outcome = 'NEEDS_RETRAINING'
  } else {
    outcome = 'FAIL'
  }

  // Save attempt + update assignment in a transaction
  await prisma.$transaction(async (tx) => {
    await tx.assessmentAttempt.create({
      data: {
        personId:      actorId,
        bankId:        bank.id,
        bankVersionId: assignment.questionBankVersionId!,
        assignmentId:  input.assignmentId,
        attemptNo,
        score,
        outcome,
        answers:       issuedAnswers,
        startedAt:     session.startedAt,
        submittedAt:   new Date(),
      },
    })

    if (outcome === 'PASS') {
      await tx.trainingAssignment.update({
        where: { id: input.assignmentId },
        data:  { status: 'COMPLETED', completedAt: new Date() },
      })
    } else if (outcome === 'NEEDS_RETRAINING') {
      await handleNeedsRetraining(tx, {
        assignmentId: input.assignmentId,
        personId:     actorId,
        topicId:      assignment.topicId,
        maxAttempts:  bank.maxAttempts,
      })
    } else {
      // FAIL but attempts remain — keep assignment IN_PROGRESS
      await tx.trainingAssignment.update({
        where: { id: input.assignmentId },
        data:  { status: 'IN_PROGRESS' },
      })
    }
  })

  // Audit log
  await logAuditEvent({
    userId:        actorId,
    action:        'CREATE',
    module:        'ASSESSMENT',
    recordId:      input.assignmentId,
    recordType:    'AssessmentAttempt',
    beforeValue:   null,
    afterValue:    { attemptNo, score, outcome, correctCount, totalCount },
    justification: `Assessment attempt ${attemptNo} submitted — scored ${score}%, outcome: ${outcome}`,
  })

  return {
    attemptId:    'pending',
    score,
    outcome,
    attemptNo,
    maxAttempts:  bank.maxAttempts,
    correctCount,
    totalCount,
  }
}

// ── Get attempt history for a person+topic (for admin/manager view) ──

export async function getAttemptHistory(filters?: {
  personId?:    string
  bankId?:      string
  assignmentId?: string   // ← add this
}) {
  return prisma.assessmentAttempt.findMany({
    where: {
      ...(filters?.personId     && { personId:     filters.personId     }),
      ...(filters?.bankId       && { bankId:        filters.bankId       }),
      ...(filters?.assignmentId && { assignmentId: filters.assignmentId }), // ← add
    },
    select: {
      id:           true,
      attemptNo:    true,
      score:        true,
      outcome:      true,
      startedAt:    true,
      submittedAt:  true,
      assignmentId: true,
      bankId:       true,
      person: { select: { id: true, name: true, employeeId: true } },
      bank:   { select: { id: true, topic: { select: { name: true } } } },
    },
    orderBy: { submittedAt: 'desc' },
  })
}

// ── Get topics without question banks (for setup dropdown) ───────

export async function getTopicsWithoutBank() {
  return prisma.trainingTopic.findMany({
    where: {
      isActive:     true,
      trainingType: 'MATERIAL_MCQ',
      questionBank: null,
    },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  })
}

// ── Get all question banks (admin list) ───────────────────────────

export async function getAllQuestionBanks() {
  return prisma.questionBank.findMany({
    select: {
      id:                  true,
      passingPercentage:   true,
      questionsPerAttempt: true,
      maxAttempts:         true,
      isActive:            true,
      topic: { select: { id: true, name: true } },
      currentVersion: {
        select: {
          versionNo:    true,
          versionLabel: true,
          _count:       { select: { questions: true } },
        },
      },
    },
    orderBy: { topic: { name: 'asc' } },
  })
}

// ── Oral assessment — trainer manually records outcome ─────────────

export async function submitOralAttempt(
  input: {
    assignmentId: string
    bankId:       string
    outcome:      'PASS' | 'FAIL'
    notes?:       string
  },
  actorId: string
): Promise<AttemptResult> {
  // Verify actor is a Trainer/Guest Trainer
  const actor = await prisma.person.findUnique({
    where:  { id: actorId },
    select: { name: true, roles: { select: { role: true } } },
  })
  const actorRoles = actor?.roles.map((r) => r.role) ?? []
  if (!actor || !hasAnyRole({ roles: actorRoles }, ['TRAINER', 'GUEST_TRAINER'])) {
    throw new Error('Only Trainers can record oral assessment outcomes')
  }

  const assignment = await prisma.trainingAssignment.findUnique({
    where:  { id: input.assignmentId },
    select: { id: true, personId: true, topicId: true, status: true, trigger: true, questionBankVersionId: true },
  })
  if (!assignment) throw new Error('Assignment not found')
  if (!assignment.questionBankVersionId) throw new Error('No question version is pinned for this assignment')

  const bank = await getPinnedBank(assignment.questionBankVersionId, input.bankId)

  const previousAttempts = await prisma.assessmentAttempt.count({
    where: { personId: assignment.personId, assignmentId: input.assignmentId },
  })

  if (previousAttempts >= bank.maxAttempts) {
    throw new Error('Maximum attempts exceeded')
  }

  const attemptNo = previousAttempts + 1
  const passed    = input.outcome === 'PASS'
  const score     = passed ? 100 : 0

  let outcome: 'PASS' | 'FAIL' | 'NEEDS_RETRAINING'
  if (passed) {
    outcome = 'PASS'
  } else if (attemptNo >= bank.maxAttempts) {
    outcome = 'NEEDS_RETRAINING'
  } else {
    outcome = 'FAIL'
  }

  await prisma.$transaction(async (tx) => {
    await tx.assessmentAttempt.create({
      data: {
        personId:      assignment.personId,
        bankId:        bank.id,
        bankVersionId: assignment.questionBankVersionId!,
        assignmentId:  input.assignmentId,
        attemptNo,
        score,
        outcome,
        answers:       { oral: true, recordedBy: actorId, notes: input.notes ?? '' },
        startedAt:    new Date(),
        submittedAt:  new Date(),
      },
    })

    if (outcome === 'PASS') {
      await tx.trainingAssignment.update({
        where: { id: input.assignmentId },
        data:  { status: 'COMPLETED', completedAt: new Date() },
      })
    } else if (outcome === 'NEEDS_RETRAINING') {
      await handleNeedsRetraining(tx, {
        assignmentId: input.assignmentId,
        personId:     assignment.personId,
        topicId:      assignment.topicId,
        maxAttempts:  bank.maxAttempts,
      })
    }
  })

  await logAuditEvent({
    userId:        actorId,
    action:        'CREATE',
    module:        'ASSESSMENT',
    recordId:      input.assignmentId,
    recordType:    'AssessmentAttempt',
    beforeValue:   null,
    afterValue:    { attemptNo, outcome, recordedBy: actor.name, type: 'ORAL' },
    justification: `Oral assessment attempt ${attemptNo} recorded by trainer — outcome: ${outcome}`,
  })

  return {
    attemptId:    'oral',
    score,
    outcome,
    attemptNo,
    maxAttempts:  bank.maxAttempts,
    correctCount: passed ? 1 : 0,
    totalCount:   1,
  }
}