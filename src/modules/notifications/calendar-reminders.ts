// Training Calendar reminders.
//
// For every planned month of an approved unit calendar that has not been
// marked completed, an in-app reminder goes every day at 10:00 and 16:00
// (server local time), starting 2 days before the planned month begins and
// continuing until one of the calendar's owners clicks "Completed", to:
//   * the 2 QA Trainers named on the approved calendar (they assign it),
//   * the calendar's reviewer, and
//   * every active Viewer.
//
// Each reminder slot ("2027-02-27-AM") is sent at most once per planned month:
// the slot is claimed atomically on the calendar slot row before notifying, so
// restarts, several server workers or a manual run never send duplicates.

import { prisma } from '@/lib/prisma'
import { calendarLink } from '@/modules/training-calendar/links'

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

  // Approved calendars up to next year, with their owners and reviewer
  const calendars = await prisma.trainingCalendar.findMany({
    where:  { status: 'APPROVED', year: { lte: now.getFullYear() + 1 } },
    select: {
      unitCode: true, year: true, reviewerId: true,
      owners: { select: { personId: true } },
      items:  {
        select: {
          topicId: true, departmentId: true, months: true,
          topic: { select: { name: true, isActive: true } },
          department: { select: { name: true } },
        },
      },
    },
  })
  if (calendars.length === 0) return { slot, reminded: 0, notified: 0 }

  const viewers = (await prisma.person.findMany({
    where:  { isActive: true, roles: { some: { role: 'VIEWER' } } },
    select: { id: true },
  })).map((p) => p.id)

  let reminded = 0
  let notified = 0
  for (const cal of calendars) {
    const recipients = [...new Set([
      ...cal.owners.map((o) => o.personId),
      ...(cal.reviewerId ? [cal.reviewerId] : []),
      ...viewers,
    ])]
    if (recipients.length === 0) continue
    const active = new Set((await prisma.person.findMany({
      where:  { id: { in: recipients }, isActive: true },
      select: { id: true },
    })).map((p) => p.id))

    const slots = await prisma.trainingCalendarSlot.findMany({
      where:  { unitCode: cal.unitCode, year: cal.year, completedAt: null },
      select: { id: true, month: true, topicId: true, departmentKey: true, lastReminderSlot: true },
    })

    for (const s of slots) {
      // Only months still planned on the approved version
      const item = cal.items.find((i) =>
        i.topicId === s.topicId && (i.departmentId ?? 'ALL') === s.departmentKey && i.months.includes(s.month))
      if (!item || !item.topic.isActive) continue
      if (s.lastReminderSlot === slot) continue
      if (today < reminderWindowStart(cal.year, s.month)) continue

      // Claim the slot first — only one process ever sends this reminder
      const claimed = await prisma.trainingCalendarSlot.updateMany({
        where: {
          id: s.id, completedAt: null,
          OR: [{ lastReminderSlot: null }, { lastReminderSlot: { not: slot } }],
        },
        data:  { lastReminderSlot: slot },
      })
      if (claimed.count === 0) continue
      reminded++

      const title     = item.topic.name
      const monthName = `${MONTH_NAMES[s.month - 1]} ${cal.year}`
      const where     = `${cal.unitCode} · ${item.department?.name ?? 'All departments'}`
      const monthEnd  = new Date(cal.year, s.month, 0)
      const overdue   = today > monthEnd
      const to        = recipients.filter((id) => active.has(id))
      if (to.length === 0) continue

      await prisma.notification.createMany({
        data: to.map((personId) => ({
          personId,
          type:    overdue ? ('OVERDUE' as const) : ('DUE_SOON' as const),
          channel: 'IN_APP' as const,
          title:   overdue
            ? `Training calendar: "${title}" not yet completed`
            : `Training calendar: "${title}" planned for ${monthName}`,
          message: (overdue
            ? `"${title}" was planned for ${monthName} (${where}) and is not marked completed yet.`
            : `"${title}" is planned for ${monthName} (${where}).`) +
            ' The QA Trainers named on the calendar assign it from the Training Calendar and click Completed when it is done.',
          link: calendarLink(cal.unitCode, cal.year),
        })),
      })
      notified += to.length
    }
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
