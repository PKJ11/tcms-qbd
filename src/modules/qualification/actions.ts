'use server'

import { prisma }        from '@/lib/prisma'
import { logAuditEvent } from '@/modules/audit-trail'
import { uploadFile, getSignedFileUrl } from '@/lib/storage'
import {
  createTechniqueSchema,
  createQualificationSchema,
} from './schema'
import type {
  CreateTechniqueInput,
  CreateQualificationInput,
} from './types'
import { canManageQualifications, canSignQcStep, canSignQaStep } from '@/lib/permissions'
import { verifyUserPassword } from '@/lib/auth'
import { buildTechniqueCode, finalCertNumber } from './numbering'
import { qualificationSubject, REVIEWER_SUBJECT, type QualificationKind } from './kinds'

// ── Shared selects ────────────────────────────────────────────────

const TECHNIQUE_SELECT = {
  id:       true,
  name:     true,
  code:     true,
  type:     true,
  isActive: true,
  department: {
    select: {
      id:   true,
      name: true,
      
    },
  },
  _count: { select: { qualifications: true } },
} as const

const QUALIFICATION_SELECT = {
  id:          true,
  type:        true,
  status:      true,
  outcome:     true,
  performedOn: true,
  initiatedAt: true,
  approvedAt:  true,
  createdAt:   true,
  person: {
    select: {
      id:         true,
      name:       true,
      employeeId: true,
      department: { select: { id: true, name: true } },
    },
  },
  technique: {
    select: {
      id:   true,
      name: true,
      code: true,
      type: true,
    },
  },
  supervisor: {
    select: { id: true, name: true },
  },
  initiatedBy: {
    select: { id: true, name: true },
  },
  signatories: {
    select: {
      id:            true,
      stepOrder:     true,
      requiredRole:  true,
      status:        true,
      signedAt:      true,
      justification: true,
      signedBy:      { select: { id: true, name: true } },
      assignedTo:    { select: { id: true, name: true } },
    },
    orderBy: { stepOrder: 'asc' as const },
  },
  certificate: {
    select: {
      id:         true,
      certNumber: true,
      issuedAt:   true,
      fileUrl:    true,
    },
  },
  _count: { select: { scannedDocuments: { where: { removedAt: null } } } },
} as const

// ── Shared helper — load a person's roles + department for authz checks ──

async function getAuthzProfile(personId: string) {
  const person = await prisma.person.findUnique({
    where:  { id: personId },
    select: {
      id:         true,
      name:       true,
      roles:      { select: { role: true } },
      department: { select: { code: true } },
    },
  })
  if (!person) throw new Error('Person not found')
  return {
    id:             person.id,
    name:           person.name,
    roles:          person.roles.map((r) => r.role),
    departmentCode: person.department?.code ?? '',
  }
}

// ─────────────────────────────────────────────────────────────────
// TECHNIQUE MANAGEMENT
// ─────────────────────────────────────────────────────────────────

export async function getAllTechniques(filters?: {
  departmentId?: string
  isActive?:     boolean
}) {
  const where: Record<string, unknown> = {}
  if (filters?.departmentId) where.departmentId = filters.departmentId
  if (filters?.isActive !== undefined) where.isActive = filters.isActive

  return prisma.technique.findMany({
    where,
    select:  TECHNIQUE_SELECT,
    orderBy: { name: 'asc' },
  })
}

export async function getTechniqueById(id: string) {
  return prisma.technique.findUnique({
    where:  { id },
    select: TECHNIQUE_SELECT,
  })
}

export async function createTechnique(
  input:         CreateTechniqueInput,
  justification: string,
  actorId:       string
) {
  const parsed = createTechniqueSchema.safeParse(input)
  if (!parsed.success) throw new Error(parsed.error.message)

  // Code is generated from the name (e.g. "HPLC Analysis" -> TQ-HPLC-ANALYSIS);
  // a -2, -3 ... suffix is added if that code is already taken.
  let code = buildTechniqueCode(input.name)
  for (let n = 2; await prisma.technique.findUnique({ where: { code } }); n++) {
    code = buildTechniqueCode(input.name, n)
  }

  const technique = await prisma.technique.create({
    data: {
      name:         input.name,
      code,
      type:         input.type,
      departmentId: input.departmentId,
    },
  })

  await logAuditEvent({
    userId:        actorId,
    action:        'CREATE',
    module:        'QUALIFICATION',
    recordId:      technique.id,
    recordType:    'Technique',
    beforeValue:   null,
    afterValue:    {
      name: input.name,
      code,
      type: input.type,
    },
    justification,
  })

  return technique
}

// ─────────────────────────────────────────────────────────────────
// QUALIFICATION RECORD MANAGEMENT
// ─────────────────────────────────────────────────────────────────

