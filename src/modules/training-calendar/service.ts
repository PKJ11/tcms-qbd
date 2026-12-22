// Training Calendar — unit-wise yearly plan with review, approval and versions.
//
// Workflow
//   1. A QA Trainer (Trainer role, Quality Assurance department) of a unit
//      prepares that unit's calendar for a year. It covers every department of
//      the unit: each training is for one department or for all of them.
//   2. The creator picks a reviewer from the QA Trainers and submits it.
//   3. The reviewer corrects it directly, or returns it with comments; the
//      creator corrects and resubmits.
//   4. The reviewer approves it and names the 2 QA Trainers of the unit who get
//      the reminders and assign the scheduled trainings (the "owners").
//   An approved version is locked. A change means a new revision (2.0, 3.0 …)
//   that goes through the same review; the approved version stays in force
//   until the new one is approved.
//
// A "unit" is a unit code (U1, U2 …) — the same unit exists once under every
// department. Plain server module (no 'use server').

import type { Prisma, TrainingCalendarStatus } from '@prisma/client'
import { prisma }            from '@/lib/prisma'
import { logAuditEvent }     from '@/modules/audit-trail'
import { ASSIGNABLE_PERSON } from '@/lib/permissions'
import { createAssignments } from '@/modules/assignments'
import { calendarLink }      from './links'

export { calendarLink }

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December']
export const ALL_DEPARTMENTS = 'ALL'
const OPEN_STATUSES: TrainingCalendarStatus[] = ['DRAFT', 'IN_REVIEW', 'RETURNED']
const AUDIT_MODULE = 'TRAINING_CALENDAR'

export class CalendarError extends Error {
  constructor(message: string, public status = 400) { super(message) }
}

export const versionLabel = (n: number) => `${n}.0`

// ── People ──────────────────────────────────────────────────────────

export interface Actor {
  id:        string
  name:      string
  isActive:  boolean
  roles:     string[]
  deptCode:  string
  unitCode:  string
}

export async function getActor(personId: string): Promise<Actor> {
  const p = await prisma.person.findUnique({
    where:  { id: personId },
    select: {
      id: true, name: true, isActive: true,
      roles:      { select: { role: true } },
      department: { select: { code: true } },
      unit:       { select: { code: true } },
    },
  })
  if (!p) throw new CalendarError('User not found', 404)
  return {
    id: p.id, name: p.name, isActive: p.isActive,
    roles: p.roles.map((r) => r.role),
    deptCode: p.department.code, unitCode: p.unit.code,
  }
}

export function isQaTrainer(a: Pick<Actor, 'isActive' | 'roles' | 'deptCode'>): boolean {
  return a.isActive && a.deptCode === 'QA' && a.roles.includes('TRAINER')
}

const QA_TRAINER_WHERE = {
  isActive:   true,
  department: { code: 'QA' },
  roles:      { some: { role: 'TRAINER' as const } },
}

// QA Trainers — of one unit, or of every unit (reviewer list)
export async function listQaTrainers(unitCode?: string) {
  const people = await prisma.person.findMany({
    where:   { ...QA_TRAINER_WHERE, ...(unitCode && { unit: { code: unitCode } }) },
    select:  { id: true, name: true, employeeId: true, designation: true, unit: { select: { code: true, name: true } } },
    orderBy: { name: 'asc' },
  })
  return people.map((p) => ({
    id: p.id, name: p.name, employeeId: p.employeeId, designation: p.designation,
    unitCode: p.unit.code, unitName: p.unit.name,
  }))
}

// Every unit code with its name, and every department that has that unit
export async function listCalendarUnits() {
  const units = await prisma.unit.findMany({
    where:   { isActive: true, department: { isActive: true } },
    select:  { code: true, name: true, department: { select: { id: true, name: true } } },
    orderBy: [{ code: 'asc' }],
  })
  const map = new Map<string, { code: string; name: string; departments: { id: string; name: string }[] }>()
  for (const u of units) {
    const e = map.get(u.code) ?? { code: u.code, name: u.name, departments: [] }
    e.departments.push(u.department)
    map.set(u.code, e)
  }
  return [...map.values()].map((u) => ({
    ...u, departments: u.departments.sort((a, b) => a.name.localeCompare(b.name)),
  }))
}

async function unitName(unitCode: string): Promise<string> {
  const u = await prisma.unit.findFirst({ where: { code: unitCode }, select: { name: true } })
  if (!u) throw new CalendarError('Unit not found', 404)
  return u.name
}

// ── Reading a calendar ──────────────────────────────────────────────

const CAL_SELECT = {
  id: true, unitCode: true, year: true, versionNo: true, status: true,
  submittedAt: true, returnComment: true, returnedAt: true, approvedAt: true,
  supersededAt: true, createdAt: true, updatedAt: true,
  createdBy: { select: { id: true, name: true } },
  reviewer:  { select: { id: true, name: true } },
  owners:    { select: { person: { select: { id: true, name: true, employeeId: true } } } },
} satisfies Prisma.TrainingCalendarSelect

type CalRecord = Prisma.TrainingCalendarGetPayload<{ select: typeof CAL_SELECT }>

function versionDTO(c: CalRecord) {
  return {
    id:            c.id,
    versionNo:     c.versionNo,
    version:       versionLabel(c.versionNo),
    status:        c.status,
    createdBy:     c.createdBy,
    reviewer:      c.reviewer,
    owners:        c.owners.map((o) => o.person),
    submittedAt:   c.submittedAt,
    returnComment: c.returnComment,
    returnedAt:    c.returnedAt,
    approvedAt:    c.approvedAt,
    supersededAt:  c.supersededAt,
    createdAt:     c.createdAt,
    updatedAt:     c.updatedAt,
  }
}
export type CalendarVersionDTO = ReturnType<typeof versionDTO>

