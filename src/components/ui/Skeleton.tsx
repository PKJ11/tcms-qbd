// Placeholder shown while data loads, instead of a plain "Loading..." line.
// It keeps the page layout steady and looks finished while waiting.

export function Skeleton({ className = '', style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <div
      className={`animate-pulse rounded-md ${className}`}
      style={{ background: '#e5e7eb', ...style }}
      aria-hidden="true"
    />
  )
}

// A stack of card-like rows (lists, notifications, documents).
export function SkeletonRows({ rows = 4, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-2 w-full">
      <span className="sr-only">{label}…</span>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="bg-white rounded-xl border p-4 flex items-start gap-4" style={{ borderColor: '#e5e7eb' }}>
          <Skeleton className="w-10 h-10 rounded-xl flex-shrink-0" />
          <div className="flex-1 flex flex-col gap-2 pt-1">
            <Skeleton className="h-3.5" style={{ width: `${55 + ((i * 13) % 30)}%` }} />
            <Skeleton className="h-3" style={{ width: `${70 + ((i * 7) % 20)}%` }} />
          </div>
        </div>
      ))}
    </div>
  )
}

// Table body placeholder: `cols` cells per row.
export function SkeletonTableRows({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, r) => (
        <tr key={r} aria-hidden="true">
          {Array.from({ length: cols }).map((__, c) => (
            <td key={c} className="px-4 py-3">
              <Skeleton className="h-3.5" style={{ width: `${50 + ((r + c) * 11) % 40}%` }} />
            </td>
          ))}
        </tr>
      ))}
    </>
  )
}

// Friendly empty state with an optional next step.
export function EmptyState({
  title, hint, action,
}: {
  title:   string
  hint?:   string
  action?: React.ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center py-14 gap-2 text-center">
      <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#d1d5db" strokeWidth="1.5" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18" /><path d="M8 15h8" />
      </svg>
      <p className="text-sm font-medium text-gray-500">{title}</p>
      {hint && <p className="text-xs text-gray-400 max-w-sm">{hint}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}