export async function getQualifications(filters?: {
  type?:               QualificationKind   // defaults to ANALYST
  personId?:           string   // qualifications about this person (they are the analyst)
  initiatedById?:      string   // qualifications this person created
  supervisorId?:       string   // qualifications this person supervised
  relevantToId?:       string   // personId OR initiatedById OR supervisorId matches this person
  pendingSignoffForId?: string  // this person is the assigned approver for the current pending step
  techniqueId?:        string
  status?:             string
  subordinateIds?:     string[] // scope to this exact set of analyst IDs (e.g. "my team")
  departmentId?:       string   // org-hierarchy filters — "All data" scope only
  unitId?:             string
  sectionId?:          string
  fromDate?:           string   // 'YYYY-MM-DD' — period filter on initiatedAt, lower bound
  toDate?:             string   // 'YYYY-MM-DD' — period filter on initiatedAt, upper bound
}) {
  const where: Record<string, unknown> = { type: filters?.type ?? 'ANALYST' }

  if (filters?.relevantToId) {
    where.OR = [
      { personId:      filters.relevantToId },
      { initiatedById: filters.relevantToId },
      { supervisorId:  filters.relevantToId },
    ]
  } else if (filters?.personId) {
    where.personId = filters.personId
  } else if (filters?.initiatedById) {
    where.initiatedById = filters.initiatedById
  } else if (filters?.supervisorId) {
    where.supervisorId = filters.supervisorId
  } else if (filters?.subordinateIds !== undefined) {
    // Scope to an exact set of analysts — an empty set means no matches
    where.personId = { in: filters.subordinateIds }
  } else if (filters?.pendingSignoffForId) {
    where.status      = 'IN_PROGRESS'
    where.signatories = { some: { status: 'PENDING', assignedToId: filters.pendingSignoffForId } }
  }

  if (filters?.techniqueId) where.techniqueId = filters.techniqueId
  if (filters?.status)      where.status      = filters.status

  if (filters?.departmentId || filters?.unitId || filters?.sectionId) {
    where.person = {
      ...(filters.departmentId && { departmentId: filters.departmentId }),
      ...(filters.unitId       && { unitId:       filters.unitId       }),
      ...(filters.sectionId    && { sectionId:    filters.sectionId    }),
    }
  }

  if (filters?.fromDate || filters?.toDate) {
    where.initiatedAt = {
      ...(filters.fromDate && { gte: new Date(filters.fromDate) }),
      ...(filters.toDate   && { lte: new Date(`${filters.toDate}T23:59:59.999`) }),
    }
  }

  const rows = await prisma.qualificationRecord.findMany({
    where,
    select:  QUALIFICATION_SELECT,
    orderBy: { initiatedAt: 'desc' },
  })
  return rows
}

export async function getQualificationById(id: string) {
  const qual = await prisma.qualificationRecord.findUnique({
    where:  { id },
    select: {
      ...QUALIFICATION_SELECT,
      requalificationOf: true,
      scannedDocuments: {
        select: {
          id:            true,
          fileUrl:       true,
          fileName:      true,
          fileType:      true,
          description:   true,
          uploadedAt:    true,
          uploadedBy:    { select: { id: true, name: true } },
          removedAt:     true,
          removedReason: true,
          removedBy:     { select: { id: true, name: true } },
        },
        orderBy: { uploadedAt: 'desc' },
      },
      returns: {
        select: {
          id:              true,
          stepOrder:       true,
          returnedAt:      true,
          justification:   true,
          changesRequired: true,
          resolvedAt:      true,
          resubmitNote:    true,
          returnedBy:      { select: { id: true, name: true } },
          resolvedBy:      { select: { id: true, name: true } },
        },
        orderBy: { returnedAt: 'desc' },
      },
    },
  })
  return qual
}

