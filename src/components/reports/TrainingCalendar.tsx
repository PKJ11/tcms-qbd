'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import type { TrainingCalendarData } from '@/modules/reports'
import { useFeedback } from '@/components/ui/Feedback'
import { SkeletonRows } from '@/components/ui/Skeleton'
import { formatDateTime } from '@/lib/utils'
import { exportWithJustification } from '@/lib/export-with-justification'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

interface AddableTopic { id: string; name: string; sopReference: string | null; alreadyAdded: boolean }
interface OrgUnit       { id: string; name: string }
interface OrgDepartment { id: string; name: string; units: OrgUnit[] }

const CURRENT_YEAR = new Date().getFullYear()
const YEARS = [CURRENT_YEAR - 1, CURRENT_YEAR, CURRENT_YEAR + 1, CURRENT_YEAR + 2]

type CellState = 'empty' | 'planned' | 'due' | 'overdue' | 'completed'

const CELL_STYLES: Record<CellState, { bg: string; border: string; color: string; label: string }> = {
  empty:     { bg: '#fff',    border: '#d1d5db', color: '#fff',    label: 'Not planned' },
  planned:   { bg: '#fff',    border: '#2d6a4f', color: '#2d6a4f', label: 'Planned' },
  due:       { bg: '#fef3c7', border: '#d97706', color: '#b45309', label: 'Due — reminders on' },
  overdue:   { bg: '#fee2e2', border: '#dc2626', color: '#dc2626', label: 'Overdue — not marked completed' },
  completed: { bg: '#166534', border: '#166534', color: '#fff',    label: 'Completed' },
}

// Same rule as the reminders: due from 2 days before the planned month,
// overdue once the month has ended without being marked completed.
function cellState(planned: boolean, completion: unknown, year: number, monthIndex: number): CellState {
  if (!planned) return 'empty'
  if (completion) return 'completed'
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const start = new Date(year, monthIndex, 1); start.setDate(start.getDate() - 2)
  const end   = new Date(year, monthIndex + 1, 0)
  if (today > end) return 'overdue'
  if (today >= start) return 'due'
  return 'planned'
}

