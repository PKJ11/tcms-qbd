// Unit transfer demo — QC / Unit-II → Unit-I.
// Builds on `npx prisma db seed` and `npm run seed:training-index`.
// Run with: npm run seed:unit-transfer        (safe to re-run — upserts)
//
// Creates trainee 9007 CSV_QC_TRAINEE_UNIT2 in Quality Control / Unit-II with
// 10 trainings: 5 Completed, 1 In progress, 3 Not started (open), 1 Overdue.
// Topic scopes used:
//   QC department-wide (unit = all) — existing "tidx-*" topics: apply to BOTH units
//   QC / Unit-II only  — 3 "U2 …" topics: part of 9007's history, NOT offered in Unit-I
//   QC / Unit-I only   — 3 "U1 …" topics: offered when 9007 moves to Unit-I
//   QC / Unit-I / HPLC — 1 section topic: offered only if 9007 is placed in the HPLC section
// Then, in the app: Manage Users → 9007 → Edit → Unit = Unit-I → Save, to see
// the "Fixed trainings for this placement" window.

import {
  PrismaClient, TrainingType, TrainingTrigger, AssignmentStatus, ContentStatus, FileType, AssessmentOutcome,
} from '@prisma/client'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

const day = (n: number, h = 10) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(h, 0, 0, 0); return d }