export async function createQualification(
  input:         CreateQualificationInput,
  justification: string,
  actorId:       string
) {
  const parsed = createQualificationSchema.safeParse(input)
  if (!parsed.success) throw new Error(parsed.error.message)
  const data = parsed.data
  const isReviewer = data.type === 'REVIEWER'

  const person = await prisma.person.findUnique({
    where:  { id: data.personId },
    select: { id: true, name: true, isActive: true, department: { select: { code: true } } },
  })
  if (!person)          throw new Error('Person not found')
  if (!person.isActive) throw new Error('Person is inactive')

  let subjectName: string
  if (isReviewer) {
    // Analytical Data Review qualification is only for QA department people
    if (person.department?.code !== 'QA') {
      throw new Error('Reviewer qualification is only for QA department personnel')
    }
    subjectName = REVIEWER_SUBJECT.name
  } else {
    const technique = await prisma.technique.findUnique({
      where:  { id: data.techniqueId! },
      select: { id: true, name: true, isActive: true },
    })
    if (!technique)          throw new Error('Technique not found')
    if (!technique.isActive) throw new Error('Technique is inactive')
    subjectName = technique.name
  }

  // Only one active record per person + technique (analyst) or per person (reviewer)
  const existing = await prisma.qualificationRecord.findFirst({
    where: {
      personId: data.personId,
      type:     data.type,
      ...(isReviewer ? {} : { techniqueId: data.techniqueId }),
      status:   { in: ['INITIATED', 'IN_PROGRESS', 'RETURNED', 'APPROVED'] },
    },
  })
  if (existing) {
    throw new Error(
      `An active qualification record already exists for ${person.name} on ${subjectName}`
    )
  }

  // Create record + signatory chain in transaction
  const qualification = await prisma.$transaction(async (tx) => {
    const qual = await tx.qualificationRecord.create({
      data: {
        type:          data.type,
        personId:      data.personId,
        techniqueId:   isReviewer ? null : data.techniqueId!,
        status:        'IN_PROGRESS',
        performedOn:   new Date(data.performedOn),
        supervisorId:  data.supervisorId || null,
        initiatedById: actorId,
      },
    })

    // Signatory chain per SOP:
    //  ANALYST  - Step 1 QC department Trainer sign-off (observed competency),
    //             Step 2 QA department Trainer final approval.
    //  REVIEWER - one step: the selected QA department Trainer signs off.
    await tx.signatoryEntry.createMany({
      data: isReviewer
        ? [
            { qualificationId: qual.id, stepOrder: 1, requiredRole: 'QA_TRAINER', status: 'PENDING' },
          ]
        : [
            { qualificationId: qual.id, stepOrder: 1, requiredRole: 'QC_TRAINER', status: 'PENDING' },
            { qualificationId: qual.id, stepOrder: 2, requiredRole: 'QA_TRAINER', status: 'PENDING' },
          ],
    })

    return qual
  })

  await logAuditEvent({
    userId:        actorId,
    action:        'CREATE',
    module:        'QUALIFICATION',
    recordId:      qualification.id,
    recordType:    'QualificationRecord',
    beforeValue:   null,
    afterValue:    {
      type:          data.type,
      personName:    person.name,
      techniqueName: subjectName,
      performedOn:   data.performedOn,
    },
    justification,
  })

  return qualification
}

// ── Signatory assignment (choosing the named QC/QA approver) ──────

export async function getEligibleSignatories(departmentCode: 'QC' | 'QA') {
  return prisma.person.findMany({
    where: {
      isActive:   true,
      department: { code: departmentCode },
      roles:      { some: { role: 'TRAINER' } },
    },
    select:  { id: true, name: true, employeeId: true },
    orderBy: { name: 'asc' },
  })
}

// People who may be qualified as a Reviewer - active QA department personnel
export async function getReviewerCandidates() {
  return prisma.person.findMany({
    where:   { isActive: true, department: { code: 'QA' } },
    select:  { id: true, name: true, employeeId: true, designation: true },
    orderBy: { name: 'asc' },
  })
}

