// Year-wise view of trainings — shared by server and browser code.
// The selected year lives in a browser-session cookie (cleared when the
// browser closes), so every page and API call sees the same year.
export const YEAR_COOKIE = 'tcms_year'
export const FIRST_DATA_YEAR = 2026   // TCMS went live in 2026

export function currentYear(): number {
  return new Date().getFullYear()
}

// Every year from the first data year to this year, newest first
export function selectableYears(now = currentYear()): number[] {
  const out: number[] = []
  for (let y = now; y >= Math.min(FIRST_DATA_YEAR, now); y--) out.push(y)
  return out
}

export function clampYear(raw: unknown): number {
  const y = Number(raw)
  const now = currentYear()
  return Number.isInteger(y) && y >= Math.min(FIRST_DATA_YEAR, now) && y <= now ? y : now
}