export interface CalendarItemDTO {
  id:           string
  topicId:      string
  topicName:    string
  sopReference: string | null
  topicActive:  boolean
  departmentId: string | null
  department:   string   // name, or "All departments"
  months:       number[] // 1–12
  // Per planned month (approved versions only): the slot and its progress
  slots: Record<number, {
    slotId:      string
    completedAt: Date | null
    completedBy: string | null
    assigned:    number
    completed:   number
  }>
}

export async function getCalendarView(input: {
  unitCode: string; year: number; actorId: string; versionId?: string | null
}) {
  const actor = await getActor(input.actorId)
  const name  = await unitName(input.unitCode)

  const versions = await prisma.trainingCalendar.findMany({
    where:   { unitCode: input.unitCode, year: input.year },
    select:  CAL_SELECT,
    orderBy: { versionNo: 'desc' },
  })
  const approved = versions.find((v) => v.status === 'APPROVED') ?? null
  const open     = versions.find((v) => OPEN_STATUSES.includes(v.status)) ?? null

  // Which version to show: the one asked for; else the open revision to its
  // creator / reviewer; else the version in force; else the open one.
  let selected = input.versionId ? versions.find((v) => v.id === input.versionId) ?? null : null
  if (!selected) {
    const involved = open && (open.createdBy.id === actor.id || open.reviewer?.id === actor.id)
    selected = (involved ? open : approved ?? open) ?? null
  }

  const qa         = isQaTrainer(actor)
  const sameUnit   = actor.unitCode === input.unitCode
  const isOwner    = !!approved?.owners.some((o) => o.person.id === actor.id)

  const permissions = {
    canCreate:   qa && sameUnit && versions.length === 0,
    canRevise:   qa && sameUnit && !!approved && !open,
    canEdit:     !!selected && (
      (['DRAFT', 'RETURNED'].includes(selected.status) && selected.createdBy.id === actor.id) ||
      (selected.status === 'IN_REVIEW' && selected.reviewer?.id === actor.id)
    ),
    canSubmit:   !!selected && ['DRAFT', 'RETURNED'].includes(selected.status) && selected.createdBy.id === actor.id,
    canReview:   !!selected && selected.status === 'IN_REVIEW' && selected.reviewer?.id === actor.id,
    canDiscard:  !!selected && ['DRAFT', 'RETURNED'].includes(selected.status) && selected.createdBy.id === actor.id,
    // Only the 2 owners of the approved calendar assign from it
    isOwner,
    canAssign:   isOwner && selected?.status === 'APPROVED',
    canViewReport: actor.roles.includes('TRAINER') || actor.roles.includes('VIEWER'),
  }

  let items: CalendarItemDTO[] = []
  if (selected) {
    const rows = await prisma.trainingCalendarItem.findMany({
      where:   { calendarId: selected.id },
      orderBy: [{ orderIndex: 'asc' }],
      select:  {
        id: true, topicId: true, departmentId: true, months: true,
        topic:      { select: { name: true, sopReference: true, isActive: true } },
        department: { select: { name: true } },
      },
    })

    // Progress of each planned month, for approved / superseded versions
    const slotMap = new Map<string, CalendarItemDTO['slots'][number]>()
    if (selected.status === 'APPROVED' || selected.status === 'SUPERSEDED') {
      const slots = await prisma.trainingCalendarSlot.findMany({
        where:  { unitCode: input.unitCode, year: input.year },
        select: {
          id: true, month: true, topicId: true, departmentKey: true, completedAt: true,
          completedBy: { select: { name: true } },
          assignments: { where: { status: { not: 'CANCELLED' } }, select: { status: true } },
        },
      })
      for (const s of slots) {
        slotMap.set(`${s.topicId}:${s.departmentKey}:${s.month}`, {
          slotId:      s.id,
          completedAt: s.completedAt,
          completedBy: s.completedBy?.name ?? null,
          assigned:    s.assignments.length,
          completed:   s.assignments.filter((a) => a.status === 'COMPLETED').length,
        })
      }
    }

    items = rows.map((r) => {
      const deptKey = r.departmentId ?? ALL_DEPARTMENTS
      const slots: CalendarItemDTO['slots'] = {}
      for (const m of r.months) {
        const s = slotMap.get(`${r.topicId}:${deptKey}:${m}`)
        if (s) slots[m] = s
      }
      return {
        id:           r.id,
        topicId:      r.topicId,
        topicName:    r.topic.name,
        sopReference: r.topic.sopReference,
        topicActive:  r.topic.isActive,
        departmentId: r.departmentId,
        department:   r.department?.name ?? 'All departments',
        months:       [...r.months].sort((a, b) => a - b),
        slots,
      }
    })
  }

  return {
    unit:     { code: input.unitCode, name },
    year:     input.year,
    versions: versions.map(versionDTO),
    selected: selected ? versionDTO(selected) : null,
    approvedId: approved?.id ?? null,
    openId:     open?.id ?? null,
    items,
    permissions,
  }
}
export type CalendarView = Awaited<ReturnType<typeof getCalendarView>>

// Topics that can be put on a calendar version
export async function getAddableTopics(calendarId: string) {
  const [topics, existing] = await Promise.all([
    prisma.trainingTopic.findMany({
      where:   { isActive: true },
      select:  { id: true, name: true, sopReference: true },
      orderBy: { name: 'asc' },
    }),
    prisma.trainingCalendarItem.findMany({
      where:  { calendarId },
      select: { topicId: true, departmentId: true },
    }),
  ])
  return topics.map((t) => ({
    ...t,
    // department keys this topic is already on
    onCalendarFor: existing.filter((e) => e.topicId === t.id).map((e) => e.departmentId ?? ALL_DEPARTMENTS),
  }))
}

// ── Guards ──────────────────────────────────────────────────────────

async function loadCalendar(calendarId: string) {
  const c = await prisma.trainingCalendar.findUnique({ where: { id: calendarId }, select: CAL_SELECT })
  if (!c) throw new CalendarError('Calendar not found', 404)
  return c
}