// Assigns the step-1 approver (QC Trainer for an analyst qualification, the
// QA Trainer reviewer for a reviewer qualification). Step-2 (QA) is assigned inline when
// step 1 is signed — see signQualification's nextAssigneeId handling.
export async function assignSignatory(
  qualificationId: string,
  assigneeId:      string,
  actorId:         string
) {
  const qual = await prisma.qualificationRecord.findUnique({
    where:  { id: qualificationId },
    select: {
      id:         true,
      type:       true,
      status:     true,
      person:     { select: { id: true, name: true } },
      technique:  { select: { id: true, name: true, code: true } },
      signatories: { orderBy: { stepOrder: 'asc' } },
      _count: { select: { scannedDocuments: { where: { removedAt: null } } } },
    },
  })
  if (!qual) throw new Error('Qualification record not found')
  if (qual.status === 'APPROVED') throw new Error('Already fully approved')
  if (qual.status === 'REVOKED')  throw new Error('This qualification has been revoked')
  const isReviewer   = qual.type === 'REVIEWER'
  const stepLabel    = isReviewer ? 'QA reviewer' : 'QC sign-off approver'
  const subjectName  = qualificationSubject(qual).name
  if (qual._count.scannedDocuments === 0) {
    throw new Error(`Upload evidence documents before assigning the ${stepLabel}`)
  }

  const actor = await getAuthzProfile(actorId)
  if (!canManageQualifications(actor)) {
    throw new Error('Only the QA department Trainer/Trainee managing this record can assign the sign-off approver')
  }

  const step1 = qual.signatories.find((s) => s.stepOrder === 1)
  if (!step1) throw new Error('Step 1 signatory entry not found')
  if (step1.status !== 'PENDING') {
    throw new Error('Step 1 has already been signed and its approver can no longer be changed')
  }
  if (step1.assignedToId) {
    throw new Error(`A ${stepLabel} has already been assigned and cannot be changed`)
  }

  if (assigneeId === qual.person.id) {
    throw new Error('The person being qualified cannot sign off their own qualification')
  }
  const assignee = await getAuthzProfile(assigneeId)
  if (step1.requiredRole === 'QA_TRAINER') {
    if (!canSignQaStep(assignee)) throw new Error('The reviewer must be a QA department Trainer')
  } else if (!canSignQcStep(assignee)) {
    throw new Error('The assigned approver must be a QC department Trainer')
  }

  await prisma.$transaction(async (tx) => {
    await tx.signatoryEntry.update({
      where: { id: step1.id },
      data:  {
        assignedToId: assigneeId,
        assignedById: actorId,
        assignedAt:   new Date(),
      },
    })

    await tx.notification.create({
      data: {
        personId: assigneeId,
        type:     'ASSIGNMENT',
        channel:  'IN_APP',
        title:    'Qualification sign-off requested',
        link:     `/qualifications/${qualificationId}`,
        message:  isReviewer
          ? `You have been selected as the QA reviewer for ${qual.person.name}'s Reviewer qualification (${subjectName}).`
          : `You have been selected to give QC sign-off for ${qual.person.name}'s qualification on "${subjectName}".`,
      },
    })
  })

  await logAuditEvent({
    userId:      actorId,
    action:      'UPDATE',
    module:      'QUALIFICATION',
    recordId:    qualificationId,
    recordType:  'SignatoryEntry',
    beforeValue: { stepOrder: 1, assignedToId: step1.assignedToId },
    afterValue:  { stepOrder: 1, assignedToId: assigneeId, assignedToName: assignee.name },
    justification: `Assigned ${assignee.name} as ${stepLabel}`,
  })

  return { assignedTo: { id: assignee.id, name: assignee.name } }
}

// ── Sign off a qualification step ─────────────────────────────────

