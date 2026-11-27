'use client'

import { useEffect, useMemo, useState } from 'react'

// Client-side sorting + paging for list tables, with a record count.
// Rows keep their original (server) order until the user clicks a column header.

type SortValue = string | number | null | undefined
export type SortDir = 'asc' | 'desc'

export function useTableControls<T>(
  rows: T[],
  sorters: Record<string, (row: T) => SortValue>,
  pageSize = 25,
) {
  const [sortKey, setSortKey] = useState<string | null>(null)
  const [sortDir, setSortDir] = useState<SortDir>('asc')
  const [page, setPage]       = useState(1)

  // New data (search / filter changed) → back to the first page
  useEffect(() => { setPage(1) }, [rows])

  const sorted = useMemo(() => {
    if (!sortKey || !sorters[sortKey]) return rows
    const get = sorters[sortKey]
    const dir = sortDir === 'asc' ? 1 : -1
    return [...rows].sort((a, b) => {
      const x = get(a), y = get(b)
      if (x == null && y == null) return 0
      if (x == null) return 1
      if (y == null) return -1
      if (typeof x === 'number' && typeof y === 'number') return (x - y) * dir
      return String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' }) * dir
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sortKey, sortDir])

  const total     = sorted.length
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const current   = Math.min(page, pageCount)
  const start     = (current - 1) * pageSize
  const pageRows  = sorted.slice(start, start + pageSize)

  function toggleSort(key: string) {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else { setSortKey(key); setSortDir('asc') }
  }

  return {
    pageRows, total, page: current, pageCount, setPage,
    from: total === 0 ? 0 : start + 1,
    to:   Math.min(start + pageSize, total),
    offset: start,
    sortKey, sortDir, toggleSort,
  }
}

export function SortableTh({
  label, sortKey, activeKey, dir, onSort, className = '', style,
}: {
  label:     string
  sortKey?:  string            // omit for a non-sortable column
  activeKey: string | null
  dir:       SortDir
  onSort:    (key: string) => void
  className?: string
  style?:    React.CSSProperties
}) {
  const base = `text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide whitespace-nowrap ${className}`
  if (!sortKey) return <th className={base} style={style}>{label}</th>
  const active = activeKey === sortKey
  return (
    <th className={base} style={style} aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className="inline-flex items-center gap-1 uppercase tracking-wide hover:text-gray-800"
        title={`Sort by ${label}`}
      >
        {label}
        <span aria-hidden="true" style={{ opacity: active ? 1 : 0.35 }}>
          {active ? (dir === 'asc' ? '▲' : '▼') : '↕'}
        </span>
      </button>
    </th>
  )
}

export function TablePagination({
  page, pageCount, from, to, total, onPage, noun = 'records',
}: {
  page:      number
  pageCount: number
  from:      number
  to:        number
  total:     number
  onPage:    (p: number) => void
  noun?:     string
}) {
  return (
    <div
      className="flex items-center justify-between gap-3 px-4 py-3 border-t text-xs text-gray-500"
      style={{ borderColor: '#e5e7eb' }}
    >
      <span>Showing {from}–{to} of {total} {noun}</span>
      {pageCount > 1 && (
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onPage(page - 1)}
            disabled={page <= 1}
            className="px-2.5 py-1 rounded-md border disabled:opacity-40"
            style={{ borderColor: '#e5e7eb' }}
            aria-label="Previous page"
          >
            ‹ Prev
          </button>
          <span className="px-2">Page {page} of {pageCount}</span>
          <button
            type="button"
            onClick={() => onPage(page + 1)}
            disabled={page >= pageCount}
            className="px-2.5 py-1 rounded-md border disabled:opacity-40"
            style={{ borderColor: '#e5e7eb' }}
            aria-label="Next page"
          >
            Next ›
          </button>
        </div>
      )}
    </div>
  )
}
