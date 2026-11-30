// Training Calendar reminders.
//
// For every planned (ticked) month that a trainer has not yet marked
// completed, the Trainers of that calendar's department + unit get an in-app
// reminder every day at 10:00 and 16:00 (server local time), starting 2 days
// before the planned month begins and continuing until someone clicks
// "Completed" in the Training Calendar.
//
// Each reminder slot ("2026-02-27-AM") is sent at most once per planned month:
// the slot is claimed atomically on the mark row before notifying, so restarts,
// several server workers or a manual run never send duplicates.

import { prisma } from '@/lib/prisma'

export const REMINDER_HOURS = { AM: 10, PM: 16 } as const
const LEAD_DAYS      = 2
const CHECK_EVERY_MS = 5 * 60 * 1000

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December']

const pad2 = (n: number) => String(n).padStart(2, '0')
const dayKey = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`

// Current reminder slot, or null before the morning reminder time.
export function currentReminderSlot(now: Date): string | null {
  const h = now.getHours()
  if (h >= REMINDER_HOURS.PM) return `${dayKey(now)}-PM`
  if (h >= REMINDER_HOURS.AM) return `${dayKey(now)}-AM`
  return null
}

// Reminders for a planned month start LEAD_DAYS before its first day.
export function reminderWindowStart(year: number, month: number): Date {
  const d = new Date(year, month - 1, 1)
  d.setDate(d.getDate() - LEAD_DAYS)
  return d
}

export async function runTrainingCalendarReminders(now = new Date()): Promise<{
  slot:      string | null
  reminded:  number   // planned months reminded in this slot
  notified:  number   // notifications created
}> {
  const slot = currentReminderSlot(now)
  if (!slot) return { slot, reminded: 0, notified: 0 }

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())

  // Open (not completed) planned months — reminder window has started
  const marks = await prisma.trainingCalendarMark.findMany({
    where: {
      completedAt: null,
      year:        { lte: now.getFullYear() + 1 },
      row:         { departmentId: { not: null }, unitId: { not: null } },
    },
    select: {
      id: true, year: true, month: true, lastReminderSlot: true,
      row: {
        select: {
          id: true, title: true, topicId: true, departmentId: true, unitId: true,
          topic:      { select: { name: true, isActive: true } },
          department: { select: { name: true } },
          unit:       { select: { name: true } },
        },
      },
    },
  })

  const due = marks.filter((m) =>
    m.lastReminderSlot !== slot &&
    (!m.row.topicId || m.row.topic?.isActive) &&          // hidden rows don't remind
    today >= reminderWindowStart(m.year, m.month)
  )
  if (due.length === 0) return { slot, reminded: 0, notified: 0 }

  // Trainers per department + unit
  const trainerCache = new Map<string, string[]>()
  async function trainersOf(departmentId: string, unitId: string) {
    const key = `${departmentId}:${unitId}`
    if (!trainerCache.has(key)) {
      const people = await prisma.person.findMany({
        where:  { isActive: true, departmentId, unitId, roles: { some: { role: 'TRAINER' } } },
        select: { id: true },
      })
      trainerCache.set(key, people.map((p) => p.id))
    }
    return trainerCache.get(key)!
  }

  let reminded = 0
  let notified = 0
  for (const m of due) {
    // Claim the slot first — only one process ever sends this reminder
    const claimed = await prisma.trainingCalendarMark.updateMany({
      where: {
        id: m.id, completedAt: null,
        OR: [{ lastReminderSlot: null }, { lastReminderSlot: { not: slot } }],
      },
      data:  { lastReminderSlot: slot },
    })
    if (claimed.count === 0) continue
    reminded++

    const trainers = await trainersOf(m.row.departmentId!, m.row.unitId!)
    if (trainers.length === 0) continue

    const title     = m.row.topic?.name ?? m.row.title
    const monthName = `${MONTH_NAMES[m.month - 1]} ${m.year}`
    const where     = `${m.row.department?.name ?? ''} · ${m.row.unit?.name ?? ''}`
    const monthEnd  = new Date(m.year, m.month, 0)
    const overdue   = today > monthEnd
    const link      = `/reports?open=training-calendar&departmentId=${m.row.departmentId}&unitId=${m.row.unitId}&year=${m.year}`

    await prisma.notification.createMany({
      data: trainers.map((personId) => ({
        personId,
        type:    overdue ? ('OVERDUE' as const) : ('DUE_SOON' as const),
        channel: 'IN_APP' as const,
        title:   overdue ? `Training calendar: "${title}" not yet completed` : `Training calendar: "${title}" planned for ${monthName}`,
        message: (overdue
          ? `"${title}" was planned for ${monthName} (${where}) and is not marked completed yet.`
          : `"${title}" is planned for ${monthName} (${where}).`) +
          ' If the training is completed, click Completed in the Training Calendar.',
        link,
      })),
    })
    notified += trainers.length
  }

  return { slot, reminded, notified }
}

// In-app scheduler — started once per server process from instrumentation.ts.
// Checks every 5 minutes; the slot claim above makes repeated checks harmless.
declare global {
  // eslint-disable-next-line no-var
  var __tcmsCalendarReminderTimer: ReturnType<typeof setInterval> | undefined
}

export function startTrainingCalendarReminderScheduler() {
  if (process.env.CALENDAR_REMINDERS_DISABLED === '1') return
  if (globalThis.__tcmsCalendarReminderTimer) return

  const tick = async () => {
    try {
      const r = await runTrainingCalendarReminders()
      if (r.notified > 0) {
        // eslint-disable-next-line no-console
        console.log(`[calendar-reminders] ${r.slot}: ${r.reminded} planned training(s), ${r.notified} notification(s)`)
      }
    } catch (error) {
      console.error('[calendar-reminders] failed', error)
    }
  }

  globalThis.__tcmsCalendarReminderTimer = setInterval(tick, CHECK_EVERY_MS)
  setTimeout(tick, 30_000)  // first check shortly after start-up
}