export async function signQualification(
  qualificationId: string,
  justification:   string,
  password:        string,
  actorId:         string,
  nextAssigneeId?: string
) {
  // Get the full qualification with signatories
  const qual = await prisma.qualificationRecord.findUnique({
    where:  { id: qualificationId },
    select: {
      id:     true,
      type:   true,
      status: true,
      person: { select: { id: true, name: true } },
      technique: { select: { id: true, name: true, code: true } },
      signatories: {
        orderBy: { stepOrder: 'asc' },
      },
      _count: { select: { scannedDocuments: { where: { removedAt: null } } } },
    },
  })

  if (!qual) throw new Error('Qualification record not found')
  if (qual.status === 'APPROVED') throw new Error('Already fully approved')
  if (qual.status === 'REVOKED')  throw new Error('This qualification has been revoked')
  if (qual.status === 'RETURNED') throw new Error('This record was returned for changes and must be resubmitted first')

  const actorForAuthz = await getAuthzProfile(actorId)

  const passwordValid = await verifyUserPassword(actorId, password)
  if (!passwordValid) throw new Error('Incorrect password')

  // Find the next pending step
  const nextStep = qual.signatories.find((s) => s.status === 'PENDING')
  if (!nextStep) throw new Error('No pending signature steps remaining')

  if (!nextStep.assignedToId) {
    throw new Error('No approver has been assigned for this step yet')
  }
  if (nextStep.assignedToId !== actorId) {
    throw new Error('You are not the assigned approver for this step')
  }

  // Department + role gating by the step's required role - analyst: step 1
  // QC Trainer, step 2 QA Trainer; reviewer: its single step is a QA Trainer.
  if (nextStep.stepOrder === 1 && qual._count.scannedDocuments === 0) {
    throw new Error('Upload evidence documents before requesting sign-off')
  }
  if (nextStep.requiredRole === 'QC_TRAINER') {
    if (!canSignQcStep(actorForAuthz)) {
      throw new Error('Only a QC department Trainer can sign this step')
    }
  } else if (!canSignQaStep(actorForAuthz)) {
    throw new Error('Only a QA department Trainer can sign this step')
  }
  const subject = qualificationSubject(qual)

  // Check if this is the final step
  const isLastStep = nextStep.stepOrder === qual.signatories.length
  const willApprove = isLastStep

  // Signing a non-final step requires nominating the approver for the next
  // step — unless one is already assigned (a resubmitted record keeps the
  // same approvers).
  const followingStep = qual.signatories.find((s) => s.stepOrder === nextStep.stepOrder + 1)
  let nextApprover: Awaited<ReturnType<typeof getAuthzProfile>> | null = null
  if (!willApprove && followingStep?.assignedToId) {
    nextApprover = await getAuthzProfile(followingStep.assignedToId)
  } else if (!willApprove) {
    if (!nextAssigneeId) {
      throw new Error('Select the approver for the next sign-off step')
    }
    nextApprover = await getAuthzProfile(nextAssigneeId)
    if (!canSignQaStep(nextApprover)) {
      throw new Error('The next approver must be a QA department Trainer')
    }
  }

  await prisma.$transaction(async (tx) => {
    // Sign this step
    await tx.signatoryEntry.update({
      where: { id: nextStep.id },
      data:  {
        signedById:    actorId,
        signedAt:      new Date(),
        justification,
        status:        'SIGNED',
      },
    })

    if (willApprove) {
      // Final approval — qualifications carry no expiry
      await tx.qualificationRecord.update({
        where: { id: qualificationId },
        data:  {
          status:     'APPROVED',
          outcome:    'COMPETENT',
          approvedAt: new Date(),
        },
      })

      // Final certificate number: <ANALYST_NAME>_<TECHNIQUE_CODE>_<yyyyMMddHHmmss>
      const certNumber = finalCertNumber(qual.person.name, subject.code, new Date())

      await tx.certificate.create({
        data: {
          certNumber,
          qualificationId,
          personId:   qual.person.id,
          issuedById: actorId,
          fileUrl:    `certificates/${qualificationId}-${certNumber}.pdf`,
        },
      })

      // Notify the analyst
      await tx.notification.create({
        data: {
          personId: qual.person.id,
          type:     'ASSIGNMENT',
          channel:  'IN_APP',
          title:    'Qualification approved',
          link:     `/qualifications/${qualificationId}`,
          message:  qual.type === 'REVIEWER'
            ? `You are now qualified as a Reviewer (${subject.name}). Certificate issued.`
            : `You are now qualified on "${subject.name}". Certificate issued.`,
        },
      })
    } else if (nextApprover) {
      // Nominate the step-2 approver chosen alongside this sign-off (or keep
      // the one already assigned) and ask them to review
      const step2 = followingStep
      if (step2) {
        if (!step2.assignedToId) {
          await tx.signatoryEntry.update({
            where: { id: step2.id },
            data:  {
              assignedToId: nextApprover.id,
              assignedById: actorId,
              assignedAt:   new Date(),
            },
          })
        }

        await tx.notification.create({
          data: {
            personId: nextApprover.id,
            type:     'ASSIGNMENT',
            channel:  'IN_APP',
            title:    'Qualification sign-off requested',
            link:     `/qualifications/${qualificationId}`,
            message:  `You have been selected to give final QA approval for ${qual.person.name}'s qualification on "${subject.name}".`,
          },
        })
      }
    }
  })

  await logAuditEvent({
    userId:        actorId,
    action:        'APPROVE',
    module:        'QUALIFICATION',
    recordId:      qualificationId,
    recordType:    'QualificationRecord',
    beforeValue:   { stepOrder: nextStep.stepOrder, status: 'PENDING' },
    afterValue:    {
      stepOrder:    nextStep.stepOrder,
      status:       'SIGNED',
      signedBy:     actorForAuthz.name,
      fullyApproved: willApprove,
    },
    justification,
  })

  return { willApprove }
}

// ── Reject a qualification ─────────────────────────────────────────

// True when the person is the assigned approver of the next pending sign-off
// step of an In progress record — that approver may reject instead of signing.
export async function isAssignedApproverForNextStep(
  qualificationId: string,
  personId:        string
): Promise<boolean> {
  const qual = await prisma.qualificationRecord.findUnique({
    where:  { id: qualificationId },
    select: {
      status:      true,
      signatories: {
        where:   { status: 'PENDING' },
        orderBy: { stepOrder: 'asc' },
        take:    1,
        select:  { assignedToId: true },
      },
    },
  })
  return (
    qual?.status === 'IN_PROGRESS' &&
    !!qual.signatories[0]?.assignedToId &&
    qual.signatories[0].assignedToId === personId
  )
}

// Shared guard for the two approver decisions other than "approve": only the
// assigned approver of the current step of an In progress record, with
// their password as electronic signature.
async function loadForApproverDecision(qualificationId: string, actorId: string, password: string) {
  const qual = await prisma.qualificationRecord.findUnique({
    where:  { id: qualificationId },
    select: {
      id:            true,
      type:          true,
      status:        true,
      personId:      true,
      initiatedById: true,
      person:        { select: { name: true } },
      technique:     { select: { name: true, code: true } },
      signatories:   { orderBy: { stepOrder: 'asc' } },
    },
  })
  if (!qual) throw new Error('Qualification not found')
  if (qual.status !== 'IN_PROGRESS') {
    throw new Error('Only an In progress qualification can be returned or rejected')
  }
  const step = qual.signatories.find((s) => s.status === 'PENDING')
  if (!step) throw new Error('No pending sign-off step')
  if (step.assignedToId !== actorId) {
    throw new Error('Only the assigned approver of the current step can do this')
  }
  if (!(await verifyUserPassword(actorId, password))) throw new Error('Incorrect password')
  return { qual, step, subjectName: qualificationSubject(qual).name }
}