export function TrainingCalendar({
  canEdit, defaultDepartmentId = '', defaultUnitId = '', defaultYear,
}: {
  canEdit:              boolean
  defaultDepartmentId?: string   // opens on the viewer's own department/unit
  defaultUnitId?:       string
  defaultYear?:         number   // e.g. from a reminder notification link
}) {
  const { confirm, toast } = useFeedback()
  const [year, setYear] = useState(defaultYear && YEARS.includes(defaultYear) ? defaultYear : CURRENT_YEAR)
  // Clicked planned month → completion dialog
  const [cellMenu, setCellMenu] = useState<{ rowId: string; title: string; monthIndex: number } | null>(null)
  const [importing, setImporting] = useState(false)
  // Every department + unit keeps its own calendar sheet
  const [departments,  setDepartments]  = useState<OrgDepartment[]>([])
  const [departmentId, setDepartmentId] = useState(defaultDepartmentId)
  const [unitId,       setUnitId]       = useState(defaultUnitId)
  const units    = departments.find((d) => d.id === departmentId)?.units ?? []
  const hasScope = !!departmentId && !!unitId
  const scopeParams = useMemo(() => ({ departmentId, unitId }), [departmentId, unitId])

  useEffect(() => {
    fetch('/api/departments')
      .then((res) => res.json())
      .then((json) => setDepartments(json.departments ?? []))
  }, [])
  const [data, setData] = useState<TrainingCalendarData | null>(null)
  const [loading, setLoading] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingText, setEditingText] = useState('')
  const [error, setError] = useState<string | null>(null)
  // Every tick / add / remove writes to the server straight away — this just
  // reflects that back to the user, since there is no explicit Save button.
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle')

  // Topic picker
  const [pickerOpen, setPickerOpen] = useState(false)
  const [addable, setAddable] = useState<AddableTopic[]>([])
  const [addableLoading, setAddableLoading] = useState(false)
  const [pickerSearch, setPickerSearch] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [adding, setAdding] = useState(false)

  const fetchCalendar = useCallback(async () => {
    if (!hasScope) { setData(null); return }
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({ year: String(year), ...scopeParams })
      const res  = await fetch(`/api/reports/training-calendar?${params}`)
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Could not load calendar. Please try again.')
      setData(json.data ?? null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load calendar')
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [year, hasScope, scopeParams])

  useEffect(() => { fetchCalendar() }, [fetchCalendar])

  // A different year or department/unit is a different sheet — clear the
  // "saved" flag and close the topic picker
  useEffect(() => { setSaveState('idle') }, [year, departmentId, unitId])
  useEffect(() => { setPickerOpen(false) }, [departmentId, unitId])

  const fetchAddable = useCallback(async () => {
    if (!hasScope) return
    setAddableLoading(true)
    try {
      const params = new URLSearchParams({ addable: '1', ...scopeParams })
      const res  = await fetch(`/api/reports/training-calendar?${params}`)
      const json = await res.json()
      setAddable(json.topics ?? [])
    } finally {
      setAddableLoading(false)
    }
  }, [hasScope, scopeParams])

  async function post(payload: Record<string, unknown>) {
    setSaveState('saving')
    try {
      const res = await fetch('/api/reports/training-calendar', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(payload),
      })
      if (!res.ok) {
        const json = await res.json().catch(() => ({}))
        throw new Error(json.message ?? 'The request could not be completed. Please try again.')
      }
      const json = await res.json()
      setSaveState('saved')
      return json
    } catch (e) {
      setSaveState('idle')
      throw e
    }
  }

  function openPicker() {
    setPickerOpen(true)
    setSelected(new Set())
    setPickerSearch('')
    fetchAddable()
  }

  const filteredAddable = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase()
    if (!q) return addable
    return addable.filter(
      (t) => t.name.toLowerCase().includes(q) || t.sopReference?.toLowerCase().includes(q)
    )
  }, [addable, pickerSearch])

  const selectableCount = filteredAddable.filter((t) => !t.alreadyAdded).length

  async function addSelectedTopics() {
    if (selected.size === 0) return
    setAdding(true)
    try {
      await post({ action: 'addTopics', topicIds: Array.from(selected), departmentId, unitId })
      setSelected(new Set())
      await Promise.all([fetchCalendar(), fetchAddable()])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add topics')
    } finally {
      setAdding(false)
    }
  }

  function onCellClick(row: TrainingCalendarData['rows'][number], monthIndex: number) {
    if (!canEdit) return
    if (row.months[monthIndex]) setCellMenu({ rowId: row.id, title: row.title, monthIndex })
    else toggleCell(row.id, monthIndex, false)
  }

  async function setCompleted(rowId: string, monthIndex: number, completed: boolean) {
    if (completed === false) {
      const ok = await confirm({
        title:        'Undo completion?',
        message:      'The month goes back to planned and reminders to the trainers start again.',
        confirmLabel: 'Undo completion',
        tone:         'danger',
      })
      if (!ok) return
    }
    setCellMenu(null)
    try {
      await post({ action: 'setCompleted', rowId, year, month: monthIndex + 1, completed })
      toast.success(completed ? 'Marked completed — reminders stopped.' : 'Completion undone.')
      fetchCalendar()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update completion')
    }
  }

  async function importPreviousYear() {
    const ok = await confirm({
      title:        `Import the ${year - 1} schedule into ${year}?`,
      message:      `Every month ticked in ${year - 1} for this department and unit is ticked in ${year} too. Existing ${year} ticks are kept; completion is not copied. You can change the schedule afterwards.`,
      confirmLabel: 'Import',
    })
    if (!ok) return
    setImporting(true)
    try {
      const json = await post({ action: 'importPreviousYear', departmentId, unitId, year })
      toast.success(json.imported > 0
        ? `Imported ${json.imported} planned month(s) from ${year - 1}.`
        : `Nothing to import — no new ticks found in ${year - 1}.`)
      fetchCalendar()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not import the previous year')
    } finally {
      setImporting(false)
    }
  }

  async function toggleCell(rowId: string, monthIndex: number, current: boolean) {
    if (!canEdit || !data) return
    setData({
      ...data,
      rows: data.rows.map((r) =>
        r.id === rowId
          ? { ...r, months: r.months.map((m, i) => (i === monthIndex ? !current : m)) }
          : r
      ),
    })
    try {
      await post({ action: 'setMark', rowId, year, month: monthIndex + 1, checked: !current })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
      fetchCalendar()
    }
  }

  async function saveRename(rowId: string) {
    const title = editingText.trim()
    setEditingId(null)
    if (!title) return
    try {
      await post({ action: 'renameRow', rowId, title })
      fetchCalendar()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not rename training')
    }
  }

  async function deleteRow(rowId: string) {
    const ok = await confirm({
      title:        'Remove this training from the calendar?',
      message:      'Its ticks for every year will be cleared.',
      confirmLabel: 'Remove',
      tone:         'danger',
    })
    if (!ok) return
    try {
      await post({ action: 'deleteRow', rowId })
      fetchCalendar()
      toast.success('Training removed from the calendar.')
      if (pickerOpen) fetchAddable()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not remove training')
    }
  }

  function handleExport(format: 'csv' | 'pdf') {
    if (!hasScope) return
    const params = new URLSearchParams({ year: String(year), format, ...scopeParams })
    exportWithJustification(`/api/reports/training-calendar?${params}`, { title: `Export Training Calendar — ${format === 'pdf' ? 'PDF' : 'Excel'}` })
  }

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-sm font-semibold text-gray-700">Training Calendar</h2>
          <p className="text-xs text-gray-400 mt-0.5">
            Department and unit wise yearly training plan — each department + unit has its own sheet. {canEdit
              ? 'Add trainings from the Topics list, then tick a month when each is planned to be given. Click a ticked month to mark it completed. Every change saves automatically — there is no Save button.'
              : 'View only — a Trainer maintains the ticks.'} Format QbD/QA/F/007-03
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => handleExport('csv')}
            disabled={!hasScope}
            className="px-4 py-2 rounded-lg text-sm font-medium border flex items-center gap-2 disabled:opacity-40"
            style={{ borderColor: '#e5e7eb', color: '#374151' }}
          >
            Export Excel
          </button>
          <button
            onClick={() => handleExport('pdf')}
            disabled={!hasScope}
            className="px-4 py-2 rounded-lg text-sm font-medium border flex items-center gap-2 disabled:opacity-40"
            style={{ borderColor: '#e5e7eb', color: '#374151' }}
          >
            Export PDF
          </button>
        </div>
      </div>

      {/* Department → Unit → Year */}
      <div className="bg-white rounded-xl border p-4 mb-4 flex items-center gap-3 flex-wrap" style={{ borderColor: '#e5e7eb' }}>
        <select
          value={departmentId}
          onChange={(e) => { setDepartmentId(e.target.value); setUnitId('') }}
          aria-label="Department"
          className="px-3 py-2 rounded-lg border text-sm outline-none"
          style={{ borderColor: '#e5e7eb' }}
        >
          <option value="">Select department</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </select>
        <select
          value={unitId}
          onChange={(e) => setUnitId(e.target.value)}
          disabled={!departmentId}
          aria-label="Unit"
          className="px-3 py-2 rounded-lg border text-sm outline-none disabled:opacity-40"
          style={{ borderColor: '#e5e7eb' }}
        >
          <option value="">Select unit</option>
          {units.map((u) => (
            <option key={u.id} value={u.id}>{u.name}</option>
          ))}
        </select>
        <select
          value={year}
          onChange={(e) => setYear(Number(e.target.value))}
          className="px-3 py-2 rounded-lg border text-sm outline-none"
          style={{ borderColor: '#e5e7eb' }}
        >
          {YEARS.map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>

        {canEdit && hasScope && (
          <button
            type="button"
            onClick={importPreviousYear}
            disabled={importing}
            className="px-4 py-2 rounded-lg text-sm font-medium border ml-auto disabled:opacity-40"
            style={{ borderColor: '#e5e7eb', color: '#2d6a4f' }}
            title={`Copy the ${year - 1} ticks of this department and unit into ${year}`}
          >
            {importing ? 'Importing…' : `Import ${year - 1} schedule`}
          </button>
        )}
        {canEdit && hasScope && (
          <button
            type="button"
            onClick={() => (pickerOpen ? setPickerOpen(false) : openPicker())}
            className="px-4 py-2 rounded-lg text-sm font-medium text-white"
            style={{ background: '#2d6a4f' }}
          >
            {pickerOpen ? 'Close topic picker' : '+ Add topics'}
          </button>
        )}
      </div>

      {error && (
        <div className="mb-3 px-4 py-2 rounded-lg text-sm" style={{ background: '#fef2f2', color: '#dc2626' }}>
          {error}
        </div>
      )}

      {/* Topic picker panel */}
      {canEdit && hasScope && pickerOpen && (
        <div className="bg-white rounded-xl border mb-4" style={{ borderColor: '#e5e7eb' }}>
          <div className="px-4 py-3 flex items-center gap-3" style={{ borderBottom: '1px solid #f3f4f6' }}>
            <div className="flex-1">
              <h3 className="text-sm font-semibold text-gray-700">Add trainings from the Topics list</h3>
              <p className="text-xs text-gray-400 mt-0.5">
                Every Active and Pending topic, for {data?.department.name ?? 'this department'} · {data?.unit.name ?? 'this unit'}. Tick as many as you like, then add them all in one go.
              </p>
            </div>
            <button
              type="button"
              onClick={addSelectedTopics}
              disabled={selected.size === 0 || adding}
              className="px-4 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-40"
              style={{ background: '#2d6a4f' }}
            >
              {adding ? 'Adding…' : selected.size ? `Add ${selected.size} selected` : 'Add selected'}
            </button>
          </div>

          <div className="px-4 py-3 flex items-center gap-3" style={{ borderBottom: '1px solid #f3f4f6' }}>
            <input
              value={pickerSearch}
              onChange={(e) => setPickerSearch(e.target.value)}
              placeholder="Search topics…"
              className="flex-1 px-3 py-2 rounded-lg border text-sm outline-none"
              style={{ borderColor: '#e5e7eb' }}
            />
            <button
              type="button"
              onClick={() =>
                setSelected(new Set(filteredAddable.filter((t) => !t.alreadyAdded).map((t) => t.id)))
              }
              disabled={selectableCount === 0}
              className="text-xs font-medium disabled:opacity-40"
              style={{ color: '#2d6a4f' }}
            >
              Select all ({selectableCount})
            </button>
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              disabled={selected.size === 0}
              className="text-xs font-medium text-gray-500 disabled:opacity-40"
            >
              Clear
            </button>
          </div>

          <div className="max-h-72 overflow-y-auto">
            {addableLoading ? (
              <div className="px-4 py-8 text-center text-sm text-gray-400">Loading topics…</div>
            ) : filteredAddable.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-gray-400">
                {addable.length === 0 ? 'No active topics found.' : 'No topics match your search.'}
              </div>
            ) : (
              filteredAddable.map((t) => {
                const checked = t.alreadyAdded || selected.has(t.id)
                return (
                  <label
                    key={t.id}
                    className={`flex items-center gap-3 px-4 py-2.5 text-sm ${t.alreadyAdded ? 'opacity-50' : 'hover:bg-gray-50 cursor-pointer'}`}
                    style={{ borderBottom: '1px solid #f7f7f8' }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={t.alreadyAdded}
                      onChange={(e) => {
                        setSelected((prev) => {
                          const next = new Set(prev)
                          if (e.target.checked) next.add(t.id)
                          else next.delete(t.id)
                          return next
                        })
                      }}
                    />
                    <span className="flex-1 text-gray-900">
                      {t.name}
                      {t.sopReference && <span className="text-gray-400"> — {t.sopReference}</span>}
                    </span>
                    {t.alreadyAdded && (
                      <span className="text-xs font-medium" style={{ color: '#166534' }}>Already added</span>
                    )}
                  </label>
                )
              })
            )}
          </div>
        </div>
      )}

      {!hasScope ? (
        <div className="bg-white rounded-xl border px-5 py-12 text-center text-sm text-gray-400" style={{ borderColor: '#e5e7eb' }}>
          Select a department and unit to see its training calendar.
        </div>
      ) : loading ? (
        <div className="p-4">
          <SkeletonRows rows={4} label="Loading calendar" />
        </div>
      ) : data ? (
        <div className="bg-white rounded-xl border overflow-x-auto" style={{ borderColor: '#e5e7eb' }}>
          <div className="px-5 py-3 text-sm flex items-center gap-2" style={{ borderBottom: '1px solid #e5e7eb', background: '#f9fafb' }}>
            <span className="text-gray-400">Department: </span>
            <span className="font-semibold text-gray-900">{data.department.name}</span>
            <span className="text-gray-300 mx-1">·</span>
            <span className="text-gray-400">Unit: </span>
            <span className="font-semibold text-gray-900">{data.unit.name}</span>
            <span className="text-gray-300 mx-1">·</span>
            <span className="text-gray-400">Year: </span>
            <span className="font-semibold text-gray-900">{data.year}</span>

            {canEdit && (
              <span className="ml-auto flex items-center gap-1.5 text-xs font-medium">
                {saveState === 'saving' ? (
                  <span className="text-gray-400">Saving…</span>
                ) : saveState === 'saved' ? (
                  <span className="flex items-center gap-1" style={{ color: '#166534' }}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    All changes saved
                  </span>
                ) : (
                  <span className="text-gray-300">Changes save automatically</span>
                )}
              </span>
            )}
          </div>

          <table className="w-full text-sm border-collapse">
            <thead>
              <tr style={{ background: '#f9fafb', borderBottom: '1px solid #e5e7eb' }}>
                <th className="px-3 py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide" style={{ width: 48 }}>Sr.</th>
                <th className="text-left px-3 py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide" style={{ minWidth: 220 }}>Topic of Training</th>
                {MONTHS.map((m) => (
                  <th key={m} className="px-2 py-2 text-xs font-semibold text-gray-500" style={{ width: 44 }}>{m}</th>
                ))}
                {canEdit && <th style={{ width: 44 }} />}
              </tr>
            </thead>
            <tbody>
              {data.rows.length === 0 ? (
                <tr>
                  <td colSpan={canEdit ? 15 : 14} className="px-3 py-10 text-center text-sm text-gray-400">
                    No trainings yet.{canEdit ? ' Use “+ Add topics” above to add them.' : ''}
                  </td>
                </tr>
              ) : (
                data.rows.map((row, idx) => (
                  <tr key={row.id} style={{ borderBottom: '1px solid #f3f4f6' }}>
                    <td className="px-3 py-2 text-xs text-gray-400 text-center">{idx + 1}</td>
                    <td className="px-3 py-2 text-xs font-medium text-gray-900">
                      {canEdit && !row.isTopic && editingId === row.id ? (
                        <input
                          autoFocus
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                          onBlur={() => saveRename(row.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') saveRename(row.id)
                            if (e.key === 'Escape') setEditingId(null)
                          }}
                          className="w-full px-2 py-1 rounded border text-xs outline-none"
                          style={{ borderColor: '#d1d5db' }}
                        />
                      ) : (
                        <span
                          className={canEdit && !row.isTopic ? 'cursor-text hover:underline' : ''}
                          onClick={() => {
                            if (!canEdit || row.isTopic) return
                            setEditingId(row.id)
                            setEditingText(row.title)
                          }}
                        >
                          {row.title}
                        </span>
                      )}
                      {!row.isTopic && (
                        <span
                          className="ml-2 px-1.5 py-0.5 rounded text-[10px] font-semibold align-middle"
                          style={{ background: '#eff6ff', color: '#1d4ed8' }}
                        >
                          Manual
                        </span>
                      )}
                    </td>
                    {row.months.map((on, mi) => {
                      const st  = cellState(on, row.completions[mi], data.year, mi)
                      const sty = CELL_STYLES[st]
                      const done = row.completions[mi]
                      return (
                        <td key={mi} className="px-2 py-2 text-center">
                          <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() => onCellClick(row, mi)}
                            aria-label={`${MONTHS[mi]}: ${sty.label}`}
                            title={done
                              ? `Completed by ${done.by} on ${formatDateTime(done.at)}`
                              : on ? `${sty.label}${canEdit ? ' — click to mark completed' : ''}` : (canEdit ? 'Click to plan this month' : '')}
                            className="w-6 h-6 rounded border flex items-center justify-center mx-auto disabled:cursor-default"
                            style={{ borderColor: sty.border, background: sty.bg, color: sty.color }}
                          >
                            {st === 'completed' ? (
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                                <polyline points="17 6 8 15 4 11" /><polyline points="22 8 13 17 11.5 15.5" />
                              </svg>
                            ) : on ? (
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            ) : null}
                          </button>
                        </td>
                      )
                    })}
                    {canEdit && (
                      <td className="px-2 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => deleteRow(row.id)}
                          aria-label="Remove training"
                          className="text-gray-300 hover:text-red-500"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <polyline points="3 6 5 6 21 6" />
                            <path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" />
                          </svg>
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>

          {/* Legend */}
          <div className="px-5 py-3 flex flex-wrap items-center gap-4 text-xs text-gray-500" style={{ borderTop: '1px solid #f3f4f6' }}>
            {(['planned', 'due', 'overdue', 'completed'] as const).map((k) => (
              <span key={k} className="flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded border inline-block" style={{ borderColor: CELL_STYLES[k].border, background: CELL_STYLES[k].bg }} />
                {CELL_STYLES[k].label}
              </span>
            ))}
            <span className="text-gray-400">
              Reminders go to this department + unit&apos;s Trainers at 10:00 and 16:00 from 2 days before the planned month until marked completed.
            </span>
          </div>
        </div>
      ) : null}

      {/* Planned month → mark completed / remove / undo */}
      {cellMenu && data && (() => {
        const row  = data.rows.find((r) => r.id === cellMenu.rowId)
        const done = row?.completions[cellMenu.monthIndex] ?? null
        return (
          <div
            role="dialog" aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center px-4"
            style={{ background: 'rgba(0,0,0,0.4)' }}
            onClick={(e) => { if (e.target === e.currentTarget) setCellMenu(null) }}
          >
            <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl p-6" style={{ border: '1px solid #e5e7eb' }}>
              <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">
                {MONTHS[cellMenu.monthIndex]} {data.year} · {data.department.name} · {data.unit.name}
              </p>
              <h3 className="text-base font-semibold text-gray-900 mt-1">{cellMenu.title}</h3>

              {done ? (
                <>
                  <p className="text-sm mt-3 px-3 py-2 rounded-lg" style={{ background: '#f0fdf4', color: '#166534' }}>
                    ✓ Completed by {done.by} on {formatDateTime(done.at)}
                  </p>
                  <div className="flex justify-end gap-2 mt-5">
                    <button onClick={() => setCellMenu(null)} className="px-4 py-2 rounded-lg text-sm border font-medium" style={{ borderColor: '#e5e7eb', color: '#374151' }}>
                      Close
                    </button>
                    <button onClick={() => setCompleted(cellMenu.rowId, cellMenu.monthIndex, false)} className="px-4 py-2 rounded-lg text-sm border font-medium" style={{ borderColor: '#fecaca', color: '#dc2626' }}>
                      Undo completion
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-sm text-gray-600 mt-3">Has this training been completed?</p>
                  <p className="text-xs text-gray-400 mt-1">Marking it completed stops the reminders to the trainers.</p>
                  <div className="flex flex-wrap justify-end gap-2 mt-5">
                    <button
                      onClick={() => { const c = cellMenu; setCellMenu(null); toggleCell(c.rowId, c.monthIndex, true) }}
                      className="px-4 py-2 rounded-lg text-sm border font-medium mr-auto"
                      style={{ borderColor: '#e5e7eb', color: '#6b7280' }}
                    >
                      Remove tick
                    </button>
                    <button onClick={() => setCellMenu(null)} className="px-4 py-2 rounded-lg text-sm border font-medium" style={{ borderColor: '#e5e7eb', color: '#374151' }}>
                      Not yet
                    </button>
                    <button onClick={() => setCompleted(cellMenu.rowId, cellMenu.monthIndex, true)} className="px-4 py-2 rounded-lg text-sm font-semibold text-white" style={{ background: '#166534' }}>
                      Yes, completed
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )
      })()}
    </div>
  )
}