function assertCanEdit(c: CalRecord, actor: Actor) {
  const creatorEditing  = ['DRAFT', 'RETURNED'].includes(c.status) && c.createdBy.id === actor.id
  const reviewerEditing = c.status === 'IN_REVIEW' && c.reviewer?.id === actor.id
  if (!creatorEditing && !reviewerEditing) {
    if (c.status === 'APPROVED' || c.status === 'SUPERSEDED') {
      throw new CalendarError('An approved calendar is locked. Start a new revision to change it.', 403)
    }
    throw new CalendarError('Only the creator (while preparing) or the reviewer (while reviewing) can change this calendar.', 403)
  }
}

function describe(c: { unitCode: string; year: number; versionNo: number }) {
  return `${c.unitCode} ${c.year} calendar version ${versionLabel(c.versionNo)}`
}

// ── Creating ────────────────────────────────────────────────────────

export async function createCalendar(input: {
  unitCode: string; year: number; actorId: string; copyPreviousYear?: boolean
}) {
  const actor = await getActor(input.actorId)
  if (!isQaTrainer(actor)) throw new CalendarError('Only a QA Trainer can create a Training Calendar.', 403)
  if (actor.unitCode !== input.unitCode) {
    throw new CalendarError('A QA Trainer creates the calendar of their own unit only.', 403)
  }
  await unitName(input.unitCode)
  const exists = await prisma.trainingCalendar.count({ where: { unitCode: input.unitCode, year: input.year } })
  if (exists > 0) throw new CalendarError('A calendar for this unit and year already exists.')

  // Optionally start from last year's approved calendar
  let copyItems: { topicId: string; departmentId: string | null; months: number[]; orderIndex: number }[] = []
  if (input.copyPreviousYear) {
    const prev = await prisma.trainingCalendar.findFirst({
      where:  { unitCode: input.unitCode, year: input.year - 1, status: 'APPROVED' },
      select: { items: { select: { topicId: true, departmentId: true, months: true, orderIndex: true, topic: { select: { isActive: true } } } } },
    })
    copyItems = (prev?.items ?? []).filter((i) => i.topic.isActive)
      .map(({ topic: _t, ...rest }) => rest)
  }

  const cal = await prisma.trainingCalendar.create({
    data: {
      unitCode: input.unitCode, year: input.year, versionNo: 1, status: 'DRAFT',
      createdById: actor.id,
      items: { create: copyItems },
    },
  })
  await logAuditEvent({
    userId: actor.id, action: 'CREATE', module: AUDIT_MODULE,
    recordId: cal.id, recordType: 'TrainingCalendar', beforeValue: null,
    afterValue: { unitCode: cal.unitCode, year: cal.year, version: versionLabel(1), status: 'DRAFT', copiedItems: copyItems.length },
    justification: `Training Calendar created — ${describe(cal)}${copyItems.length ? ` (started from ${input.year - 1}, ${copyItems.length} trainings)` : ''}`,
  })
  return cal
}

// A new revision of the approved version — copies its trainings
export async function startRevision(input: { unitCode: string; year: number; actorId: string }) {
  const actor = await getActor(input.actorId)
  if (!isQaTrainer(actor) || actor.unitCode !== input.unitCode) {
    throw new CalendarError('Only a QA Trainer of this unit can start a revision.', 403)
  }
  const versions = await prisma.trainingCalendar.findMany({
    where:  { unitCode: input.unitCode, year: input.year },
    select: { id: true, versionNo: true, status: true },
  })
  if (versions.some((v) => OPEN_STATUSES.includes(v.status))) {
    throw new CalendarError('A revision of this calendar is already in progress.')
  }
  const approved = versions.find((v) => v.status === 'APPROVED')
  if (!approved) throw new CalendarError('There is no approved calendar to revise.')
  const items = await prisma.trainingCalendarItem.findMany({
    where:  { calendarId: approved.id },
    select: { topicId: true, departmentId: true, months: true, orderIndex: true },
  })
  const versionNo = Math.max(...versions.map((v) => v.versionNo)) + 1

  const cal = await prisma.trainingCalendar.create({
    data: {
      unitCode: input.unitCode, year: input.year, versionNo, status: 'DRAFT',
      createdById: actor.id,
      items: { create: items },
    },
  })
  await logAuditEvent({
    userId: actor.id, action: 'CREATE', module: AUDIT_MODULE,
    recordId: cal.id, recordType: 'TrainingCalendar', beforeValue: { approvedVersion: versionLabel(approved.versionNo) },
    afterValue: { unitCode: cal.unitCode, year: cal.year, version: versionLabel(versionNo), status: 'DRAFT' },
    justification: `Training Calendar revision started — ${describe(cal)} (from version ${versionLabel(approved.versionNo)})`,
  })
  return cal
}

// The creator throws away a version that is not approved
export async function discardCalendar(input: { calendarId: string; actorId: string }) {
  const actor = await getActor(input.actorId)
  const c     = await loadCalendar(input.calendarId)
  if (!['DRAFT', 'RETURNED'].includes(c.status) || c.createdBy.id !== actor.id) {
    throw new CalendarError('Only the creator can discard a calendar that has not been approved and is not in review.', 403)
  }
  const items = await prisma.trainingCalendarItem.count({ where: { calendarId: c.id } })
  await prisma.trainingCalendar.delete({ where: { id: c.id } })
  await logAuditEvent({
    userId: actor.id, action: 'DELETE', module: AUDIT_MODULE,
    recordId: c.id, recordType: 'TrainingCalendar',
    beforeValue: { unitCode: c.unitCode, year: c.year, version: versionLabel(c.versionNo), status: c.status, items },
    afterValue: null,
    justification: `Training Calendar discarded — ${describe(c)}`,
  })
}

// ── Editing (creator while preparing, reviewer while reviewing) ─────

async function itemSnapshot(itemId: string) {
  return prisma.trainingCalendarItem.findUnique({
    where:  { id: itemId },
    select: {
      id: true, calendarId: true, topicId: true, departmentId: true, months: true,
      topic:      { select: { name: true } },
      department: { select: { name: true } },
    },
  })
}