// Final rejection — the person is Not Yet Competent and the record closes.
export async function rejectQualification(
  qualificationId: string,
  justification:   string,
  password:        string,
  actorId:         string
) {
  const { qual, step, subjectName } = await loadForApproverDecision(qualificationId, actorId, password)

  await prisma.$transaction(async (tx) => {
    await tx.qualificationRecord.update({
      where: { id: qualificationId },
      data:  { status: 'REVOKED', outcome: 'NOT_YET_COMPETENT' },
    })

    // The rejecting step records the decision; later steps are closed
    await tx.signatoryEntry.update({
      where: { id: step.id },
      data:  { status: 'REJECTED', signedById: actorId, signedAt: new Date(), justification },
    })
    await tx.signatoryEntry.updateMany({
      where:  { qualificationId, status: 'PENDING' },
      data:   { status: 'REJECTED' },
    })

    // Notify the person being qualified and the creator of the record
    const recipients = Array.from(new Set([qual.personId, qual.initiatedById]))
    await tx.notification.createMany({
      data: recipients.map((personId) => ({
        personId,
        type:    'FAILED' as const,
        channel: 'IN_APP' as const,
        title:   'Qualification rejected — not competent',
        link:    `/qualifications/${qualificationId}`,
        message: personId === qual.personId
          ? `Your qualification for "${subjectName}" was not approved. Please speak with your Trainer.`
          : `${qual.person.name}'s qualification for "${subjectName}" was rejected at step ${step.stepOrder}. Reason: ${justification}`,
      })),
    })
  })

  await logAuditEvent({
    userId:        actorId,
    action:        'REJECT',
    module:        'QUALIFICATION',
    recordId:      qualificationId,
    recordType:    'QualificationRecord',
    beforeValue:   { status: qual.status, stepOrder: step.stepOrder },
    afterValue:    { status: 'REVOKED', outcome: 'NOT_YET_COMPETENT', stepOrder: step.stepOrder },
    justification,
  })
}

// Return for changes — the record goes back to its creator, who updates the
// evidence and resubmits; approval then restarts from step 1.
export async function returnQualification(
  qualificationId: string,
  justification:   string,
  changesRequired: string,
  password:        string,
  actorId:         string
) {
  if (justification.trim().length < 10) throw new Error('Justification must be at least 10 characters')
  if (changesRequired.trim().length < 10) throw new Error('Describe the changes required (at least 10 characters)')
  const { qual, step, subjectName } = await loadForApproverDecision(qualificationId, actorId, password)
  const actor = await getAuthzProfile(actorId)

  await prisma.$transaction(async (tx) => {
    await tx.qualificationRecord.update({
      where: { id: qualificationId },
      data:  { status: 'RETURNED' },
    })
    await tx.signatoryEntry.update({
      where: { id: step.id },
      data:  { status: 'REJECTED' },
    })
    await tx.qualificationReturn.create({
      data: {
        qualificationId,
        stepOrder:       step.stepOrder,
        returnedById:    actorId,
        justification:   justification.trim(),
        changesRequired: changesRequired.trim(),
      },
    })
    await tx.notification.create({
      data: {
        personId: qual.initiatedById,
        type:     'FAILED',
        channel:  'IN_APP',
        title:    'Qualification returned for changes',
        link:     `/qualifications/${qualificationId}`,
        message:  `${actor.name} returned ${qual.person.name}'s qualification for "${subjectName}" at step ${step.stepOrder}. Changes required: ${changesRequired.trim()}`,
      },
    })
  })

  await logAuditEvent({
    userId:        actorId,
    action:        'REJECT',
    module:        'QUALIFICATION',
    recordId:      qualificationId,
    recordType:    'QualificationRecord',
    beforeValue:   { status: qual.status, stepOrder: step.stepOrder },
    afterValue:    { status: 'RETURNED', stepOrder: step.stepOrder, changesRequired: changesRequired.trim() },
    justification,
  })
}

