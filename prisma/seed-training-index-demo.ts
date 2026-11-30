// Training Index demo data — all three training types for the CSV users.
// Builds on `npx prisma db seed` (org structure + admin + CSV users 9001–9004).
// Run with: npm run seed:training-index        (safe to re-run — upserts)
//
// Creates, for 9002 CSV_QC_TRAINEE and 9004 CSV_QA_TRAINEE:
//   • Material + MCQ  — completed after 3 attempts, completed first try,
//                        in progress with a failed attempt, failed (all attempts used)
//   • Material only   — completed (read), overdue (not read), in progress
//   • Acknowledgement — completed (acknowledged), not started (SOP self-readout)
// across every trigger (Schedule / Induction / Refresher / SOP self-readout),
// with pinned material versions, read confirmations and attempt-wise marks.
// Placeholder PDFs are uploaded to MinIO (if reachable) so materials open.

import {
  PrismaClient,
  TrainingType,
  TrainingTrigger,
  AssignmentStatus,
  ContentStatus,
  FileType,
  AssessmentOutcome,
} from '@prisma/client'
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3'

const prisma = new PrismaClient()

const daysFromNow = (days: number, hour = 10) => {
  const d = new Date()
  d.setDate(d.getDate() + days)
  d.setHours(hour, 0, 0, 0)
  return d
}