async function main() {
  console.log('🌱 Seeding unit transfer demo...')
  const qc   = await prisma.department.findUniqueOrThrow({ where: { code: 'QC' } })
  const u1   = await prisma.unit.findUniqueOrThrow({ where: { departmentId_code: { departmentId: qc.id, code: 'U1' } } })
  const u2   = await prisma.unit.findUniqueOrThrow({ where: { departmentId_code: { departmentId: qc.id, code: 'U2' } } })
  const hplc = await prisma.section.findUniqueOrThrow({ where: { unitId_code: { unitId: u1.id, code: 'HPLC' } } })
  const qcTrainer = await prisma.person.findUniqueOrThrow({ where: { employeeId: '9001' } })
  const admin     = await prisma.person.findUniqueOrThrow({ where: { employeeId: '001' } })
  for (const id of ['tidx-gdp', 'tidx-lab-safety', 'tidx-data-integrity', 'tidx-hplc', 'tidx-gc', 'tidx-spill', 'tidx-kf']) {
    if (!(await prisma.trainingTopic.findUnique({ where: { id } }))) {
      throw new Error(`Topic ${id} not found — run \`npm run seed:training-index\` first.`)
    }
  }

  // ── Trainee 9007 in QC / Unit-II ─────────────────────────────
  const trainee = await prisma.person.upsert({
    where:  { employeeId: '9007' },
    update: {},
    create: {
      employeeId: '9007', name: 'CSV_QC_TRAINEE_UNIT2', email: 'csv.qc.trainee.unit2@tcms.internal',
      passwordHash: await bcrypt.hash('Qbd@1234', 12), mustChangePassword: false,
      designation: 'QC Trainee', joiningDate: day(-60),
      departmentId: qc.id, unitId: u2.id, managerId: qcTrainer.id,
      roles: { create: [{ role: 'TRAINEE' }] },
    },
  })
  console.log('✅ 9007 CSV_QC_TRAINEE_UNIT2 — Quality Control / Unit-II, manager CSV_QC_TRAINER, password Qbd@1234')

  // ── Unit-scoped topics ───────────────────────────────────────
  async function topic(key: string, name: string, type: TrainingType, scope: { unitId: string; sectionId?: string }, sop: string) {
    const id = `utx-${key}`
    const t = await prisma.trainingTopic.upsert({
      where: { id }, update: {},
      create: { id, name, trainingType: type, sopReference: sop, description: `${name} (unit-specific)`, createdById: qcTrainer.id },
    })
    await prisma.topicScope.upsert({
      where: { id: `${id}-scope` }, update: {},
      create: { id: `${id}-scope`, topicId: id, departmentId: qc.id, unitId: scope.unitId, sectionId: scope.sectionId ?? null },
    })
    const matId = `${id}-mat`
    await prisma.trainingMaterial.upsert({
      where: { id: matId }, update: {},
      create: { id: matId, title: name, topicId: id, currentVersion: 1, status: ContentStatus.APPROVED },
    })
    await prisma.materialVersion.upsert({
      where:  { materialId_versionNo: { materialId: matId, versionNo: 1 } }, update: {},
      create: {
        materialId: matId, versionNo: 1, versionLabel: 'Rev 01', fileUrl: `content/seed-utx/${matId}-v1.pdf`,
        fileName: `${name}.pdf`, fileType: FileType.PDF, changeSummary: 'Initial version',
        status: ContentStatus.APPROVED, uploadedById: qcTrainer.id, approvedById: admin.id, approvedAt: day(-90),
      },
    })
    return t
  }
  const U2 = { unitId: u2.id }, U1 = { unitId: u1.id }
  await topic('u2-gcms',    'U2 GCMS Operation',            TrainingType.MATERIAL_ONLY,        U2, 'QbD-QC-U2-SOP-011, Ver.No. 01')
  await topic('u2-wetlab',  'U2 Wet Lab Practices',         TrainingType.MATERIAL_ONLY,        U2, 'QbD-QC-U2-SOP-012, Ver.No. 01')
  await topic('u2-logbook', 'U2 Instrument Logbook Review', TrainingType.ACKNOWLEDGEMENT_ONLY, U2, 'QbD-QC-U2-SOP-013, Ver.No. 01')
  await topic('u1-lcms',    'U1 LCMS Operation',            TrainingType.MATERIAL_ONLY,        U1, 'QbD-QC-U1-SOP-021, Ver.No. 01')
  await topic('u1-icpms',   'U1 ICP-MS Safety',             TrainingType.MATERIAL_ONLY,        U1, 'QbD-QC-U1-SOP-022, Ver.No. 01')
  await topic('u1-aas',     'U1 AAS Calibration',           TrainingType.ACKNOWLEDGEMENT_ONLY, U1, 'QbD-QC-U1-SOP-023, Ver.No. 01')
  await topic('u1-hplc-section', 'U1 HPLC Section Induction', TrainingType.ACKNOWLEDGEMENT_ONLY, { unitId: u1.id, sectionId: hplc.id }, 'QbD-QC-U1-HPLC-SOP-031, Ver.No. 01')
  console.log('✅ Topics — 3 Unit-II only, 3 Unit-I only, 1 Unit-I / HPLC section')

  // ── 10 trainings for 9007 ────────────────────────────────────
  const S = AssignmentStatus, T = TrainingTrigger
  async function assign(key: string, topicId: string, trigger: TrainingTrigger, status: AssignmentStatus,
                        assignedDay: number, dueDay: number, opts: { completedDay?: number; started?: boolean; attempts?: { score: number; outcome: AssessmentOutcome }[] } = {}) {
    const id = `utx-asg-${key}`
    const t = await prisma.trainingTopic.findUniqueOrThrow({
      where: { id: topicId },
      select: { trainingType: true, questionBank: { select: { id: true, currentVersionId: true } }, materials: { select: { id: true, versions: { select: { id: true }, orderBy: { versionNo: 'desc' }, take: 1 } } } },
    })
    await prisma.trainingAssignment.upsert({
      where: { id }, update: {},
      create: {
        id, personId: trainee.id, topicId, trigger, trainingType: t.trainingType, status,
        assignedById: qcTrainer.id, createdAt: day(assignedDay, 9), dueDate: day(dueDay, 18),
        startedAt: opts.started || opts.completedDay !== undefined ? day(assignedDay + 1) : null,
        viewedAt:  opts.started || opts.completedDay !== undefined ? day(assignedDay + 1) : null,
        completedAt: opts.completedDay !== undefined ? day(opts.completedDay, 16) : null,
        acknowledged: t.trainingType === TrainingType.ACKNOWLEDGEMENT_ONLY && status === S.COMPLETED,
        questionBankVersionId: t.questionBank?.currentVersionId ?? null,
      },
    })
    for (const m of t.materials) {
      if (!m.versions[0]) continue
      await prisma.assignmentMaterialVersion.upsert({
        where: { assignmentId_materialId: { assignmentId: id, materialId: m.id } }, update: {},
        create: { assignmentId: id, materialId: m.id, materialVersionId: m.versions[0].id },
      })
      if (opts.completedDay !== undefined || opts.started) {
        await prisma.assignmentMaterialConfirmation.upsert({
          where: { assignmentId_materialId: { assignmentId: id, materialId: m.id } }, update: {},
          create: { assignmentId: id, materialId: m.id, confirmedAt: day(assignedDay + 2) },
        })
      }
    }
    const attemptList = opts.attempts ?? []
    for (let i = 0; i < attemptList.length; i++) {
      const a = attemptList[i]
      await prisma.assessmentAttempt.upsert({
        where: { id: `${id}-attempt-${i + 1}` }, update: {},
        create: {
          id: `${id}-attempt-${i + 1}`, personId: trainee.id, bankId: t.questionBank!.id,
          bankVersionId: t.questionBank!.currentVersionId!, assignmentId: id, attemptNo: i + 1,
          score: a.score, outcome: a.outcome, answers: { seeded: true },
          startedAt: day(assignedDay + 3, 11 + i), submittedAt: day(assignedDay + 3, 11 + i),
        },
      })
    }
  }
  const { PASS, FAIL } = AssessmentOutcome
  // Completed (5): 3 department-wide + 2 Unit-II only
  await assign('gdp',      'tidx-gdp',            T.INDUCTION, S.COMPLETED, -55, -41, { completedDay: -50, attempts: [{ score: 80, outcome: PASS }] })
  await assign('labsafe',  'tidx-lab-safety',     T.INDUCTION, S.COMPLETED, -55, -41, { completedDay: -52 })
  await assign('di',       'tidx-data-integrity', T.INDUCTION, S.COMPLETED, -55, -41, { completedDay: -53 })
  await assign('u2gcms',   'utx-u2-gcms',         T.INDUCTION, S.COMPLETED, -55, -41, { completedDay: -45 })
  await assign('u2wetlab', 'utx-u2-wetlab',       T.SCHEDULE,  S.COMPLETED, -30, -16, { completedDay: -20 })
  // In progress (1)
  await assign('hplc',     'tidx-hplc',           T.SCHEDULE,  S.IN_PROGRESS, -10, 4, { started: true, attempts: [{ score: 60, outcome: FAIL }] })
  // Open — not started (3): 2 department-wide + 1 Unit-II only
  await assign('gc',       'tidx-gc',             T.SCHEDULE,  S.NOT_STARTED, -3, 11)
  await assign('spill',    'tidx-spill',          T.SCHEDULE,  S.NOT_STARTED, -3, 11)
  await assign('u2log',    'utx-u2-logbook',      T.SCHEDULE,  S.NOT_STARTED, -2, 12)
  // Overdue (the 10th)
  await assign('kf',       'tidx-kf',             T.REFRESHER, S.OVERDUE,   -25, -5)
  console.log('✅ 10 trainings for 9007 — 5 Completed, 1 In progress, 3 Not started, 1 Overdue')

  // ── Default topics lists — what a new joiner (and a person moved in) gets ──
  // The transfer window offers the default topic trainings of the new placement.
  async function group(key: string, name: string, scope: { unitId: string | null; sectionId?: string | null }, topicIds: string[]) {
    const id = `utx-grp-${key}`
    await prisma.defaultTopicList.upsert({
      where: { id }, update: {},
      create: { id, name, departmentId: qc.id, unitId: scope.unitId, sectionId: scope.sectionId ?? null, createdById: qcTrainer.id },
    })
    for (let i = 0; i < topicIds.length; i++) {
      await prisma.defaultTopicItem.upsert({
        where:  { listId_topicId: { listId: id, topicId: topicIds[i] } }, update: {},
        create: { listId: id, topicId: topicIds[i], position: i },
      })
    }
  }
  await group('qc-dept', 'QC Department Induction', { unitId: null },
    ['tidx-gdp', 'tidx-lab-safety', 'tidx-data-integrity', 'tidx-conduct'])
  await group('qc-u1', 'QC Unit-I Induction', { unitId: u1.id },
    ['utx-u1-lcms', 'utx-u1-icpms', 'utx-u1-aas', 'tidx-hplc'])
  await group('qc-u1-hplc', 'QC Unit-I HPLC Section', { unitId: u1.id, sectionId: hplc.id },
    ['utx-u1-hplc-section'])
  await group('qc-u2', 'QC Unit-II Induction', { unitId: u2.id },
    ['utx-u2-gcms', 'utx-u2-wetlab', 'utx-u2-logbook'])
  console.log('✅ Default topics lists — QC Department, QC Unit-I, QC Unit-I HPLC Section, QC Unit-II')
  console.log('\n🎉 Done. Manage Users → 9007 → Edit → Unit = Unit-I → Save to see the transfer window.')
}

main()
  .catch((e) => { console.error('❌ Seed failed:', e); process.exit(1) })
  .finally(async () => { await prisma.$disconnect() })