// Resubmit a returned record — every sign-off step is reset to Pending (the
// same approvers stay assigned) and approval restarts from step 1.
export async function resubmitQualification(
  qualificationId: string,
  note:            string,
  actorId:         string
) {
  const actor = await getAuthzProfile(actorId)
  if (!canManageQualifications(actor)) {
    throw new Error('Only the QA department Trainer/Trainee can resubmit a qualification')
  }
  const qual = await prisma.qualificationRecord.findUnique({
    where:  { id: qualificationId },
    select: {
      id:          true,
      type:        true,
      status:      true,
      person:      { select: { name: true } },
      technique:   { select: { name: true, code: true } },
      signatories: { orderBy: { stepOrder: 'asc' } },
      returns:     { where: { resolvedAt: null }, orderBy: { returnedAt: 'desc' }, take: 1 },
      _count:      { select: { scannedDocuments: { where: { removedAt: null } } } },
    },
  })
  if (!qual) throw new Error('Qualification record not found')
  if (qual.status !== 'RETURNED') throw new Error('Only a record returned for changes can be resubmitted')
  if (qual._count.scannedDocuments === 0) {
    throw new Error('Add at least one evidence document before resubmitting')
  }
  const step1 = qual.signatories.find((s) => s.stepOrder === 1)
  const subjectName = qualificationSubject(qual).name

  await prisma.$transaction(async (tx) => {
    await tx.signatoryEntry.updateMany({
      where: { qualificationId },
      data:  { status: 'PENDING', signedById: null, signedAt: null, justification: null },
    })
    await tx.qualificationRecord.update({
      where: { id: qualificationId },
      data:  { status: 'IN_PROGRESS' },
    })
    if (qual.returns[0]) {
      await tx.qualificationReturn.update({
        where: { id: qual.returns[0].id },
        data:  { resolvedAt: new Date(), resolvedById: actorId, resubmitNote: note.trim() },
      })
    }
    if (step1?.assignedToId) {
      await tx.notification.create({
        data: {
          personId: step1.assignedToId,
          type:     'ASSIGNMENT',
          channel:  'IN_APP',
          title:    'Qualification resubmitted for sign-off',
          link:     `/qualifications/${qualificationId}`,
          message:  `${qual.person.name}'s qualification for "${subjectName}" was updated and resubmitted. Please review it again.`,
        },
      })
    }
  })

  await logAuditEvent({
    userId:        actorId,
    action:        'UPDATE',
    module:        'QUALIFICATION',
    recordId:      qualificationId,
    recordType:    'QualificationRecord',
    beforeValue:   { status: 'RETURNED' },
    afterValue:    { status: 'IN_PROGRESS', approvalRestartedFromStep: 1 },
    justification: note.trim(),
  })
}

// Evidence can be edited (removed/added) while the record is returned for
// changes, or while it is in progress and nobody has signed yet.
export async function canEditEvidence(qualificationId: string): Promise<boolean> {
  const qual = await prisma.qualificationRecord.findUnique({
    where:  { id: qualificationId },
    select: { status: true, signatories: { select: { status: true } } },
  })
  if (!qual) return false
  if (qual.status === 'RETURNED') return true
  return qual.status === 'IN_PROGRESS' && qual.signatories.every((s) => s.status === 'PENDING')
}

// Remove an evidence document — soft removal, it stays in the history.
export async function removeScannedDocument(
  qualificationId: string,
  docId:           string,
  reason:          string,
  actorId:         string
) {
  if (reason.trim().length < 10) throw new Error('Reason must be at least 10 characters')
  const actor = await getAuthzProfile(actorId)
  if (!canManageQualifications(actor)) {
    throw new Error('Only the QA department Trainer/Trainee can remove evidence documents')
  }
  if (!(await canEditEvidence(qualificationId))) {
    throw new Error('Evidence can only be changed while the record is returned for changes or not yet signed')
  }
  const doc = await prisma.scannedDocument.findUnique({ where: { id: docId } })
  if (!doc || doc.qualificationId !== qualificationId) throw new Error('Document not found')
  if (doc.removedAt) throw new Error('This document has already been removed')

  await prisma.scannedDocument.update({
    where: { id: docId },
    data:  { removedAt: new Date(), removedById: actorId, removedReason: reason.trim() },
  })

  await logAuditEvent({
    userId:        actorId,
    action:        'DELETE',
    module:        'QUALIFICATION',
    recordId:      qualificationId,
    recordType:    'ScannedDocument',
    beforeValue:   { fileName: doc.fileName, description: doc.description, active: true },
    afterValue:    { fileName: doc.fileName, active: false },
    justification: reason.trim(),
  })
}

// ── Upload scanned document ────────────────────────────────────────