// ── Minimal one-page PDF so seeded materials open in the viewer ─────
function placeholderPdf(title: string, version: string): Buffer {
  const esc = (t: string) => t.replace(/[\\()]/g, (c) => `\\${c}`)
  const stream =
    `BT /F1 20 Tf 72 740 Td (${esc(title)}) Tj ET\n` +
    `BT /F1 12 Tf 72 712 Td (Version ${esc(version)} - TCMS demo training material) Tj ET\n` +
    `BT /F1 11 Tf 72 680 Td (Placeholder document created by seed-training-index-demo.) Tj ET`
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets: number[] = []
  objs.forEach((o, i) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${i + 1} 0 obj\n${o}\nendobj\n` })
  const xref = Buffer.byteLength(pdf)
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`
  offsets.forEach((off) => { pdf += `${String(off).padStart(10, '0')} 00000 n \n` })
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(pdf)
}

const s3 = process.env.MINIO_ENDPOINT && process.env.MINIO_ACCESS_KEY
  ? new S3Client({
      endpoint:       process.env.MINIO_ENDPOINT,
      region:         process.env.MINIO_REGION ?? 'us-east-1',
      forcePathStyle: true,
      credentials: {
        accessKeyId:     process.env.MINIO_ACCESS_KEY,
        secretAccessKey: process.env.MINIO_SECRET_KEY ?? '',
      },
    })
  : null
let uploadsOk = !!s3

async function uploadPlaceholder(key: string, title: string, version: string) {
  if (!s3 || !uploadsOk) return
  try {
    await s3.send(new PutObjectCommand({
      Bucket:      process.env.MINIO_BUCKET ?? 'tcms-documents',
      Key:         key,
      Body:        placeholderPdf(title, version),
      ContentType: 'application/pdf',
    }))
  } catch (e) {
    uploadsOk = false
    console.warn(`⚠️  MinIO upload skipped (${(e as Error).message}) — records are still created; materials just won't open.`)
  }
}

async function main() {
  console.log('🌱 Seeding Training Index demo data...')

  const person = (employeeId: string) =>
    prisma.person.findUniqueOrThrow({ where: { employeeId }, include: { department: true, unit: true } })
  const admin     = await person('001')
  const qcTrainer = await person('9001')
  const qcTrainee = await person('9002')
  const qaTrainer = await person('9003')
  const qaTrainee = await person('9004')

  // ── Topic builders ───────────────────────────────────────────
  type Q = { text: string; a: string; b: string; c: string; d: string; correct: 'A' | 'B' | 'C' | 'D' }

  async function buildTopic(opts: {
    key:          string
    name:         string
    description:  string
    sopReference: string
    trainingType: TrainingType
    createdById:  string
    departmentIds: string[]
    materials:    { title: string; versions: string[] }[]   // labels, oldest → newest
    mcq?:         { passingPercentage: number; maxAttempts: number; questions: Q[] }
  }) {
    const topicId = `tidx-${opts.key}`
    const topic = await prisma.trainingTopic.upsert({
      where:  { id: topicId },
      update: {},
      create: {
        id: topicId, name: opts.name, description: opts.description,
        sopReference: opts.sopReference, trainingType: opts.trainingType, createdById: opts.createdById,
      },
    })
    for (const departmentId of opts.departmentIds) {
      await prisma.topicScope.upsert({
        where:  { id: `${topicId}-scope-${departmentId}` },
        update: {},
        create: { id: `${topicId}-scope-${departmentId}`, topicId, departmentId },
      })
    }

    const materials: { id: string; title: string; latestVersionId: string }[] = []
    for (let mi = 0; mi < opts.materials.length; mi++) {
      const m = opts.materials[mi]
      const materialId = `${topicId}-mat-${mi + 1}`
      await prisma.trainingMaterial.upsert({
        where:  { id: materialId },
        update: {},
        create: { id: materialId, title: m.title, topicId, currentVersion: m.versions.length, status: ContentStatus.APPROVED },
      })
      let latestVersionId = ''
      for (let vi = 0; vi < m.versions.length; vi++) {
        const label = m.versions[vi]
        const versionNo = vi + 1
        const fileUrl   = `content/seed-tidx/${materialId}-v${versionNo}.pdf`
        const v = await prisma.materialVersion.upsert({
          where:  { materialId_versionNo: { materialId, versionNo } },
          update: {},
          create: {
            materialId, versionNo, versionLabel: label,
            fileUrl, fileName: `${m.title} (${label}).pdf`, fileType: FileType.PDF,
            changeSummary: versionNo === 1 ? 'Initial version' : 'Periodic review update',
            status: ContentStatus.APPROVED, uploadedById: opts.createdById,
            approvedById: admin.id, approvedAt: daysFromNow(-60 + vi * 20),
          },
        })
        await uploadPlaceholder(fileUrl, m.title, label)
        latestVersionId = v.id
      }
      materials.push({ id: materialId, title: m.title, latestVersionId })
    }

    let bank: { id: string } | null = null
    let bankVersion: { id: string } | null = null
    if (opts.mcq) {
      bank = await prisma.questionBank.upsert({
        where:  { topicId },
        update: {},
        create: {
          topicId, passingPercentage: opts.mcq.passingPercentage,
          questionsPerAttempt: opts.mcq.questions.length, maxAttempts: opts.mcq.maxAttempts,
        },
      })
      bankVersion = await prisma.questionBankVersion.upsert({
        where:  { bankId_versionNo: { bankId: bank.id, versionNo: 1 } },
        update: {},
        create: { bankId: bank.id, versionNo: 1, versionLabel: 'Initial', createdById: opts.createdById },
      })
      for (const q of opts.mcq.questions) {
        const exists = await prisma.question.findFirst({ where: { bankVersionId: bankVersion.id, questionText: q.text } })
        if (!exists) {
          await prisma.question.create({
            data: {
              bankVersionId: bankVersion.id, questionText: q.text,
              optionA: q.a, optionB: q.b, optionC: q.c, optionD: q.d, correctAnswer: q.correct,
            },
          })
        }
      }
      await prisma.questionBank.update({ where: { id: bank.id }, data: { currentVersionId: bankVersion.id } })
    }

    return { topic, materials, bank, bankVersion }
  }

  const QC = qcTrainee.departmentId
  const QA = qaTrainee.departmentId

  // ── Material + MCQ topics ────────────────────────────────────
  const hplc = await buildTopic({
    key: 'hplc', name: 'HPLC Operation & Calibration', sopReference: 'QbD-QC-SOP-041, Ver.No. 03',
    description: 'Operation, system suitability and calibration of HPLC systems.',
    trainingType: TrainingType.MATERIAL_MCQ, createdById: qcTrainer.id, departmentIds: [QC],
    materials: [
      { title: 'HPLC Operation SOP', versions: ['Rev 01', 'Rev 02'] },
      { title: 'HPLC Calibration Worksheet', versions: ['Rev 01'] },
    ],
    mcq: {
      passingPercentage: 70, maxAttempts: 3,
      questions: [
        { text: 'Typical flow rate range for analytical HPLC?', a: '0.1–2 mL/min', b: '10–20 mL/min', c: '50–100 mL/min', d: '200 mL/min', correct: 'A' },
        { text: 'Most common HPLC detector?', a: 'FID', b: 'UV-Vis', c: 'TCD', d: 'ECD', correct: 'B' },
        { text: 'Before using a new column you should:', a: 'Skip equilibration', b: 'Run at max pressure', c: 'Equilibrate with mobile phase', d: 'Do nothing', correct: 'C' },
        { text: 'Degassing the mobile phase prevents:', a: 'Column overheating', b: 'Baseline noise from bubbles', c: 'Sample degradation', d: 'Lamp failure', correct: 'B' },
        { text: 'A typical reverse-phase stationary phase is:', a: 'Silica C18', b: 'Alumina', c: 'Molecular sieve', d: 'Activated carbon', correct: 'A' },
      ],
    },
  })

  const gdp = await buildTopic({
    key: 'gdp', name: 'Good Documentation Practices', sopReference: 'QbD-QA-SOP-007, Ver.No. 05',
    description: 'ALCOA+ principles for recording GxP data.',
    trainingType: TrainingType.MATERIAL_MCQ, createdById: qaTrainer.id, departmentIds: [QC, QA],
    materials: [{ title: 'GDP Guideline', versions: ['Rev 04', 'Rev 05'] }],
    mcq: {
      passingPercentage: 80, maxAttempts: 3,
      questions: [
        { text: 'The "A" in ALCOA stands for:', a: 'Accurate', b: 'Attributable', c: 'Approved', d: 'Audited', correct: 'B' },
        { text: 'A wrong entry should be:', a: 'Overwritten', b: 'Erased', c: 'Struck through once, signed and dated', d: 'Covered with correction fluid', correct: 'C' },
        { text: 'Records must be made:', a: 'At end of week', b: 'Contemporaneously', c: 'When convenient', d: 'From memory', correct: 'B' },
        { text: 'Blank spaces in a record should be:', a: 'Left blank', b: 'Filled with N/A or a line', c: 'Used for notes', d: 'Removed', correct: 'B' },
        { text: 'Who may sign for another analyst?', a: 'Their supervisor', b: 'Any colleague', c: 'Nobody', d: 'QA only', correct: 'C' },
      ],
    },
  })

  const gc = await buildTopic({
    key: 'gc', name: 'GC Safety & Operation', sopReference: 'QbD-QC-SOP-052, Ver.No. 02',
    description: 'Gas chromatography safety and standard operation.',
    trainingType: TrainingType.MATERIAL_MCQ, createdById: qcTrainer.id, departmentIds: [QC],
    materials: [{ title: 'GC Safety Manual', versions: ['Rev 02'] }],
    mcq: {
      passingPercentage: 80, maxAttempts: 3,
      questions: [
        { text: 'Most common GC carrier gas?', a: 'Oxygen', b: 'Helium', c: 'Chlorine', d: 'Ammonia', correct: 'B' },
        { text: 'The injector port is used to:', a: 'Detect analytes', b: 'Vaporise the sample', c: 'Cool the column', d: 'Store waste', correct: 'B' },
        { text: 'FID stands for:', a: 'Flame Ionisation Detector', b: 'Fixed Ion Detector', c: 'Flow Injection Device', d: 'Frequency Ion Detector', correct: 'A' },
        { text: 'Column bleed increases at:', a: 'Low temperature', b: 'Near the column max temperature', c: 'Zero flow', d: 'Room temperature', correct: 'B' },
        { text: 'Hydrogen cylinders must be:', a: 'Stored lying down', b: 'Secured upright with leak checks', c: 'Kept near the oven', d: 'Shared without labels', correct: 'B' },
      ],
    },
  })

  const kf = await buildTopic({
    key: 'kf', name: 'Karl Fischer Titration', sopReference: 'QbD-QC-SOP-063, Ver.No. 01',
    description: 'Water content determination by Karl Fischer titration.',
    trainingType: TrainingType.MATERIAL_MCQ, createdById: qcTrainer.id, departmentIds: [QC],
    materials: [{ title: 'Karl Fischer Method', versions: ['Rev 01'] }],
    mcq: {
      passingPercentage: 80, maxAttempts: 3,
      questions: [
        { text: 'Karl Fischer titration measures:', a: 'pH', b: 'Water content', c: 'Assay', d: 'Viscosity', correct: 'B' },
        { text: 'KF reagent should be standardised with:', a: 'Sodium tartrate dihydrate', b: 'Sodium chloride', c: 'Glucose', d: 'Ethanol', correct: 'A' },
        { text: 'Drift should be checked:', a: 'Never', b: 'Before each titration', c: 'Monthly', d: 'Yearly', correct: 'B' },
        { text: 'Ambient humidity affects KF results by:', a: 'Nothing', b: 'Adding water to the cell', c: 'Removing iodine', d: 'Cooling the cell', correct: 'B' },
      ],
    },
  })

  // ── Material only topics ─────────────────────────────────────
  const labSafety = await buildTopic({
    key: 'lab-safety', name: 'Laboratory Safety Induction', sopReference: 'QbD-HR-SOP-002, Ver.No. 04',
    description: 'General laboratory safety rules, PPE and emergency exits.',
    trainingType: TrainingType.MATERIAL_ONLY, createdById: qaTrainer.id, departmentIds: [QC, QA],
    materials: [
      { title: 'Laboratory Safety Handbook', versions: ['Rev 04'] },
      { title: 'PPE Matrix', versions: ['Rev 02'] },
    ],
  })
  const spill = await buildTopic({
    key: 'spill', name: 'Chemical Spill Handling', sopReference: 'QbD-QC-SOP-019, Ver.No. 02',
    description: 'Containment and clean-up of chemical spills.',
    trainingType: TrainingType.MATERIAL_ONLY, createdById: qcTrainer.id, departmentIds: [QC],
    materials: [{ title: 'Spill Response Procedure', versions: ['Rev 02'] }],
  })

  // ── Acknowledgement only topics ──────────────────────────────
  const dataIntegrity = await buildTopic({
    key: 'data-integrity', name: 'Data Integrity Policy', sopReference: 'QbD-QA-POL-001, Ver.No. 02',
    description: 'Company data integrity policy — read and acknowledge.',
    trainingType: TrainingType.ACKNOWLEDGEMENT_ONLY, createdById: qaTrainer.id, departmentIds: [QC, QA],
    materials: [{ title: 'Data Integrity Policy', versions: ['Rev 02'] }],
  })
  const conduct = await buildTopic({
    key: 'conduct', name: 'Code of Conduct', sopReference: 'QbD-HR-POL-004, Ver.No. 01',
    description: 'Employee code of conduct — read and acknowledge.',
    trainingType: TrainingType.ACKNOWLEDGEMENT_ONLY, createdById: admin.id, departmentIds: [QC, QA],
    materials: [{ title: 'Code of Conduct', versions: ['Rev 01'] }],
  })

  console.log('✅ 8 topics — 4 Material + MCQ, 2 Material only, 2 Acknowledgement only')

  // ── Assignment builder ───────────────────────────────────────
  type Built = Awaited<ReturnType<typeof buildTopic>>
  async function assign(opts: {
    key:          string
    personId:     string
    built:        Built
    trigger:      TrainingTrigger
    status:       AssignmentStatus
    assignedById: string
    assignedDay:  number          // days from now (negative = past)
    dueDay:       number
    completedDay?: number
    readDays?:    (number | null)[] // per material: day it was confirmed read, null = not read
    attempts?:    { score: number; outcome: AssessmentOutcome; day: number }[]
  }) {
    const id = `tidx-asg-${opts.key}`
    const assignedAt = daysFromNow(opts.assignedDay, 9)
    const anyRead    = (opts.readDays ?? []).some((d) => d !== null)
    const asg = await prisma.trainingAssignment.upsert({
      where:  { id },
      update: {},
      create: {
        id, personId: opts.personId, topicId: opts.built.topic.id,
        trigger: opts.trigger, trainingType: opts.built.topic.trainingType,
        status: opts.status, assignedById: opts.assignedById,
        dueDate: daysFromNow(opts.dueDay, 18),
        startedAt:   anyRead || opts.attempts?.length ? daysFromNow(opts.assignedDay + 1, 10) : null,
        viewedAt:    anyRead ? daysFromNow(opts.assignedDay + 1, 10) : null,
        completedAt: opts.completedDay !== undefined ? daysFromNow(opts.completedDay, 16) : null,
        acknowledged: opts.built.topic.trainingType === TrainingType.ACKNOWLEDGEMENT_ONLY && opts.status === AssignmentStatus.COMPLETED,
        questionBankVersionId: opts.built.bankVersion?.id ?? null,
        createdAt: assignedAt,
      },
    })

    for (let i = 0; i < opts.built.materials.length; i++) {
      const m = opts.built.materials[i]
      await prisma.assignmentMaterialVersion.upsert({
        where:  { assignmentId_materialId: { assignmentId: id, materialId: m.id } },
        update: {},
        create: { assignmentId: id, materialId: m.id, materialVersionId: m.latestVersionId },
      })
      const readDay = opts.readDays?.[i]
      if (readDay !== undefined && readDay !== null) {
        await prisma.assignmentMaterialConfirmation.upsert({
          where:  { assignmentId_materialId: { assignmentId: id, materialId: m.id } },
          update: {},
          create: { assignmentId: id, materialId: m.id, confirmedAt: daysFromNow(readDay, 11 + i) },
        })
      }
    }

    const attemptList = opts.attempts ?? []
    for (let i = 0; i < attemptList.length; i++) {
      const a = attemptList[i]
      await prisma.assessmentAttempt.upsert({
        where:  { id: `${id}-attempt-${i + 1}` },
        update: {},
        create: {
          id: `${id}-attempt-${i + 1}`,
          personId: opts.personId, bankId: opts.built.bank!.id, bankVersionId: opts.built.bankVersion!.id,
          assignmentId: id, attemptNo: i + 1, score: a.score, outcome: a.outcome,
          answers: { seeded: true },
          startedAt:   daysFromNow(a.day, 13 + i),
          submittedAt: new Date(daysFromNow(a.day, 13 + i).getTime() + 15 * 60_000),
        },
      })
    }
    return asg
  }

  const { PASS, FAIL } = AssessmentOutcome
  const S = AssignmentStatus
  const T = TrainingTrigger

  // ── 9002 CSV_QC_TRAINEE ──────────────────────────────────────
  await assign({ key: '9002-hplc', personId: qcTrainee.id, built: hplc, trigger: T.SCHEDULE, status: S.COMPLETED,
    assignedById: qcTrainer.id, assignedDay: -30, dueDay: -15, completedDay: -20, readDays: [-28, -27],
    attempts: [{ score: 40, outcome: FAIL, day: -26 }, { score: 60, outcome: FAIL, day: -23 }, { score: 80, outcome: PASS, day: -20 }] })
  await assign({ key: '9002-gdp', personId: qcTrainee.id, built: gdp, trigger: T.REFRESHER, status: S.COMPLETED,
    assignedById: qaTrainer.id, assignedDay: -14, dueDay: -4, completedDay: -10, readDays: [-12],
    attempts: [{ score: 100, outcome: PASS, day: -10 }] })
  await assign({ key: '9002-gc', personId: qcTrainee.id, built: gc, trigger: T.SCHEDULE, status: S.IN_PROGRESS,
    assignedById: qcTrainer.id, assignedDay: -6, dueDay: 8, readDays: [-4],
    attempts: [{ score: 60, outcome: FAIL, day: -2 }] })
  await assign({ key: '9002-kf', personId: qcTrainee.id, built: kf, trigger: T.REFRESHER, status: S.FAILED,
    assignedById: qcTrainer.id, assignedDay: -25, dueDay: -12, readDays: [-24],
    attempts: [{ score: 50, outcome: FAIL, day: -22 }, { score: 50, outcome: FAIL, day: -19 }, { score: 75, outcome: FAIL, day: -16 }] })
  await assign({ key: '9002-lab-safety', personId: qcTrainee.id, built: labSafety, trigger: T.INDUCTION, status: S.COMPLETED,
    assignedById: qaTrainer.id, assignedDay: -45, dueDay: -38, completedDay: -43, readDays: [-44, -43] })
  await assign({ key: '9002-spill', personId: qcTrainee.id, built: spill, trigger: T.SCHEDULE, status: S.OVERDUE,
    assignedById: qcTrainer.id, assignedDay: -20, dueDay: -3, readDays: [null] })
  await assign({ key: '9002-data-integrity', personId: qcTrainee.id, built: dataIntegrity, trigger: T.SCHEDULE, status: S.COMPLETED,
    assignedById: qaTrainer.id, assignedDay: -9, dueDay: 5, completedDay: -8, readDays: [-8] })
  await assign({ key: '9002-conduct', personId: qcTrainee.id, built: conduct, trigger: T.SOP_SELF_READOUT, status: S.NOT_STARTED,
    assignedById: qaTrainer.id, assignedDay: -1, dueDay: 13, readDays: [null] })

  // ── 9004 CSV_QA_TRAINEE ──────────────────────────────────────
  await assign({ key: '9004-gdp', personId: qaTrainee.id, built: gdp, trigger: T.SCHEDULE, status: S.COMPLETED,
    assignedById: qaTrainer.id, assignedDay: -18, dueDay: -5, completedDay: -11, readDays: [-16],
    attempts: [{ score: 60, outcome: FAIL, day: -14 }, { score: 80, outcome: PASS, day: -11 }] })
  await assign({ key: '9004-lab-safety', personId: qaTrainee.id, built: labSafety, trigger: T.INDUCTION, status: S.IN_PROGRESS,
    assignedById: qaTrainer.id, assignedDay: -3, dueDay: 4, readDays: [-2, null] })
  await assign({ key: '9004-data-integrity', personId: qaTrainee.id, built: dataIntegrity, trigger: T.REFRESHER, status: S.COMPLETED,
    assignedById: qaTrainer.id, assignedDay: -7, dueDay: 7, completedDay: -6, readDays: [-6] })

  console.log('✅ 11 assignments — 8 for 9002 CSV_QC_TRAINEE, 3 for 9004 CSV_QA_TRAINEE (with attempts and read confirmations)')
  console.log(uploadsOk ? '✅ Placeholder PDFs uploaded to MinIO' : '⚠️  Placeholder PDFs not uploaded (MinIO unavailable)')
  console.log('\n🎉 Done. Open Reports → Training Index, or log in as 9002 / 9004 to see "My training".')
}

main()
  .catch((e) => { console.error('❌ Seed failed:', e); process.exit(1) })
  .finally(async () => { await prisma.$disconnect() })
