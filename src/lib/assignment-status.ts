// Display labels for training assignment statuses — the same wording the
// assignment pages use (FAILED = failed out, awaiting the Trainer's review).
export const ASSIGNMENT_STATUS_LABELS: Record<string, string> = {
  NOT_STARTED: 'Not started',
  IN_PROGRESS: 'In progress',
  COMPLETED:   'Completed',
  OVERDUE:     'Overdue',
  FAILED:      'Under review',
  CANCELLED:   'Withdrawn',
}

export function assignmentStatusLabel(status: string): string {
  return ASSIGNMENT_STATUS_LABELS[status] ?? status
}