export async function uploadScannedDocument(
  qualificationId: string,
  fileBuffer:       Buffer,
  fileName:         string,
  fileSize:         number,
  fileType:         string,
  description:      string,
  actorId:          string
) {
  const qual = await prisma.qualificationRecord.findUnique({
    where:  { id: qualificationId },
    select: { id: true, status: true },
  })
  if (!qual) throw new Error('Qualification record not found')
  if (!(await canEditEvidence(qualificationId))) {
    throw new Error('Evidence can only be added while the record is returned for changes or not yet signed')
  }

  // Validate file type
  const allowed = ['pdf', 'jpg', 'jpeg', 'png', 'mp4', 'mov', 'webm']
  const ext     = fileName.split('.').pop()?.toLowerCase() ?? ''
  if (!allowed.includes(ext)) {
    throw new Error('Only PDF, JPG, PNG and video (MP4, MOV, WEBM) files are allowed')
  }

  // Validate file size — 100MB max for evidence documents / videos
  if (fileSize > 100 * 1024 * 1024) {
    throw new Error('File size exceeds 100MB limit')
  }

  const mimeTypes: Record<string, string> = {
    pdf:  'application/pdf',
    jpg:  'image/jpeg',
    jpeg: 'image/jpeg',
    png:  'image/png',
    mp4:  'video/mp4',
    mov:  'video/quicktime',
    webm: 'video/webm',
  }

  const uploadResult = await uploadFile(
    fileBuffer,
    fileName,
    'qualifications',
    mimeTypes[ext] ?? 'application/octet-stream'
  )

  const doc = await prisma.scannedDocument.create({
    data: {
      qualificationId,
      fileUrl:     uploadResult.key,
      fileName,
      fileType:    ext,
      description,
      uploadedById: actorId,
    },
  })

  await logAuditEvent({
    userId:        actorId,
    action:        'UPLOAD',
    module:        'QUALIFICATION',
    recordId:      qualificationId,
    recordType:    'ScannedDocument',
    beforeValue:   null,
    afterValue:    { fileName, description, fileSize },
    justification: `Scanned qualification evidence uploaded: ${description}`,
  })

  return doc
}

// ── Get signed URL for a scanned document ─────────────────────────

export async function getScannedDocumentUrl(docId: string): Promise<string> {
  const doc = await prisma.scannedDocument.findUnique({
    where:  { id: docId },
    select: { fileUrl: true },
  })
  if (!doc) throw new Error('Document not found')
  return getSignedFileUrl(doc.fileUrl, 3600)
}

// ── Get certificate signed URL ────────────────────────────────────

export async function getCertificateUrl(certId: string): Promise<string> {
  const cert = await prisma.certificate.findUnique({
    where:  { id: certId },
    select: { fileUrl: true },
  })
  if (!cert) throw new Error('Certificate not found')
  return getSignedFileUrl(cert.fileUrl, 3600)
}

// ── Get competency matrix ─────────────────────────────────────────

export async function getCompetencyMatrix(filters?: {
  departmentId?:   string
  sectionId?:      string
  subordinateIds?: string[]   // ← new
}) {
  const persons = await prisma.person.findMany({
    where: {
      isActive: true,
      // Subordinate scoping takes priority over department/section filters
      ...(filters?.subordinateIds && filters.subordinateIds.length > 0
        ? { id: { in: filters.subordinateIds } }
        : {
            ...(filters?.departmentId && { departmentId: filters.departmentId }),
            ...(filters?.sectionId    && { sectionId:    filters.sectionId    }),
          }
      ),
    },
    select: {
      id:          true,
      name:        true,
      employeeId:  true,
      department:  { select: { name: true } },
      // Analyst (technique) qualifications only - reviewer records have no technique
      qualificationRecords: {
        where:  { type: 'ANALYST', techniqueId: { not: null } },
        select: {
          id:          true,
          status:      true,
          techniqueId: true,
        },
      },
    },
    orderBy: { name: 'asc' },
  })

  const techniques = await prisma.technique.findMany({
    where:   { isActive: true },
    select:  { id: true, name: true, code: true },
    orderBy: { name: 'asc' },
  })

  // techniqueId is non-null here (filtered above) — narrow the type for callers
  return {
    persons: persons.map((p) => ({
      ...p,
      qualificationRecords: p.qualificationRecords.flatMap((r) =>
        r.techniqueId ? [{ ...r, techniqueId: r.techniqueId }] : []
      ),
    })),
    techniques,
  }
}

// ── Get persons and techniques for form dropdowns ─────────────────

export async function getPersonsAndTechniques() {
  const [persons, techniques, departments] = await Promise.all([
    prisma.person.findMany({
      where:   { isActive: true },
      select:  { id: true, name: true, employeeId: true, designation: true },
      orderBy: { name: 'asc' },
    }),
    prisma.technique.findMany({
      where:   { isActive: true },
      select:  { id: true, name: true, code: true, type: true },
      orderBy: { name: 'asc' },
    }),
    prisma.department.findMany({
      where:   { isActive: true },
      select:  { id: true, name: true },
      orderBy: { name: 'asc' },
    }),
  ])

  return { persons, techniques, departments }
}