function cleanMonths(months: unknown): number[] {
  if (!Array.isArray(months)) throw new CalendarError('months must be a list of 1–12')
  const set = new Set<number>()
  for (const m of months) {
    if (!Number.isInteger(m) || m < 1 || m > 12) throw new CalendarError('months must be between 1 and 12')
    set.add(m)
  }
  return [...set].sort((a, b) => a - b)
}

async function assertDepartmentOfUnit(unitCode: string, departmentId: string | null) {
  if (!departmentId) return
  const ok = await prisma.unit.count({ where: { code: unitCode, departmentId, isActive: true } })
  if (!ok) throw new CalendarError('That department does not have this unit.')
}

export async function addItems(input: {
  calendarId: string; topicIds: string[]; departmentId: string | null; months?: number[]; actorId: string
}) {
  const actor = await getActor(input.actorId)
  const c     = await loadCalendar(input.calendarId)
  assertCanEdit(c, actor)
  await assertDepartmentOfUnit(c.unitCode, input.departmentId)
  const months = cleanMonths(input.months ?? [])

  const [topics, existing, maxOrder] = await Promise.all([
    prisma.trainingTopic.findMany({
      where:  { id: { in: input.topicIds }, isActive: true },
      select: { id: true, name: true },
    }),
    prisma.trainingCalendarItem.findMany({
      where:  { calendarId: c.id, topicId: { in: input.topicIds }, departmentId: input.departmentId },
      select: { topicId: true },
    }),
    prisma.trainingCalendarItem.aggregate({ where: { calendarId: c.id }, _max: { orderIndex: true } }),
  ])
  const already = new Set(existing.map((e) => e.topicId))
  const toAdd   = topics.filter((t) => !already.has(t.id))
  if (toAdd.length === 0) return { added: 0 }

  let order = (maxOrder._max.orderIndex ?? -1) + 1
  await prisma.trainingCalendarItem.createMany({
    data: toAdd.map((t) => ({
      calendarId: c.id, topicId: t.id, departmentId: input.departmentId, months, orderIndex: order++,
    })),
  })
  const deptName = input.departmentId
    ? (await prisma.department.findUnique({ where: { id: input.departmentId }, select: { name: true } }))?.name
    : 'All departments'
  await logAuditEvent({
    userId: actor.id, action: 'UPDATE', module: AUDIT_MODULE,
    recordId: c.id, recordType: 'TrainingCalendar', beforeValue: null,
    afterValue: { added: toAdd.map((t) => t.name), department: deptName, months },
    justification: `Trainings added to ${describe(c)}${c.status === 'IN_REVIEW' ? ' by the reviewer' : ''}`,
  })
  return { added: toAdd.length }
}

export async function updateItem(input: {
  itemId: string; months?: number[]; departmentId?: string | null; actorId: string
}) {
  const actor  = await getActor(input.actorId)
  const before = await itemSnapshot(input.itemId)
  if (!before) throw new CalendarError('Training not found on the calendar', 404)
  const c = await loadCalendar(before.calendarId)
  assertCanEdit(c, actor)

  const data: Prisma.TrainingCalendarItemUpdateInput = {}
  if (input.months !== undefined) data.months = cleanMonths(input.months)
  if (input.departmentId !== undefined) {
    await assertDepartmentOfUnit(c.unitCode, input.departmentId)
    const dup = await prisma.trainingCalendarItem.count({
      where: { calendarId: c.id, topicId: before.topicId, departmentId: input.departmentId, NOT: { id: before.id } },
    })
    if (dup) throw new CalendarError('This training is already on the calendar for that department.')
    data.department = input.departmentId ? { connect: { id: input.departmentId } } : { disconnect: true }
  }
  await prisma.trainingCalendarItem.update({ where: { id: before.id }, data })
  const after = await itemSnapshot(before.id)

  await logAuditEvent({
    userId: actor.id, action: 'UPDATE', module: AUDIT_MODULE,
    recordId: c.id, recordType: 'TrainingCalendar',
    beforeValue: { training: before.topic.name, department: before.department?.name ?? 'All departments', months: before.months },
    afterValue:  { training: after?.topic.name, department: after?.department?.name ?? 'All departments', months: after?.months },
    justification: `Training changed on ${describe(c)}${c.status === 'IN_REVIEW' ? ' by the reviewer' : ''}`,
  })
}

export async function removeItem(input: { itemId: string; actorId: string }) {
  const actor  = await getActor(input.actorId)
  const before = await itemSnapshot(input.itemId)
  if (!before) throw new CalendarError('Training not found on the calendar', 404)
  const c = await loadCalendar(before.calendarId)
  assertCanEdit(c, actor)
  await prisma.trainingCalendarItem.delete({ where: { id: before.id } })
  await logAuditEvent({
    userId: actor.id, action: 'DELETE', module: AUDIT_MODULE,
    recordId: c.id, recordType: 'TrainingCalendar',
    beforeValue: { training: before.topic.name, department: before.department?.name ?? 'All departments', months: before.months },
    afterValue: null,
    justification: `Training removed from ${describe(c)}${c.status === 'IN_REVIEW' ? ' by the reviewer' : ''}`,
  })
}

// ── Review ──────────────────────────────────────────────────────────

async function notify(personIds: string[], n: { title: string; message: string; link: string; type?: 'ASSIGNMENT' | 'DUE_SOON' | 'OVERDUE' }) {
  const ids = [...new Set(personIds)]
  if (ids.length === 0) return
  await prisma.notification.createMany({
    data: ids.map((personId) => ({
      personId, type: n.type ?? 'ASSIGNMENT', channel: 'IN_APP' as const,
      title: n.title, message: n.message, link: n.link,
    })),
  })
}


