'use client'

import { Fragment, useState, useEffect, useCallback, useRef } from 'react'
import { formatDateTime } from '@/lib/utils'
import { SkeletonRows } from '@/components/ui/Skeleton'

interface AuditLog {
  id:            string
  action:        string
  module:        string
  recordId:      string
  recordType:    string
  beforeValue:   object | null
  afterValue:    object | null
  justification: string
  ipAddress:     string | null
  createdAt:     string
  user: {
    id:         string
    name:       string
    email:      string
    employeeId: string
  }
}

interface Pagination {
  page:       number
  limit:      number
  total:      number
  totalPages: number
}

interface PersonOption {
  id:         string
  name:       string
  employeeId: string
}

const ACTION_COLORS: Record<string, { bg: string; color: string }> = {
  CREATE:   { bg: '#f0fdf4', color: '#166534' },
  UPDATE:   { bg: '#eff6ff', color: '#1d4ed8' },
  DELETE:     { bg: '#fef2f2', color: '#dc2626' },
  DEACTIVATE: { bg: '#fef2f2', color: '#dc2626' },
  LOGIN:    { bg: '#f5f3ff', color: '#6d28d9' },
  LOGOUT:   { bg: '#fafafa', color: '#6b7280' },
  APPROVE:  { bg: '#f0fdf4', color: '#166534' },
  REJECT:   { bg: '#fef2f2', color: '#dc2626' },
  UPLOAD:   { bg: '#fff7ed', color: '#c2410c' },
  GENERATE: { bg: '#fefce8', color: '#854d0e' },
  ASSIGN:   { bg: '#eff6ff', color: '#1d4ed8' },
  REVOKE:   { bg: '#fef2f2', color: '#dc2626' },
}

// Simple debounce hook — delays updating the "settled" value until
// the input has stopped changing for `delay` ms.
function formatValue(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—'
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

// Field-by-field before/after rows for an audit entry (top-level keys only).
function diffRows(before: object | null, after: object | null) {
  const b = (before ?? {}) as Record<string, unknown>
  const a = (after  ?? {}) as Record<string, unknown>
  const keys = Array.from(new Set([...Object.keys(b), ...Object.keys(a)]))
    .filter((k) => !['id', 'createdAt', 'updatedAt', 'passwordHash'].includes(k))
  return keys.map((k) => {
    const bv = formatValue(b[k])
    const av = formatValue(a[k])
    return { field: k, before: bv, after: av, changed: bv !== av }
  })
}

function useDebouncedValue<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return debounced
}

