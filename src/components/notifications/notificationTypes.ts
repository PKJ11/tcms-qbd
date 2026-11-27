import type { IconName } from '@/components/ui/Icon'

// One definition of how each notification type looks (bell + Notifications page).
export const NOTIFICATION_TYPES: Record<string, { label: string; bg: string; color: string; icon: IconName }> = {
  ASSIGNMENT:           { label: 'Assignment', bg: '#eff6ff', color: '#1d4ed8', icon: 'clipboard' },
  DUE_SOON:             { label: 'Due soon',   bg: '#fefce8', color: '#854d0e', icon: 'clock' },
  OVERDUE:              { label: 'Overdue',    bg: '#fef2f2', color: '#dc2626', icon: 'alert' },
  FAILED:               { label: 'Failed',     bg: '#fef2f2', color: '#dc2626', icon: 'x-circle' },
  RETRAINING:           { label: 'Retraining', bg: '#fff7ed', color: '#c2410c', icon: 'refresh' },
  PASSWORD_RESET:       { label: 'Password',   bg: '#f5f3ff', color: '#6d28d9', icon: 'key' },
  DOCUMENT_UPDATED:     { label: 'Document',   bg: '#eff6ff', color: '#1d4ed8', icon: 'file-text' },
  ASSIGNMENT_WITHDRAWN: { label: 'Withdrawn',  bg: '#fef2f2', color: '#dc2626', icon: 'ban' },
}

export const DEFAULT_NOTIFICATION_TYPE = NOTIFICATION_TYPES.ASSIGNMENT

// Where a notification takes the user: the exact record when the notification
// carries a link, otherwise the screen where the action is taken.
export function notificationHref(n: { type: string; title: string; link?: string | null }): string {
  if (n.link) return n.link
  const t = n.title.toLowerCase()
  if (t.includes('job reassignment review')) return '/escalations'
  if (t.includes('qualification'))           return '/qualifications'
  if (t.includes('retraining review'))       return '/assignments'
  switch (n.type) {
    case 'PASSWORD_RESET':   return '/change-password'
    case 'DOCUMENT_UPDATED':
    case 'ASSIGNMENT':
    case 'DUE_SOON':
    case 'OVERDUE':
    case 'FAILED':
    case 'RETRAINING':
    case 'ASSIGNMENT_WITHDRAWN':
    default:                 return '/assignments'
  }
}
