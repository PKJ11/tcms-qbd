// Server side of the year-wise view (see year-shared.ts).
//
// A training belongs to the year it was assigned in (Jan–Dec). The current
// year's view also carries every training from an earlier year that is still
// open (not started, in progress or overdue); it stays in its own year's
// view as well. Audit trail, qualifications and escalations are not
// year-wise.

import { cookies } from 'next/headers'
import type { Prisma } from '@prisma/client'
import { YEAR_COOKIE, clampYear, currentYear } from './year-shared'

export { currentYear }

// The year the user picked (this year when none / out of range)
export function getSelectedYear(): number {
  try {
    return clampYear(cookies().get(YEAR_COOKIE)?.value)
  } catch {
    return currentYear()   // outside a request (scheduler)
  }
}

export function yearBounds(year: number) {
  return { gte: new Date(year, 0, 1), lt: new Date(year + 1, 0, 1) }
}

const OPEN_STATUSES = ['NOT_STARTED', 'IN_PROGRESS', 'OVERDUE'] as const

// Assignments of a year — by assigned date, plus earlier open ones in the
// current year's view.
export function assignmentYearWhere(year: number): Prisma.TrainingAssignmentWhereInput {
  const inYear: Prisma.TrainingAssignmentWhereInput = { createdAt: yearBounds(year) }
  if (year !== currentYear()) return inYear
  return {
    OR: [
      inYear,
      { createdAt: { lt: yearBounds(year).gte }, status: { in: [...OPEN_STATUSES] } },
    ],
  }
}

// Same rule for in-memory rows (createdAt + status)
export function isInYear(a: { createdAt: Date | string; status: string }, year: number): boolean {
  const d = new Date(a.createdAt)
  const { gte, lt } = yearBounds(year)
  if (d >= gte && d < lt) return true
  return year === currentYear() && d < gte && (OPEN_STATUSES as readonly string[]).includes(a.status)
}

// Notifications — by the date they were sent
export function notificationYearWhere(year: number): Prisma.NotificationWhereInput {
  return { sentAt: yearBounds(year) }
}

// Assessment attempts — by submission date
export function attemptYearWhere(year: number): Prisma.AssessmentAttemptWhereInput {
  return { submittedAt: yearBounds(year) }
}
