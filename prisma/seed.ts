import { PrismaClient, AppRole } from '@prisma/client'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

// ─────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────

async function upsertUnit(departmentId: string, name: string, code: string) {
  return prisma.unit.upsert({
    where:  { departmentId_code: { departmentId, code } },
    update: {},
    create: { name, code, departmentId },
  })
}

async function upsertSection(unitId: string, name: string, code: string) {
  return prisma.section.upsert({
    where:  { unitId_code: { unitId, code } },
    update: {},
    create: { name, code, unitId },
  })
}

async function upsertPerson(data: {
  employeeId:   string
  name:         string
  email:        string
  password:     string
  designation:  string
  roles:        AppRole[]
  departmentId: string
  unitId:       string
  sectionId?:   string | null
}) {
  const passwordHash = await bcrypt.hash(data.password, 12)

  return prisma.person.upsert({
    where:  { employeeId: data.employeeId },
    update: {},
    create: {
      employeeId:         data.employeeId,
      name:               data.name,
      email:              data.email,
      passwordHash,
      mustChangePassword: false,
      designation:        data.designation,
      joiningDate:        new Date('2024-01-01'),
      departmentId:       data.departmentId,
      unitId:             data.unitId,
      sectionId:          data.sectionId ?? null,
      roles: {
        create: data.roles.map((role) => ({ role })),
      },
    },
  })
}

async function main() {
  console.log('🌱 Seeding database (base org structure + one admin)...')

  // ─── Departments ─────────────────────────────────────────────

  const deptQC = await prisma.department.upsert({
    where:  { code: 'QC' },
    update: {},
    create: { name: 'Quality Control',  code: 'QC' },
  })

  const deptQA = await prisma.department.upsert({
    where:  { code: 'QA' },
    update: {},
    create: { name: 'Quality Assurance', code: 'QA' },
  })

  const deptIT = await prisma.department.upsert({
    where:  { code: 'IT' },
    update: {},
    create: { name: 'IT', code: 'IT' },
  })

  const deptHR = await prisma.department.upsert({
    where:  { code: 'HR' },
    update: {},
    create: { name: 'HR, Admin and Management', code: 'HR' },
  })

  console.log('✅ Departments created (Quality Control, Quality Assurance, IT, HR, Admin and Management)')

  // ─── Units — Unit-I / Unit-II under every department ───────────

  const qcUnit1 = await upsertUnit(deptQC.id, 'Unit-I',  'U1')
  const qcUnit2 = await upsertUnit(deptQC.id, 'Unit-II', 'U2')

  const qaUnit1 = await upsertUnit(deptQA.id, 'Unit-I',  'U1')
  await upsertUnit(deptQA.id, 'Unit-II', 'U2')

  const itUnit1 = await upsertUnit(deptIT.id, 'Unit-I',  'U1')
  await upsertUnit(deptIT.id, 'Unit-II', 'U2')

  await upsertUnit(deptHR.id, 'Unit-I',  'U1')
  await upsertUnit(deptHR.id, 'Unit-II', 'U2')

  console.log('✅ Units created — Unit-I / Unit-II under each department')

  // ─── Sections — Quality Control only ────────────────────────────
  // Unit-I: all 8 techniques. Unit-II: the 5 shared with Unit-I.

  const qcUnit1SectionDefs = [
    { name: 'LCMS',    code: 'LCMS'   },
    { name: 'GCMS',    code: 'GCMS'   },
    { name: 'GC',      code: 'GC'     },
    { name: 'HPLC',    code: 'HPLC'   },
    { name: 'Wet lab', code: 'WETLAB' },
    { name: 'IC',      code: 'IC'     },
    { name: 'ICP-MS',  code: 'ICPMS'  },
    { name: 'AAS',     code: 'AAS'    },
  ]

  const qcUnit2SectionDefs = [
    { name: 'LCMS',    code: 'LCMS'   },
    { name: 'GCMS',    code: 'GCMS'   },
    { name: 'GC',      code: 'GC'     },
    { name: 'HPLC',    code: 'HPLC'   },
    { name: 'Wet lab', code: 'WETLAB' },
  ]

  for (const s of qcUnit1SectionDefs) {
    await upsertSection(qcUnit1.id, s.name, s.code)
  }
  for (const s of qcUnit2SectionDefs) {
    await upsertSection(qcUnit2.id, s.name, s.code)
  }

  console.log('✅ Quality Control sections created — Unit-I (8), Unit-II (5)')

  // ─── The one seed user — Administrator, IT department ──────────

  await upsertPerson({
    employeeId:   '001',
    name:         'ADMINISTRATOR',
    email:        'admin@tcms.internal',
    password:     'Qbd@1234',
    designation:  'System Administrator',
    roles:        ['ADMINISTRATOR'],
    departmentId: deptIT.id,
    unitId:       itUnit1.id,
  })

  console.log('✅ Administrator created — Login: 001 / Qbd@1234')

  // ─── CSV validation test users (Unit-I, no forced password change) ──

  const csvUsers: { employeeId: string; name: string; designation: string; role: AppRole; qc: boolean }[] = [
    { employeeId: '9001', name: 'CSV_QC_TRAINER', designation: 'QC Trainer', role: 'TRAINER', qc: true  },
    { employeeId: '9002', name: 'CSV_QC_TRAINEE', designation: 'QC Trainee', role: 'TRAINEE', qc: true  },
    { employeeId: '9003', name: 'CSV_QA_TRAINER', designation: 'QA Trainer', role: 'TRAINER', qc: false },
    { employeeId: '9004', name: 'CSV_QA_TRAINEE', designation: 'QA Trainee', role: 'TRAINEE', qc: false },
  ]

  for (const u of csvUsers) {
    await upsertPerson({
      employeeId:   u.employeeId,
      name:         u.name,
      email:        `${u.name.toLowerCase().replace(/_/g, '.')}@tcms.internal`,
      password:     'Qbd@1234',
      designation:  u.designation,
      roles:        [u.role],
      departmentId: u.qc ? deptQC.id : deptQA.id,
      unitId:       u.qc ? qcUnit1.id : qaUnit1.id,
    })
  }

  console.log('✅ CSV users created — 9001 QC Trainer, 9002 QC Trainee, 9003 QA Trainer, 9004 QA Trainee / Qbd@1234')
  console.log('\n🎉 Seeding complete.')
}

main()
  .catch((e) => {
    console.error('❌ Seed failed:', e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