export async function submitForReview(input: { calendarId: string; reviewerId: string; actorId: string }) {
  const actor = await getActor(input.actorId)
  const c     = await loadCalendar(input.calendarId)
  if (!['DRAFT', 'RETURNED'].includes(c.status) || c.createdBy.id !== actor.id) {
    throw new CalendarError('Only the creator can submit this calendar for review.', 403)
  }
  if (input.reviewerId === actor.id) throw new CalendarError('You cannot review your own calendar — pick another QA Trainer.')
  const reviewer = await getActor(input.reviewerId)
  if (!isQaTrainer(reviewer)) throw new CalendarError('The reviewer must be an active QA Trainer.')

  const items = await prisma.trainingCalendarItem.findMany({ where: { calendarId: c.id }, select: { months: true } })
  if (items.length === 0) throw new CalendarError('Add at least one training before submitting.')
  if (items.some((i) => i.months.length === 0)) {
    throw new CalendarError('Every training needs at least one planned month before submitting.')
  }

  await prisma.trainingCalendar.update({
    where: { id: c.id },
    data:  { status: 'IN_REVIEW', reviewerId: reviewer.id, submittedAt: new Date() },
  })
  await logAuditEvent({
    userId: actor.id, action: 'UPDATE', module: AUDIT_MODULE,
    recordId: c.id, recordType: 'TrainingCalendar',
    beforeValue: { status: c.status, reviewer: c.reviewer?.name ?? null },
    afterValue:  { status: 'IN_REVIEW', reviewer: reviewer.name },
    justification: `${describe(c)} submitted for review to ${reviewer.name}`,
  })
  await notify([reviewer.id], {
    title:   `Training Calendar to review — ${c.unitCode} ${c.year} v${versionLabel(c.versionNo)}`,
    message: `${actor.name} submitted the ${c.year} Training Calendar of ${c.unitCode} (version ${versionLabel(c.versionNo)}) for your review. Correct it, return it with comments, or approve it.`,
    link:    calendarLink(c.unitCode, c.year),
  })
}

export async function returnForCorrection(input: { calendarId: string; comment: string; actorId: string }) {
  const actor = await getActor(input.actorId)
  const c     = await loadCalendar(input.calendarId)
  if (c.status !== 'IN_REVIEW' || c.reviewer?.id !== actor.id) {
    throw new CalendarError('Only the reviewer can return this calendar.', 403)
  }
  const comment = input.comment?.trim()
  if (!comment) throw new CalendarError('Write what needs to be corrected.')

  await prisma.trainingCalendar.update({
    where: { id: c.id },
    data:  { status: 'RETURNED', returnComment: comment, returnedAt: new Date() },
  })
  await logAuditEvent({
    userId: actor.id, action: 'REJECT', module: AUDIT_MODULE,
    recordId: c.id, recordType: 'TrainingCalendar',
    beforeValue: { status: 'IN_REVIEW' },
    afterValue:  { status: 'RETURNED', comment },
    justification: `${describe(c)} returned to ${c.createdBy.name} for correction: ${comment}`,
  })
  await notify([c.createdBy.id], {
    title:   `Training Calendar returned for correction — ${c.unitCode} ${c.year}`,
    message: `${actor.name} returned the ${c.year} Training Calendar of ${c.unitCode} (version ${versionLabel(c.versionNo)}): "${comment}". Correct it and submit it again.`,
    link:    calendarLink(c.unitCode, c.year),
  })
}

// How many owners an approval needs: 2, or every QA Trainer of the unit when
// it has fewer than 2.
export async function requiredOwnerCount(unitCode: string) {
  const n = await prisma.person.count({ where: { ...QA_TRAINER_WHERE, unit: { code: unitCode } } })
  return Math.min(2, n)
}

async function assertOwners(unitCode: string, ownerIds: string[]) {
  const ids = [...new Set(ownerIds)]
  const need = await requiredOwnerCount(unitCode)
  if (need === 0) throw new CalendarError(`${unitCode} has no active QA Trainer to receive the reminders.`)
  if (ids.length !== need) {
    throw new CalendarError(need === 2
      ? 'Select 2 different QA Trainers of the unit.'
      : 'Select the QA Trainer of the unit.')
  }
  const valid = await prisma.person.findMany({
    where:  { id: { in: ids }, ...QA_TRAINER_WHERE, unit: { code: unitCode } },
    select: { id: true, name: true },
  })
  if (valid.length !== ids.length) throw new CalendarError('The owners must be active QA Trainers of this unit.')
  return valid
}

// Make sure a slot row exists for every planned month of a version
async function ensureSlots(tx: Prisma.TransactionClient, calendarId: string, unitCode: string, year: number) {
  const items = await tx.trainingCalendarItem.findMany({
    where:  { calendarId },
    select: { topicId: true, departmentId: true, months: true },
  })
  const data = items.flatMap((i) => i.months.map((month) => ({
    unitCode, year, month, topicId: i.topicId, departmentKey: i.departmentId ?? ALL_DEPARTMENTS,
  })))
  if (data.length > 0) await tx.trainingCalendarSlot.createMany({ data, skipDuplicates: true })
}

