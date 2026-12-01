'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import type { ReportScope } from './ReportsHub'
import { TopicAssignmentsTable, type TopicTrainee } from './TopicAssignmentsTable'
import { ReportFilterBar, EMPTY_REPORT_FILTERS, matchesReportFilters, type ReportFilters, type DateFilterConfig } from './ReportFilterBar'
import { orgFilterParams, type OrgFilterValue } from '@/components/shared/OrgFilterBar'
import { SkeletonRows } from '@/components/ui/Skeleton'
import { exportWithJustification } from '@/lib/export-with-justification'

interface Topic { id: string; name: string }

interface Report {
  topicId:     string
  topicName:   string
  trainerName: string
  trainees:    TopicTrainee[]
}

const STATUS_OPTIONS = [
  { value: 'COMPLETED',   label: 'Completed' },
  { value: 'IN_PROGRESS', label: 'In progress' },
  { value: 'NOT_STARTED', label: 'Not started' },
  { value: 'OVERDUE',     label: 'Overdue' },
  { value: 'FAILED',      label: 'Under review' },
]

const DATE_FILTERS: DateFilterConfig[] = [
  { key: 'assigned',  label: 'Assigned' },
  { key: 'due',       label: 'Due' },
  { key: 'completed', label: 'Completed' },
]

export function TopicCompletionReport({ scope, orgFilter }: { scope: ReportScope; orgFilter: OrgFilterValue }) {
  const [topics,   setTopics]   = useState<Topic[]>([])
  const [topicId,  setTopicId]  = useState('')
  const [report,   setReport]   = useState<Report | null>(null)
  const [loading,  setLoading]  = useState(false)
  const [filters,  setFilters]  = useState<ReportFilters>(EMPTY_REPORT_FILTERS)
  const isOrgWide = scope === 'all'

  useEffect(() => {
    async function fetchTopics() {
      const res  = await fetch('/api/reports/topic-completion')
      const data = await res.json()
      setTopics(data.topics ?? [])
    }
    fetchTopics()
  }, [])

  const fetchReport = useCallback(async (id: string) => {
    if (!id) { setReport(null); return }
    setLoading(true)
    const params = new URLSearchParams({ topicId: id, scope, ...orgFilterParams(orgFilter) })
    const res  = await fetch(`/api/reports/topic-completion?${params}`)
    const data = await res.json()
    setReport(data.report ?? null)
    setLoading(false)
  }, [scope, orgFilter])

  useEffect(() => { fetchReport(topicId) }, [topicId, fetchReport])
  useEffect(() => { setFilters(EMPTY_REPORT_FILTERS) }, [topicId])

  function handleExport(format: 'csv' | 'pdf') {
    if (!topicId) return
    const params = new URLSearchParams({ topicId, scope, format, ...orgFilterParams(orgFilter) })
    exportWithJustification(`/api/reports/topic-completion?${params}`, { title: `Export Topic Completion Report — ${format === 'pdf' ? 'PDF' : 'Excel'}` })
  }

  const filteredTrainees = useMemo(() => {
    if (!report) return []
    return report.trainees.filter((t) => matchesReportFilters(filters, {
      name: t.name, employeeId: t.employeeId, status: t.status,
      dateValues: { assigned: t.assignedAt, due: t.dueDate, completed: t.completedAt },
    }))
  }, [report, filters])

  const completedCount = filteredTrainees.filter((t) => t.status === 'COMPLETED').length

  return (
    <div>
      <div className="flex items-center justify-between mb-4 gap-3">
        <div>
          <h2 className="text-sm font-semibold text-gray-700">Topic Completion Report</h2>
          <p className="text-xs text-gray-400 mt-0.5">
            Topic, who assigned it, and the sequential list of trainees assigned to it.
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
          <select
            value={topicId}
            onChange={(e) => setTopicId(e.target.value)}
            className="px-3 py-2 rounded-lg border text-sm outline-none"
            style={{ borderColor: '#e5e7eb' }}
          >
            <option value="">Select a topic</option>
            {topics.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
          <button
            onClick={() => handleExport('csv')}
            disabled={!topicId}
            className="px-4 py-2 rounded-lg text-sm font-medium border flex items-center gap-2 disabled:opacity-40"
            style={{ borderColor: '#e5e7eb', color: '#374151' }}
          >
            Export Excel
          </button>
          <button
            onClick={() => handleExport('pdf')}
            disabled={!topicId}
            className="px-4 py-2 rounded-lg text-sm font-medium border flex items-center gap-2 disabled:opacity-40"
            style={{ borderColor: '#e5e7eb', color: '#374151' }}
          >
            Export PDF
          </button>
        </div>
      </div>

      {!topicId ? (
        <div className="flex flex-col items-center justify-center py-16 gap-2">
          <p className="text-sm text-gray-400">Select a topic to view its completion report</p>
        </div>
      ) : loading ? (
        <div className="p-4">
          <SkeletonRows rows={4} label="Loading report" />
        </div>
      ) : !report ? (
        <div className="flex items-center justify-center py-16 text-sm text-gray-400">
          Topic not found
        </div>
      ) : (
        <div
          className="bg-white rounded-xl border overflow-hidden"
          style={{ borderColor: '#e5e7eb' }}
        >
          <div
            className="flex items-center justify-between px-5 py-4"
            style={{ borderBottom: '1px solid #f3f4f6', background: '#fafafa' }}
          >
            <div>
              <div className="text-sm font-semibold text-gray-900">{report.topicName}</div>
              <div className="text-xs text-gray-500 mt-0.5">Created by: {report.trainerName}</div>
            </div>
            <div className="text-xs text-gray-500">
              {completedCount} / {filteredTrainees.length} completed
            </div>
          </div>

          <div className="px-5 pt-4">
            <ReportFilterBar filters={filters} onChange={setFilters} statusOptions={STATUS_OPTIONS} dateFilters={DATE_FILTERS} />
          </div>

          <TopicAssignmentsTable
            trainees={filteredTrainees}
            emptyMessage={
              report.trainees.length > 0
                ? 'No trainees match the current filters.'
                : isOrgWide
                  ? 'No one has been assigned this topic yet.'
                  : 'No one in this scope has been assigned this topic yet.'
            }
          />
        </div>
      )}
    </div>
  )
}
