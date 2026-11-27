import { type ClassValue, clsx } from 'clsx'

// Combine class names safely
export function cn(...inputs: ClassValue[]) {
  return inputs.filter(Boolean).join(' ')
}

// One date / time format across the application, PDFs and exports:
//   date      DD-Mon-YYYY        e.g. 27-Nov-2026
//   date+time DD-Mon-YYYY HH:mm  e.g. 27-Nov-2026 14:05 (24-hour)
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const pad2 = (n: number) => String(n).padStart(2, '0')

function toDate(date: Date | string | null | undefined): Date | null {
  if (!date) return null
  const d = new Date(date)
  return isNaN(d.getTime()) ? null : d
}

// Format a date for display
export function formatDate(date: Date | string | null | undefined): string {
  const d = toDate(date)
  if (!d) return '—'
  return `${pad2(d.getDate())}-${MONTHS[d.getMonth()]}-${d.getFullYear()}`
}

// Format date + time (24-hour)
export function formatDateTime(date: Date | string | null | undefined): string {
  const d = toDate(date)
  if (!d) return '—'
  return `${formatDate(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

// Truncate long strings
export function truncate(str: string, n: number): string {
  return str.length > n ? str.slice(0, n) + '...' : str
}