export async function approveCalendar(input: { calendarId: string; ownerIds: string[]; actorId: string }) {
  const actor = await getActor(input.actorId)
  const c     = await loadCalendar(input.calendarId)
  if (c.status !== 'IN_REVIEW' || c.reviewer?.id !== actor.id) {
    throw new CalendarError('Only the reviewer can approve this calendar.', 403)
  }
  if (!isQaTrainer(actor)) throw new CalendarError('The reviewer must be an active QA Trainer.', 403)
  const owners = await assertOwners(c.unitCode, input.ownerIds)
  const items  = await prisma.trainingCalendarItem.count({ where: { calendarId: c.id } })
  if (items === 0) throw new CalendarError('The calendar has no trainings.')

  const previous = await prisma.trainingCalendar.findFirst({
    where:  { unitCode: c.unitCode, year: c.year, status: 'APPROVED' },
    select: { id: true, versionNo: true },
  })
  const now = new Date()
  await prisma.$transaction(async (tx) => {
    if (previous) {
      await tx.trainingCalendar.update({
        where: { id: previous.id },
        data:  { status: 'SUPERSEDED', supersededAt: now },
      })
    }
    await tx.trainingCalendar.update({
      where: { id: c.id },
      data:  { status: 'APPROVED', approvedAt: now },
    })
    await tx.trainingCalendarOwner.deleteMany({ where: { calendarId: c.id } })
    await tx.trainingCalendarOwner.createMany({
      data: owners.map((o) => ({ calendarId: c.id, personId: o.id, setById: actor.id })),
    })
    await ensureSlots(tx, c.id, c.unitCode, c.year)
  })

  await logAuditEvent({
    userId: actor.id, action: 'APPROVE', module: AUDIT_MODULE,
    recordId: c.id, recordType: 'TrainingCalendar',
    beforeValue: { status: 'IN_REVIEW', versionInForce: previous ? versionLabel(previous.versionNo) : null },
    afterValue:  { status: 'APPROVED', version: versionLabel(c.versionNo), owners: owners.map((o) => o.name) },
    justification: `${describe(c)} approved — reminders and assigning by ${owners.map((o) => o.name).join(' and ')}` +
      (previous ? `; version ${versionLabel(previous.versionNo)} superseded` : ''),
  })
  await notify([c.createdBy.id], {
    title:   `Training Calendar approved — ${c.unitCode} ${c.year} v${versionLabel(c.versionNo)}`,
    message: `${actor.name} approved the ${c.year} Training Calendar of ${c.unitCode} (version ${versionLabel(c.versionNo)}).`,
    link:    calendarLink(c.unitCode, c.year),
  })
  await notify(owners.map((o) => o.id), {
    title:   `You assign the ${c.unitCode} ${c.year} Training Calendar trainings`,
    message: `${actor.name} approved the ${c.year} Training Calendar of ${c.unitCode} (version ${versionLabel(c.versionNo)}) and named you to receive its reminders and assign its scheduled trainings to the users of ${c.unitCode}.`,
    link:    calendarLink(c.unitCode, c.year),
  })
}

// ── Owners: replace (Admin, on deactivation / move) ─────────────────

// Approved calendars (this year onwards) where the person is an owner
export async function calendarsOwnedBy(personId: string) {
  const rows = await prisma.trainingCalendarOwner.findMany({
    where:  { personId, calendar: { status: 'APPROVED', year: { gte: new Date().getFullYear() } } },
    select: {
      calendar: {
        select: {
          id: true, unitCode: true, year: true, versionNo: true,
          owners: { select: { personId: true } },
        },
      },
    },
  })
  return rows.map((r) => ({
    calendarId: r.calendar.id,
    unitCode:   r.calendar.unitCode,
    year:       r.calendar.year,
    version:    versionLabel(r.calendar.versionNo),
    otherOwnerIds: r.calendar.owners.map((o) => o.personId).filter((id) => id !== personId),
  }))
}

// Candidates to replace a person as owner: QA Trainers of the unit who are
// not already owners of those calendars (and not the person themself).
export async function replacementCandidates(personId: string) {
  const owned = await calendarsOwnedBy(personId)
  if (owned.length === 0) return { owned, candidates: [] }
  const unitCodes = [...new Set(owned.map((o) => o.unitCode))]
  const exclude   = new Set([personId, ...owned.flatMap((o) => o.otherOwnerIds)])
  const all = (await Promise.all(unitCodes.map((u) => listQaTrainers(u)))).flat()
  return { owned, candidates: all.filter((p) => !exclude.has(p.id)) }
}

// Hand the person's owner role on every current approved calendar to the
// replacement. Called by the Admin flow before deactivating / moving them.
export async function replaceOwner(input: {
  personId: string; replacementId: string | null; actorId: string; reason: string
}) {
  const owned = await calendarsOwnedBy(input.personId)
  if (owned.length === 0) return { replaced: 0 }

  const person = await prisma.person.findUnique({ where: { id: input.personId }, select: { name: true } })
  let replacement: { id: string; name: string } | null = null
  if (input.replacementId) {
    replacement = await prisma.person.findFirst({
      where:  { id: input.replacementId, ...QA_TRAINER_WHERE },
      select: { id: true, name: true },
    })
    if (!replacement) throw new CalendarError('The replacement must be an active QA Trainer.')
  }

  for (const o of owned) {
    if (!replacement) {
      // Only allowed when the unit has no other QA Trainer to take over
      const others = (await listQaTrainers(o.unitCode))
        .filter((p) => p.id !== input.personId && !o.otherOwnerIds.includes(p.id))
      if (others.length > 0) {
        throw new CalendarError(`Select who takes over the ${o.unitCode} ${o.year} Training Calendar reminders and assigning.`)
      }
    } else {
      const rep = await getActor(replacement.id)
      if (rep.unitCode !== o.unitCode) throw new CalendarError(`The replacement must be a QA Trainer of ${o.unitCode}.`)
      if (o.otherOwnerIds.includes(replacement.id)) throw new CalendarError(`${replacement.name} is already an owner of that calendar.`)
    }

    await prisma.$transaction(async (tx) => {
      await tx.trainingCalendarOwner.deleteMany({ where: { calendarId: o.calendarId, personId: input.personId } })
      if (replacement) {
        await tx.trainingCalendarOwner.create({
          data: { calendarId: o.calendarId, personId: replacement.id, setById: input.actorId },
        })
      }
    })
    await logAuditEvent({
      userId: input.actorId, action: 'UPDATE', module: AUDIT_MODULE,
      recordId: o.calendarId, recordType: 'TrainingCalendar',
      beforeValue: { owner: person?.name },
      afterValue:  { owner: replacement?.name ?? null },
      justification: `${o.unitCode} ${o.year} Training Calendar (version ${o.version}) — reminders and assigning moved from ${person?.name} to ${replacement?.name ?? 'nobody (no other QA Trainer in the unit)'}: ${input.reason}`,
    })
    if (replacement) {
      await notify([replacement.id], {
        title:   `You assign the ${o.unitCode} ${o.year} Training Calendar trainings`,
        message: `You now receive the reminders and assign the scheduled trainings of the ${o.year} Training Calendar of ${o.unitCode}, in place of ${person?.name}.`,
        link:    calendarLink(o.unitCode, o.year),
      })
    }
  }
  return { replaced: owned.length }
}

