// Pure helpers for technique codes and qualification certificate numbers.
// No 'use server' here — safe to import from client components too.

export const TECHNIQUE_CODE_MAX = 20

// "HPLC Analysis" -> "TQ-HPLC-ANALYSIS". Truncated to TECHNIQUE_CODE_MAX
// characters, leaving room for a "-N" suffix when one is needed.
export function buildTechniqueCode(name: string, suffix?: number): string {
  const slug = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  const tail = suffix && suffix > 1 ? `-${suffix}` : ''
  const room = TECHNIQUE_CODE_MAX - 'TQ-'.length - tail.length
  const body = slug.slice(0, room).replace(/-+$/, '') || 'TECHNIQUE'
  return `TQ-${body}${tail}`
}

function pad2(n: number) {
  return String(n).padStart(2, '0')
}

// yyyyMMddHHmmss in server local time (same clock formatDateTime uses)
export function certTimestamp(d: Date): string {
  return (
    d.getFullYear() +
    pad2(d.getMonth() + 1) +
    pad2(d.getDate()) +
    pad2(d.getHours()) +
    pad2(d.getMinutes()) +
    pad2(d.getSeconds())
  )
}

// Final number issued on full approval: <ANALYST_NAME>_<TECHNIQUE_CODE>_<yyyyMMddHHmmss>
export function finalCertNumber(personName: string, techniqueCode: string, at: Date): string {
  const name = personName
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return `${name}_${techniqueCode}_${certTimestamp(at)}`
}
