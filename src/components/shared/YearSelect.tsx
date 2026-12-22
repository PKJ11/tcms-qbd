'use client'

import { YEAR_COOKIE, selectableYears, currentYear } from '@/lib/year-shared'

// Year-wise view (Jan–Dec). The pick is kept in a browser-session cookie so
// the Dashboard, Assignments, Reports and Notifications all show the same
// year; the page reloads to fetch that year's data.
export function YearSelect({ year }: { year: number }) {
  const now = currentYear()

  function change(next: number) {
    document.cookie = next === now
      ? `${YEAR_COOKIE}=; path=/; max-age=0; samesite=lax`
      : `${YEAR_COOKIE}=${next}; path=/; samesite=lax`
    window.location.reload()
  }

  return (
    <div className="flex items-center gap-2">
      <label htmlFor="tcms-year" className="text-xs font-medium text-gray-500">Year</label>
      <select
        id="tcms-year"
        value={year}
        onChange={(e) => change(Number(e.target.value))}
        className="px-3 py-2 rounded-lg border text-sm outline-none bg-white"
        style={{ borderColor: year === now ? '#e5e7eb' : '#d97706' }}
      >
        {selectableYears(now).map((y) => (
          <option key={y} value={y}>{y}{y === now ? ' (current)' : ''}</option>
        ))}
      </select>
    </div>
  )
}

// Shown under the page title while an earlier year is selected
export function PastYearBanner({ year }: { year: number }) {
  if (year === currentYear()) return null
  return (
    <div className="mb-4 px-4 py-2 rounded-lg text-sm" style={{ background: '#fffbeb', color: '#92400e', border: '1px solid #fde68a' }}>
      Showing <strong>{year}</strong> data (trainings assigned January–December {year}). Choose {currentYear()} in the Year drop-down to return to the current year.
    </div>
  )
}