// ── Owners: assigning and completion ────────────────────────────────

async function loadSlotForOwner(slotId: string, actorId: string) {
  const slot = await prisma.trainingCalendarSlot.findUnique({
    where:  { id: slotId },
    select: {
      id: true, unitCode: true, year: true, month: true, topicId: true, departmentKey: true, completedAt: true,
      topic: { select: { name: true, isActive: true } },
    },
  })
  if (!slot) throw new CalendarError('Scheduled training not found', 404)
  const approved = await prisma.trainingCalendar.findFirst({
    where:  { unitCode: slot.unitCode, year: slot.year, status: 'APPROVED' },
    select: {
      id: true, versionNo: true,
      owners: { select: { personId: true } },
      items:  { where: { topicId: slot.topicId }, select: { departmentId: true, months: true } },
    },
  })
  if (!approved) throw new CalendarError('This calendar is not approved.')
  if (!approved.owners.some((o) => o.personId === actorId)) {
    throw new CalendarError('Only the 2 QA Trainers named on the approved calendar can do this.', 403)
  }
  const planned = approved.items.some((i) =>
    (i.departmentId ?? ALL_DEPARTMENTS) === slot.departmentKey && i.months.includes(slot.month))
  if (!planned) throw new CalendarError('This month is no longer planned on the approved calendar.')
  return { slot, approved }
}

// People of the slot's unit (and department) — who the training is for
async function slotPeople(slot: { unitCode: string; departmentKey: string }) {
  return prisma.person.findMany({
    where: {
      isActive: true, ...ASSIGNABLE_PERSON,
      unit: { code: slot.unitCode },
      ...(slot.departmentKey !== ALL_DEPARTMENTS && { departmentId: slot.departmentKey }),
    },
    select: {
      id: true, name: true, employeeId: true, designation: true,
      department: { select: { id: true, name: true } },
    },
    orderBy: [{ department: { name: 'asc' } }, { name: 'asc' }],
  })
}

export async function getAssignCandidates(input: { slotId: string; actorId: string }) {
  const { slot } = await loadSlotForOwner(input.slotId, input.actorId)
  const [people, assigned] = await Promise.all([
    slotPeople(slot),
    prisma.trainingAssignment.findMany({
      where:  { calendarSlotId: slot.id, status: { not: 'CANCELLED' } },
      select: { personId: true, status: true },
    }),
  ])
  const byPerson = new Map(assigned.map((a) => [a.personId, a.status]))
  return {
    slot: {
      id: slot.id, month: slot.month, monthName: MONTH_NAMES[slot.month - 1], year: slot.year,
      unitCode: slot.unitCode, topicName: slot.topic.name, topicActive: slot.topic.isActive,
    },
    defaultDueDate: new Date(slot.year, slot.month, 0, 12).toISOString().slice(0, 10),
    people: people.map((p) => ({
      ...p,
      isSelf: p.id === input.actorId,
      assignedStatus: byPerson.get(p.id) ?? null,
    })),
  }
}

export async function assignFromCalendar(input: {
  slotId: string; personIds: string[]; dueDate: string; actorId: string
}) {
  const { slot, approved } = await loadSlotForOwner(input.slotId, input.actorId)
  if (!slot.topic.isActive) throw new CalendarError('This topic is inactive and cannot be assigned.')
  const due = new Date(input.dueDate)
  if (!input.dueDate || Number.isNaN(due.getTime())) throw new CalendarError('Pick a due date.')

  // Only people of this unit / department, not yet assigned from this month
  const people  = await slotPeople(slot)
  const inScope = new Set(people.map((p) => p.id))
  const already = new Set((await prisma.trainingAssignment.findMany({
    where:  { calendarSlotId: slot.id, status: { not: 'CANCELLED' } },
    select: { personId: true },
  })).map((a) => a.personId))
  const personIds = [...new Set(input.personIds)].filter((id) => inScope.has(id) && !already.has(id) && id !== input.actorId)
  if (personIds.length === 0) throw new CalendarError('Select at least one user who has not been assigned this training yet.')

  const before = new Date()
  const result = await createAssignments(
    { topicId: slot.topicId, personIds, trigger: 'SCHEDULE', dueDate: input.dueDate },
    `Assigned from the ${slot.unitCode} ${slot.year} Training Calendar (version ${versionLabel(approved.versionNo)}) — ${MONTH_NAMES[slot.month - 1]} ${slot.year}`,
    input.actorId,
  )
  // Link the new assignments to the scheduled month (report + reminders)
  await prisma.trainingAssignment.updateMany({
    where: {
      personId: { in: personIds }, topicId: slot.topicId, assignedById: input.actorId,
      trigger: 'SCHEDULE', createdAt: { gte: before }, calendarSlotId: null,
    },
    data: { calendarSlotId: slot.id },
  })
  return result
}

export async function setSlotCompleted(input: { slotId: string; completed: boolean; actorId: string }) {
  const { slot, approved } = await loadSlotForOwner(input.slotId, input.actorId)
  await prisma.trainingCalendarSlot.update({
    where: { id: slot.id },
    data:  input.completed
      ? { completedAt: new Date(), completedById: input.actorId }
      : { completedAt: null, completedById: null, lastReminderSlot: null },
  })
  await logAuditEvent({
    userId: input.actorId, action: 'UPDATE', module: AUDIT_MODULE,
    recordId: approved.id, recordType: 'TrainingCalendar',
    beforeValue: { training: slot.topic.name, month: `${MONTH_NAMES[slot.month - 1]} ${slot.year}`, completed: !!slot.completedAt },
    afterValue:  { training: slot.topic.name, month: `${MONTH_NAMES[slot.month - 1]} ${slot.year}`, completed: input.completed },
    justification: input.completed
      ? `"${slot.topic.name}" (${MONTH_NAMES[slot.month - 1]} ${slot.year}, ${slot.unitCode}) marked completed on the Training Calendar — reminders stopped`
      : `Completion of "${slot.topic.name}" (${MONTH_NAMES[slot.month - 1]} ${slot.year}, ${slot.unitCode}) undone on the Training Calendar`,
  })
}

