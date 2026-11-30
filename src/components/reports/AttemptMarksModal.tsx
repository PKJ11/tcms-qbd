'use client'

import { formatDateTime } from '@/lib/utils'
import { useEscapeKey } from '@/hooks/useEscapeKey'

export interface AttemptMark {
  attemptNo:   number
  score:       number
  outcome:     string
  submittedAt: string | Date
}

const OUTCOME_STYLES: Record<string, { bg: string; color: string; label: string }> = {
  PASS:             { bg: '#f0fdf4', color: '#166534', label: 'Pass' },
  FAIL:             { bg: '#fef2f2', color: '#dc2626', label: 'Fail' },
  NEEDS_RETRAINING: { bg: '#fff7ed', color: '#c2410c', label: 'Needs retraining' },
}

// Attempt-wise marks for one trainee on one assignment. Reusable wherever a
// single (latest) score is shown — click the score to see every attempt.
export function AttemptMarksModal({
  isOpen, onClose, personName, topicName, attempts, passingPercentage, maxAttempts,
}: {
  isOpen:             boolean
  onClose:            () => void
  personName:         string
  topicName:          string
  attempts:           AttemptMark[]
  passingPercentage?: number | null
  maxAttempts?:       number | null
}) {
  useEscapeKey(onClose, isOpen)
  if (!isOpen) return null

  const sorted = [...attempts].sort((a, b) => a.attemptNo - b.attemptNo)
  const best   = sorted.length ? Math.max(...sorted.map((a) => a.score)) : null

  return (
    <div
      role="dialog" aria-modal="true" aria-label={`Attempt-wise marks — ${topicName}`}
      className="fixed inset-0 z-50 flex items-center justify-center px-4"
      style={{ background: 'rgba(0,0,0,0.4)' }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="w-full max-w-lg bg-white rounded-2xl shadow-xl" style={{ border: '1px solid #e5e7eb' }}>
        <div className="px-6 pt-5 pb-4 flex items-start justify-between gap-4" style={{ borderBottom: '1px solid #f3f4f6' }}>
          <div>
            <h3 className="text-base font-semibold text-gray-900">Attempt-wise marks</h3>
            <p className="text-xs text-gray-500 mt-0.5">{personName} · {topicName}</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-600">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>

        <div className="px-6 py-4">
          <div className="grid grid-cols-3 gap-3 mb-4">
            {[
              { label: 'Attempts',  value: maxAttempts ? `${sorted.length} of ${maxAttempts}` : String(sorted.length) },
              { label: 'Best score', value: best !== null ? `${best}%` : '—' },
              { label: 'Pass mark',  value: passingPercentage != null ? `${passingPercentage}%` : '—' },
            ].map((s) => (
              <div key={s.label} className="rounded-xl border px-3 py-2" style={{ borderColor: '#f0f1f3', background: '#fafbfc' }}>
                <div className="text-base font-bold text-gray-900 tabular-nums">{s.value}</div>
                <div className="text-[11px] text-gray-500">{s.label}</div>
              </div>
            ))}
          </div>

          {sorted.length === 0 ? (
            <p className="text-sm text-gray-400 py-6 text-center">No assessment attempts yet.</p>
          ) : (
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
                  {['Attempt', 'Submitted', 'Marks', 'Outcome'].map((h) => (
                    <th key={h} className="text-left py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sorted.map((a) => {
                  const st = OUTCOME_STYLES[a.outcome] ?? OUTCOME_STYLES.FAIL
                  return (
                    <tr key={a.attemptNo} style={{ borderBottom: '1px solid #f3f4f6' }}>
                      <td className="py-2.5 text-xs font-medium text-gray-700">#{a.attemptNo}</td>
                      <td className="py-2.5 text-xs text-gray-500">{formatDateTime(a.submittedAt)}</td>
                      <td className="py-2.5 text-sm font-semibold tabular-nums" style={{ color: st.color }}>{a.score}%</td>
                      <td className="py-2.5">
                        <span className="px-2 py-0.5 rounded-full text-xs font-semibold" style={{ background: st.bg, color: st.color }}>
                          {st.label}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  )
}