export function AuditTrailViewer() {
  const [logs,       setLogs]       = useState<AuditLog[]>([])
  const [pagination, setPagination] = useState<Pagination | null>(null)
  const [loading,    setLoading]    = useState(true)
  const [page,       setPage]       = useState(1)
  const [action,     setAction]     = useState('')
  const [expanded,   setExpanded]   = useState<string | null>(null)

  // ── Justification search ──────────────────────────────────────
  const [searchInput, setSearchInput] = useState('')
  const search = useDebouncedValue(searchInput, 400)

  // ── Personnel filter ──────────────────────────────────────────
  const [personQuery, setPersonQuery]     = useState('')
  const debouncedPersonQuery              = useDebouncedValue(personQuery, 300)
  const [personOptions, setPersonOptions] = useState<PersonOption[]>([])
  const [personDropdownOpen, setPersonDropdownOpen] = useState(false)
  const [selectedPerson, setSelectedPerson] = useState<PersonOption | null>(null)
  const personBoxRef = useRef<HTMLDivElement>(null)

  // ── Date/time range filter ────────────────────────────────────
  const [dateFrom, setDateFrom] = useState('') // datetime-local string
  const [dateTo,   setDateTo]   = useState('')

  // Close person dropdown on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (personBoxRef.current && !personBoxRef.current.contains(e.target as Node)) {
        setPersonDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  // Fetch person suggestions as the user types (only if no person selected yet,
  // or they've changed the text away from the selected person's label)
  useEffect(() => {
    if (!debouncedPersonQuery.trim()) {
      setPersonOptions([])
      return
    }
    let cancelled = false
    ;(async () => {
      try {
        const res  = await fetch(`/api/persons/search?q=${encodeURIComponent(debouncedPersonQuery)}`)
        const data = await res.json()
        if (!cancelled) setPersonOptions(data.persons ?? [])
      } catch {
        if (!cancelled) setPersonOptions([])
      }
    })()
    return () => { cancelled = true }
  }, [debouncedPersonQuery])

  function selectPerson(p: PersonOption) {
    setSelectedPerson(p)
    setPersonQuery(`${p.name} (${p.employeeId})`)
    setPersonDropdownOpen(false)
    setPage(1)
  }

  function clearPerson() {
    setSelectedPerson(null)
    setPersonQuery('')
    setPersonOptions([])
  }

  const fetchLogs = useCallback(async () => {
    setLoading(true)
    const params = new URLSearchParams({
      page:  page.toString(),
      limit: '20',
      ...(action ? { action } : {}),
      ...(search.trim() ? { search: search.trim() } : {}),
      ...(selectedPerson ? { personId: selectedPerson.id } : {}),
      ...(dateFrom ? { dateFrom: new Date(dateFrom).toISOString() } : {}),
      ...(dateTo   ? { dateTo:   new Date(dateTo).toISOString()   } : {}),
    })

    const res  = await fetch(`/api/audit?${params}`)
    const data = await res.json()
    setLogs(data.logs ?? [])
    setPagination(data.pagination ?? null)
    setLoading(false)
  }, [page, action, search, selectedPerson, dateFrom, dateTo])

  useEffect(() => { fetchLogs() }, [fetchLogs])

  function clearAllFilters() {
    setAction('')
    setSearchInput('')
    clearPerson()
    setDateFrom('')
    setDateTo('')
    setPage(1)
  }

  const hasActiveFilters =
    action || search || selectedPerson || dateFrom || dateTo

  return (
    <div>
      {/* Filters */}
      <div
        className="bg-white rounded-xl border p-4 mb-4 flex flex-col gap-3"
        style={{ borderColor: '#e5e7eb' }}
      >
        {/* Row 1 — justification search + person search */}
        <div className="flex flex-wrap gap-3">
          {/* Justification text search */}
          <div className="flex-1 min-w-[220px]">
            <input
              type="text"
              value={searchInput}
              onChange={(e) => { setSearchInput(e.target.value); setPage(1) }}
              placeholder="Search justification text..."
              className="w-full px-3 py-2 rounded-lg border text-sm outline-none"
              style={{ borderColor: '#e5e7eb' }}
            />
          </div>

          {/* Personnel search / filter */}
          <div className="relative flex-1 min-w-[220px]" ref={personBoxRef}>
            <input
              type="text"
              value={personQuery}
              onChange={(e) => {
                setPersonQuery(e.target.value)
                setSelectedPerson(null)
                setPersonDropdownOpen(true)
                setPage(1)
              }}
              onFocus={() => setPersonDropdownOpen(true)}
              placeholder="Search person by name or employee ID..."
              className="w-full px-3 py-2 rounded-lg border text-sm outline-none"
              style={{ borderColor: '#e5e7eb' }}
            />
            {selectedPerson && (
              <button
                onClick={clearPerson}
                aria-label="Clear person filter"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs"
              >
                ✕
              </button>
            )}

            {personDropdownOpen && personQuery.trim() && !selectedPerson && (
              <div
                className="absolute z-20 mt-1 w-full bg-white rounded-lg border shadow-lg max-h-56 overflow-y-auto"
                style={{ borderColor: '#e5e7eb' }}
              >
                {personOptions.length === 0 ? (
                  <div className="px-3 py-2 text-xs text-gray-400">
                    No matching personnel
                  </div>
                ) : (
                  personOptions.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => selectPerson(p)}
                      className="w-full text-left px-3 py-2 text-xs hover:bg-gray-50 flex items-center justify-between"
                    >
                      <span className="font-medium text-gray-900">{p.name}</span>
                      <span className="text-gray-400 font-mono">{p.employeeId}</span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        </div>

        {/* Row 2 — action / date range / clear */}
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={action}
            onChange={(e) => { setAction(e.target.value); setPage(1) }}
            className="px-3 py-2 rounded-lg border text-sm outline-none"
            style={{ borderColor: '#e5e7eb' }}
          >
            <option value="">All actions</option>
            {[
              'CREATE','UPDATE','DEACTIVATE','LOGIN',
              'LOGOUT','APPROVE','REJECT','UPLOAD',
              'GENERATE','ASSIGN','REVOKE',
            ].map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>

          {/* Date range */}
          <div className="flex items-center gap-1.5">
            <label className="text-xs text-gray-500">From</label>
            <input
              type="datetime-local"
              value={dateFrom}
              onChange={(e) => { setDateFrom(e.target.value); setPage(1) }}
              className="px-2 py-1.5 rounded-lg border text-xs outline-none"
              style={{ borderColor: '#e5e7eb' }}
            />
          </div>
          <div className="flex items-center gap-1.5">
            <label className="text-xs text-gray-500">To</label>
            <input
              type="datetime-local"
              value={dateTo}
              onChange={(e) => { setDateTo(e.target.value); setPage(1) }}
              className="px-2 py-1.5 rounded-lg border text-xs outline-none"
              style={{ borderColor: '#e5e7eb' }}
            />
          </div>

          {hasActiveFilters && (
            <button
              onClick={clearAllFilters}
              className="px-3 py-2 rounded-lg border text-sm transition-colors"
              style={{ borderColor: '#e5e7eb', color: '#6b7280' }}
            >
              Clear filters
            </button>
          )}

          {pagination && (
            <div className="ml-auto text-sm text-gray-400 self-center">
              {pagination.total} total entries
            </div>
          )}
        </div>
      </div>

      {/* Table */}
      <div
        className="bg-white rounded-xl border overflow-hidden"
        style={{ borderColor: '#e5e7eb' }}
      >
        {loading ? (
          <div className="p-4">
            <SkeletonRows rows={4} label="Loading audit logs" />
          </div>
        ) : logs.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-gray-400 text-sm text-center">
            No audit log entries found.
            <span className="block text-xs text-gray-400 mt-1 font-normal">Try clearing the filters or widening the date range.</span>
          </div>
        ) : (
          <div className="overflow-auto" style={{ maxHeight: '70vh' }}>
          <table className="w-full text-sm border-collapse table-sticky">
            <thead>
              <tr style={{ background: '#f9fafb', borderBottom: '1px solid #e5e7eb' }}>
                {['Timestamp','Performed By','Action','Justification'].map((h) => (
                  <th
                    key={h}
                    className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => {
                const actionStyle = ACTION_COLORS[log.action] ?? {
                  bg: '#f9fafb', color: '#374151'
                }

                const hasChanges = !!(log.beforeValue || log.afterValue)
                const isOpen     = expanded === log.id

                return (
                  <Fragment key={log.id}>
                  <tr
                    style={{ borderBottom: '1px solid #f3f4f6' }}
                    className="hover:bg-gray-50 transition-colors"
                  >
                    {/* When */}
                    <td className="px-4 py-3 text-gray-500 whitespace-nowrap text-xs">
                      {formatDateTime(log.createdAt)}
                    </td>

                    {/* Who */}
                    <td className="px-4 py-3">
                      <div className="font-medium text-gray-900 text-xs">
                        {log.user.name}
                      </div>
                      <div className="text-gray-400 text-xs">
                        {log.user.employeeId}
                      </div>
                    </td>

                    {/* Action */}
                    <td className="px-4 py-3">
                      <span
                        className="px-2 py-0.5 rounded-full text-xs font-semibold"
                        style={actionStyle}
                      >
                        {log.action}
                      </span>
                    </td>

                    {/* Justification */}
                    <td className="px-4 py-3 text-gray-600 text-xs max-w-xs">
                      <div className="truncate" title={log.justification}>
                        {log.justification}
                      </div>
                      {hasChanges && (
                        <button
                          type="button"
                          onClick={() => setExpanded(isOpen ? null : log.id)}
                          className="mt-1 text-xs font-medium"
                          style={{ color: '#1d4ed8' }}
                        >
                          {isOpen ? 'Hide changes' : 'View changes'}
                        </button>
                      )}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr style={{ borderBottom: '1px solid #f3f4f6', background: '#f9fafb' }}>
                      <td colSpan={4} className="px-4 py-3">
                        <table className="w-full text-xs border-collapse">
                          <thead>
                            <tr className="text-gray-500 uppercase tracking-wide">
                              <th className="text-left py-1 pr-4 font-semibold">Field</th>
                              <th className="text-left py-1 pr-4 font-semibold">Before</th>
                              <th className="text-left py-1 font-semibold">After</th>
                            </tr>
                          </thead>
                          <tbody>
                            {diffRows(log.beforeValue, log.afterValue).map((r) => (
                              <tr key={r.field} style={r.changed ? { background: '#fefce8' } : undefined}>
                                <td className="py-1 pr-4 font-medium text-gray-700">{r.field}</td>
                                <td className="py-1 pr-4 text-gray-600 break-all">{r.before}</td>
                                <td className={`py-1 break-all ${r.changed ? 'font-semibold text-gray-900' : 'text-gray-600'}`}>{r.after}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
          </div>
        )}

        {/* Pagination */}
        {pagination && pagination.totalPages > 1 && (
          <div
            className="flex items-center justify-between px-4 py-3"
            style={{ borderTop: '1px solid #e5e7eb' }}
          >
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              className="px-3 py-1.5 rounded-lg border text-xs transition-colors disabled:opacity-40"
              style={{ borderColor: '#e5e7eb', color: '#374151' }}
            >
              Previous
            </button>
            <span className="text-xs text-gray-500">
              Page {pagination.page} of {pagination.totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
              disabled={page === pagination.totalPages}
              className="px-3 py-1.5 rounded-lg border text-xs transition-colors disabled:opacity-40"
              style={{ borderColor: '#e5e7eb', color: '#374151' }}
            >
              Next
            </button>
          </div>
        )}
      </div>
    </div>
  )
}