// ── Monthly report ──────────────────────────────────────────────────

export interface MonthlyReportRow {
  slotId:       string | null
  topicName:    string
  department:   string
  inScope:      number   // users of the unit (and department) the training is for
  assigned:     number
  completed:    number
  inProgress:   number
  notStarted:   number
  overdue:      number
  failed:       number
  people: {
    id: string; name: string; employeeId: string; department: string
    status: string   // NOT_ASSIGNED or the assignment status
    completedAt: Date | null
  }[]
}

export async function getMonthlyReport(input: {
  unitCode: string; year: number; month: number; departmentId: string | null
}) {
  const name = await unitName(input.unitCode)
  const approved = await prisma.trainingCalendar.findFirst({
    where:  { unitCode: input.unitCode, year: input.year, status: 'APPROVED' },
    select: {
      id: true, versionNo: true,
      items: {
        orderBy: { orderIndex: 'asc' },
        select:  {
          topicId: true, departmentId: true, months: true,
          topic: { select: { name: true } }, department: { select: { name: true } },
        },
      },
    },
  })
  if (!approved) {
    return { unit: { code: input.unitCode, name }, year: input.year, month: input.month, version: null, rows: [] as MonthlyReportRow[] }
  }

  const items = approved.items.filter((i) =>
    i.months.includes(input.month) &&
    (!input.departmentId || i.departmentId === null || i.departmentId === input.departmentId))

  const people = await prisma.person.findMany({
    where:  { isActive: true, ...ASSIGNABLE_PERSON, unit: { code: input.unitCode } },
    select: { id: true, name: true, employeeId: true, departmentId: true, department: { select: { name: true } } },
    orderBy: { name: 'asc' },
  })

  const slots = await prisma.trainingCalendarSlot.findMany({
    where: { unitCode: input.unitCode, year: input.year, month: input.month },
    select: {
      id: true, topicId: true, departmentKey: true,
      assignments: {
        where:  { status: { not: 'CANCELLED' } },
        select: {
          status: true, completedAt: true,
          person: { select: { id: true, name: true, employeeId: true, departmentId: true, department: { select: { name: true } } } },
        },
      },
    },
  })

  const rows: MonthlyReportRow[] = items.map((i) => {
    const key  = i.departmentId ?? ALL_DEPARTMENTS
    const slot = slots.find((s) => s.topicId === i.topicId && s.departmentKey === key)
    const inDept = (deptId: string) =>
      (!i.departmentId || deptId === i.departmentId) && (!input.departmentId || deptId === input.departmentId)

    const assignments = (slot?.assignments ?? []).filter((a) => inDept(a.person.departmentId))
    const byPerson = new Map(assignments.map((a) => [a.person.id, a]))
    const scopePeople = people.filter((p) => inDept(p.departmentId))
    // People assigned but since deactivated still count
    const extra = assignments.filter((a) => !scopePeople.some((p) => p.id === a.person.id)).map((a) => a.person)

    const list = [...scopePeople, ...extra].map((p) => {
      const a = byPerson.get(p.id)
      return {
        id: p.id, name: p.name, employeeId: p.employeeId, department: p.department.name,
        status: a?.status ?? 'NOT_ASSIGNED', completedAt: a?.completedAt ?? null,
      }
    })
    const count = (st: string) => assignments.filter((a) => a.status === st).length
    return {
      slotId:     slot?.id ?? null,
      topicName:  i.topic.name,
      department: i.department?.name ?? 'All departments',
      inScope:    list.length,
      assigned:   assignments.length,
      completed:  count('COMPLETED'),
      inProgress: count('IN_PROGRESS'),
      notStarted: count('NOT_STARTED'),
      overdue:    count('OVERDUE'),
      failed:     count('FAILED'),
      people:     list,
    }
  })

  return {
    unit: { code: input.unitCode, name }, year: input.year, month: input.month,
    version: versionLabel(approved.versionNo), rows,
  }
}
export type MonthlyReport = Awaited<ReturnType<typeof getMonthlyReport>>


// ── Admin changes that end a person's owner role ────────────────────

export interface PersonChange {
  deactivate?:   boolean
  unitId?:       string
  departmentId?: string
  roles?:        string[]
}

// Would this change stop the person being a QA Trainer of the unit(s) whose
// approved calendar names them? Then the Admin must pick who takes over.
export async function ownerReplacementCheck(personId: string, change: PersonChange) {
  const owned = await calendarsOwnedBy(personId)
  if (owned.length === 0) return { required: false as const }

  let stillEligible = !change.deactivate
  if (stillEligible) {
    const p = await prisma.person.findUnique({
      where:  { id: personId },
      select: {
        unitId: true, departmentId: true,
        roles: { select: { role: true } },
      },
    })
    if (!p) return { required: false as const }
    const unitId = change.unitId ?? p.unitId
    const deptId = change.departmentId ?? p.departmentId
    const roles  = change.roles ?? p.roles.map((r) => r.role)
    const [unit, dept] = await Promise.all([
      prisma.unit.findUnique({ where: { id: unitId }, select: { code: true } }),
      prisma.department.findUnique({ where: { id: deptId }, select: { code: true } }),
    ])
    stillEligible = roles.includes('TRAINER') && dept?.code === 'QA' &&
      owned.every((o) => o.unitCode === unit?.code)
  }
  if (stillEligible) return { required: false as const }

  const { candidates } = await replacementCandidates(personId)
  return { required: true as const, owned, candidates }
}
