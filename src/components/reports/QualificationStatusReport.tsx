'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { formatDate } from '@/lib/utils'
import type { ReportScope } from './ReportsHub'
import { ReportFilterBar, EMPTY_REPORT_FILTERS, matchesReportFilters, type ReportFilters, type DateFilterConfig } from './ReportFilterBar'
import { orgFilterParams, type OrgFilterValue } from '@/components/shared/OrgFilterBar'
import { SkeletonRows } from '@/components/ui/Skeleton'
import { exportWithJustification } from '@/lib/export-with-justification'

const STATUS_OPTIONS = [
  { value: 'INITIATED',   label: 'Initiated' },
  { value: 'IN_PROGRESS', label: 'In progress' },
  { value: 'RETURNED',    label: 'Returned for changes' },
  { value: 'APPROVED',    label: 'Approved' },
  { value: 'REVOKED',     label: 'Revoked' },
]

interface QualRow {
  person:      { id: string; name: string; employeeId: string; department: string | null }
  technique:   string
  status:      string
  outcome:     string | null
  approvedAt:  string | null
  certNumber:  string | null
  reviewedBy:  string | null
}

const DATE_FILTERS: DateFilterConfig[] = [
  { key: 'approved', label: 'Approved' },
]

const STATUS_STYLES: Record<string, { bg: string; color: string }> = {
  INITIATED:   { bg: '#f5f3ff', color: '#6d28d9' },
  IN_PROGRESS: { bg: '#eff6ff', color: '#1d4ed8' },
  RETURNED:    { bg: '#fffbeb', color: '#b45309' },
  APPROVED:    { bg: '#f0fdf4', color: '#166534' },
  REVOKED:     { bg: '#f9fafb', color: '#6b7280' },
}

export function QualificationStatusReport({
  scope, orgFilter, kind = 'ANALYST', archived = false,
}: {
  scope:     ReportScope
  orgFilter: OrgFilterValue
  kind?:     'ANALYST' | 'REVIEWER'
  archived?: boolean   // archival list — deactivated users only
}) {
  const isReviewer = kind === 'REVIEWER'
  const [rows,    setRows]    = useState<QualRow[]>([])
  const [loading, setLoading] = useState(true)
  const [filters, setFilters] = useState<ReportFilters>(EMPTY_REPORT_FILTERS)
  const isOrgWide = scope === 'all'

  const fetchRows = useCallback(async () => {
    setLoading(true)
    const params = new URLSearchParams({
      scope,
      type: kind,
      ...(archived ? { archived: '1' } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...orgFilterParams(orgFilter),
    })
    const res    = await fetch(`/api/reports/qualification-status?${params}`)
    const data   = await res.json()
    setRows(data.rows ?? [])
    setLoading(false)
  }, [filters.status, scope, orgFilter, kind, archived])

  useEffect(() => { fetchRows() }, [fetchRows])

  function handleExport(format: 'csv' | 'pdf') {
    const params = new URLSearchParams({
      scope,
      format,
      type: kind,
      ...(archived ? { archived: '1' } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...orgFilterParams(orgFilter),
    })
    exportWithJustification(`/api/reports/qualification-status?${params}`, { title: `Export ${isReviewer ? 'Reviewer' : 'Analyst'} Qualification Status — ${format === 'pdf' ? 'PDF' : 'Excel'}` })
  }

  const filteredRows = useMemo(() => rows.filter((row) => matchesReportFilters(filters, {
    name: row.person.name,
    employeeId: row.person.employeeId,
    status: row.status,
    dateValues: { approved: row.approvedAt },
  })), [rows, filters])

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-sm font-semibold text-gray-700">
            {isReviewer ? 'Reviewer Qualification Status' : 'Analyst Qualification Status'}
            {archived && <span className="ml-2 text-xs font-medium text-gray-400">· Archived</span>}
          </h2>
          <p className="text-xs text-gray-400 mt-0.5">
            {filteredRows.length} record{filteredRows.length !== 1 ? 's' : ''}
            {!isOrgWide && (
              <span
                className="ml-2 px-1.5 py-0.5 rounded text-xs font-semibold"
                style={{ background: '#eff6ff', color: '#1d4ed8' }}
              >
                {scope === 'team' ? 'My team' : 'My reportees'}
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => handleExport('csv')}
            className="px-4 py-2 rounded-lg text-sm font-medium border flex items-center gap-2"
            style={{ borderColor: '#e5e7eb', color: '#374151' }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/>
              <polyline points="7 10 12 15 17 10"/>
              <line x1="12" y1="15" x2="12" y2="3"/>
            </svg>
            Export Excel
          </button>
          <button
            onClick={() => handleExport('pdf')}
            className="px-4 py-2 rounded-lg text-sm font-medium border flex items-center gap-2"
            style={{ borderColor: '#e5e7eb', color: '#374151' }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/>
              <polyline points="7 10 12 15 17 10"/>
              <line x1="12" y1="15" x2="12" y2="3"/>
            </svg>
            Export PDF
          </button>
        </div>
      </div>

      {rows.length > 0 && (
        <ReportFilterBar filters={filters} onChange={setFilters} statusOptions={STATUS_OPTIONS} dateFilters={DATE_FILTERS} />
      )}

      {loading ? (
        <div className="p-4">
          <SkeletonRows rows={4} label="Loading qualification status" />
        </div>
      ) : rows.length === 0 ? (
        <div className="flex items-center justify-center py-16 text-sm text-gray-400">
          {archived ? 'No archived qualification records' : 'No qualification records found'}
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="flex items-center justify-center py-16 text-sm text-gray-400">
          No records match the current filters.
        </div>
      ) : (
        <div
          className="bg-white rounded-xl border overflow-hidden"
          style={{ borderColor: '#e5e7eb' }}
        >
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr style={{ background: '#f9fafb', borderBottom: '1px solid #e5e7eb' }}>
                {(isReviewer
                  ? ['Person', 'Status', 'Reviewed by', 'Approved', 'Certificate']
                  : ['Person', 'Technique', 'Status', 'Approved', 'Certificate']
                ).map((h) => (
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
              {filteredRows.map((row, i) => {
                const statusStyle  = STATUS_STYLES[row.status] ?? STATUS_STYLES.IN_PROGRESS

                return (
                  <tr
                    key={i}
                    style={{ borderBottom: '1px solid #f3f4f6' }}
                    className="hover:bg-gray-50"
                  >
                    <td className="px-4 py-3">
                      <div className="font-medium text-gray-900">{row.person.name}</div>
                      <div className="text-xs text-gray-400">{row.person.employeeId}</div>
                      {row.person.department && (
                        <div className="text-xs text-gray-400">{row.person.department}</div>
                      )}
                    </td>
                    {!isReviewer && (
                      <td className="px-4 py-3 text-xs font-medium text-gray-700">
                        {row.technique}
                      </td>
                    )}
                    <td className="px-4 py-3">
                      <span
                        className="px-2 py-0.5 rounded-full text-xs font-semibold"
                        style={statusStyle}
                      >
                        {STATUS_OPTIONS.find((o) => o.value === row.status)?.label ?? row.status}
                      </span>
                    </td>
                    {isReviewer && (
                      <td className="px-4 py-3 text-xs text-gray-700">
                        {row.reviewedBy ?? '—'}
                      </td>
                    )}
                    <td className="px-4 py-3 text-xs text-gray-500">
                      {row.approvedAt ? formatDate(row.approvedAt) : '—'}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono text-gray-500">
                      {row.certNumber ?? '—'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}