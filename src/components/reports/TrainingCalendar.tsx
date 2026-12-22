'use client'

import { Fragment, useState, useEffect, useCallback, useMemo } from 'react'
import type { CalendarView, MonthlyReport } from '@/modules/training-calendar/service'
import { useFeedback } from '@/components/ui/Feedback'
import { SkeletonRows } from '@/components/ui/Skeleton'
import { formatDate, formatDateTime } from '@/lib/utils'
import { exportWithJustification } from '@/lib/export-with-justification'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December']
const CURRENT_YEAR = new Date().getFullYear()
const YEARS = [CURRENT_YEAR - 2, CURRENT_YEAR - 1, CURRENT_YEAR, CURRENT_YEAR + 1]
const GREEN = '#2d6a4f'

interface UnitOpt   { code: string; name: string; departments: { id: string; name: string }[] }
interface PersonOpt { id: string; name: string; employeeId: string; designation: string; unitCode: string; unitName: string }
interface AddableTopic { id: string; name: string; sopReference: string | null; onCalendarFor: string[] }
type Item = CalendarView['items'][number]

const STATUS_STYLE: Record<string, { bg: string; color: string; label: string }> = {
  DRAFT:      { bg: '#f3f4f6', color: '#374151', label: 'Draft' },
  IN_REVIEW:  { bg: '#eff6ff', color: '#1d4ed8', label: 'In review' },
  RETURNED:   { bg: '#fef3c7', color: '#92400e', label: 'Returned for correction' },
  APPROVED:   { bg: '#f0fdf4', color: '#166534', label: 'Approved — in force' },
  SUPERSEDED: { bg: '#f3f4f6', color: '#6b7280', label: 'Superseded' },
}

const ASSIGN_STATUS: Record<string, { label: string; color: string }> = {
  NOT_ASSIGNED: { label: 'Not assigned', color: '#9ca3af' },
  NOT_STARTED:  { label: 'Not started',  color: '#6b7280' },
  IN_PROGRESS:  { label: 'In progress',  color: '#1d4ed8' },
  COMPLETED:    { label: 'Completed',    color: '#166534' },
  OVERDUE:      { label: 'Overdue',      color: '#dc2626' },
  FAILED:       { label: 'Under review', color: '#b45309' },
}

type CellState = 'planned' | 'due' | 'overdue' | 'assigned' | 'completed'
const CELL: Record<CellState, { bg: string; border: string; color: string; label: string }> = {
  planned:   { bg: '#fff',    border: GREEN,     color: GREEN,     label: 'Planned' },
  due:       { bg: '#fef3c7', border: '#d97706', color: '#b45309', label: 'Due — reminders on' },
  overdue:   { bg: '#fee2e2', border: '#dc2626', color: '#dc2626', label: 'Overdue — not marked completed' },
  assigned:  { bg: '#dbeafe', border: '#1d4ed8', color: '#1d4ed8', label: 'Assigned' },
  completed: { bg: '#166534', border: '#166534', color: '#fff',    label: 'Completed' },
}

function cellState(item: Item, month: number, year: number, approved: boolean): CellState {
  const slot = item.slots[month]
  if (slot?.completedAt) return 'completed'
  if (!approved) return 'planned'
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const start = new Date(year, month - 1, 1); start.setDate(start.getDate() - 2)
  const end   = new Date(year, month, 0)
  if (today > end) return 'overdue'
  if (slot && slot.assigned > 0) return 'assigned'
  if (today >= start) return 'due'
  return 'planned'
}

const btn     = 'px-4 py-2 rounded-lg text-sm font-medium border disabled:opacity-40'
const btnMain = 'px-4 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-40'
const input   = 'px-3 py-2 rounded-lg border text-sm outline-none'

async function api(payload: Record<string, unknown>) {
  const res = await fetch('/api/training-calendar', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.message ?? 'The request could not be completed. Please try again.')
  return json
}

function Modal({ title, subtitle, onClose, children, wide }: {
  title: string; subtitle?: string; onClose: () => void; children: React.ReactNode; wide?: boolean
}) {
  return (
    <div
      role="dialog" aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center px-4"
      style={{ background: 'rgba(0,0,0,0.4)' }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className={`w-full ${wide ? 'max-w-2xl' : 'max-w-md'} bg-white rounded-2xl shadow-xl p-6 max-h-[90vh] overflow-y-auto`} style={{ border: '1px solid #e5e7eb' }}>
        {subtitle && <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">{subtitle}</p>}
        <h3 className="text-base font-semibold text-gray-900 mt-1 mb-3">{title}</h3>
        {children}
      </div>
    </div>
  )
}

// Searchable single pick from a list of people
function PersonPicker({ people, value, onChange, placeholder }: {
  people: PersonOpt[]; value: string; onChange: (id: string) => void; placeholder: string
}) {
  const [q, setQ] = useState('')
  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return s ? people.filter((p) => p.name.toLowerCase().includes(s) || p.employeeId.toLowerCase().includes(s)) : people
  }, [people, q])
  return (
    <div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} className={`${input} w-full mb-2`} style={{ borderColor: '#e5e7eb' }} />
      <div className="max-h-56 overflow-y-auto border rounded-lg" style={{ borderColor: '#e5e7eb' }}>
        {list.length === 0 && <p className="text-sm text-gray-400 px-3 py-4 text-center">No QA Trainer found.</p>}
        {list.map((p) => (
          <label key={p.id} className="flex items-center gap-2 px-3 py-2 text-sm cursor-pointer hover:bg-gray-50" style={{ borderBottom: '1px solid #f3f4f6' }}>
            <input type="radio" checked={value === p.id} onChange={() => onChange(p.id)} />
            <span className="flex-1">
              <span className="text-gray-900">{p.name}</span>
              <span className="text-xs text-gray-400"> · {p.employeeId} · {p.unitName}</span>
            </span>
          </label>
        ))}
      </div>
    </div>
  )
}

export function TrainingCalendar({ defaultUnitCode = '', defaultYear }: {
  defaultUnitCode?: string
  defaultYear?:     number
}) {
  const { confirm, toast } = useFeedback()
  const [tab, setTab] = useState<'calendar' | 'report'>('calendar')
  const [units, setUnits]         = useState<UnitOpt[]>([])
  const [reviewers, setReviewers] = useState<PersonOpt[]>([])
  const [unitCode, setUnitCode]   = useState(defaultUnitCode)
  const [year, setYear]           = useState(defaultYear && defaultYear >= 2000 ? defaultYear : CURRENT_YEAR)
  const [versionId, setVersionId] = useState<string>('')
  const years = useMemo(() => (YEARS.includes(year) ? YEARS : [...YEARS, year].sort()), [year])

  const [view, setView]       = useState<CalendarView | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)
  const [busy, setBusy]       = useState(false)

  // Dialogs
  const [createOpen, setCreateOpen]   = useState(false)
  const [copyPrev, setCopyPrev]       = useState(false)
  const [submitOpen, setSubmitOpen]   = useState(false)
  const [reviewerId, setReviewerId]   = useState('')
  const [returnOpen, setReturnOpen]   = useState(false)
  const [returnText, setReturnText]   = useState('')
  const [approveOpen, setApproveOpen] = useState(false)
  const [ownerOpts, setOwnerOpts]     = useState<{ trainers: PersonOpt[]; required: number } | null>(null)
  const [ownerIds, setOwnerIds]       = useState<string[]>([])
  const [cellMenu, setCellMenu]       = useState<{ item: Item; month: number } | null>(null)

  // Topic picker
  const [pickerOpen, setPickerOpen]   = useState(false)
  const [addable, setAddable]         = useState<AddableTopic[]>([])
  const [pickerSearch, setPickerSearch] = useState('')
  const [pickerDept, setPickerDept]   = useState('')   // '' = all departments
  const [selected, setSelected]       = useState<Set<string>>(new Set())

  useEffect(() => {
    fetch('/api/training-calendar?meta=1')
      .then((r) => r.json())
      .then((j) => {
        setUnits(j.units ?? [])
        setReviewers(j.reviewers ?? [])
        setUnitCode((u) => u || j.myUnitCode || (j.units?.[0]?.code ?? ''))
      })
  }, [])

  const unit = units.find((u) => u.code === unitCode)

  const load = useCallback(async () => {
    if (!unitCode) return
    setLoading(true)
    setError(null)
    try {
      const p = new URLSearchParams({ unit: unitCode, year: String(year), ...(versionId && { versionId }) })
      const res  = await fetch(`/api/training-calendar?${p}`)
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Could not load the calendar.')
      setView(json.view)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the calendar.')
      setView(null)
    } finally {
      setLoading(false)
    }
  }, [unitCode, year, versionId])

  useEffect(() => { load() }, [load])
  useEffect(() => { setVersionId(''); setPickerOpen(false) }, [unitCode, year])

  async function run(fn: () => Promise<unknown>, ok?: string) {
    setBusy(true)
    setError(null)
    try {
      await fn()
      if (ok) toast.success(ok)
      await load()
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed')
      return false
    } finally {
      setBusy(false)
    }
  }

  const sel   = view?.selected ?? null
  const perms = view?.permissions
  const isApprovedView = sel?.status === 'APPROVED' || sel?.status === 'SUPERSEDED'

  // ── Actions ──
  async function doCreate() {
    const ok = await run(() => api({ action: 'create', unit: unitCode, year, copyPreviousYear: copyPrev }), 'Calendar created.')
    if (ok) setCreateOpen(false)
  }
  async function doRevise() {
    const yes = await confirm({
      title: 'Start a new revision?',
      message: `A new version is created from the approved one. The approved version stays in force until the new version is reviewed and approved.`,
      confirmLabel: 'Start revision',
    })
    if (yes) { setVersionId(''); await run(() => api({ action: 'revise', unit: unitCode, year }), 'Revision started.') }
  }
  async function doDiscard() {
    if (!sel) return
    const yes = await confirm({
      title: `Discard version ${sel.version}?`,
      message: 'This version and its trainings are deleted. This cannot be undone.',
      confirmLabel: 'Discard', tone: 'danger',
    })
    if (yes) { setVersionId(''); await run(() => api({ action: 'discard', calendarId: sel.id }), 'Version discarded.') }
  }
  async function doSubmit() {
    if (!sel || !reviewerId) return
    const ok = await run(() => api({ action: 'submit', calendarId: sel.id, reviewerId }), 'Sent for review.')
    if (ok) setSubmitOpen(false)
  }
  async function doReturn() {
    if (!sel || !returnText.trim()) return
    const ok = await run(() => api({ action: 'return', calendarId: sel.id, comment: returnText }), 'Returned to the creator.')
    if (ok) { setReturnOpen(false); setReturnText('') }
  }
  async function openApprove() {
    setApproveOpen(true)
    setOwnerOpts(null)
    const res = await fetch(`/api/training-calendar?unit=${encodeURIComponent(unitCode)}&year=${year}&owners=1`)
    const j = await res.json()
    setOwnerOpts({ trainers: j.trainers ?? [], required: j.required ?? 2 })
    // Start from the owners of the version in force
    const current = view?.versions.find((v) => v.id === view.approvedId)?.owners.map((o) => o.id) ?? []
    setOwnerIds(current.filter((id) => (j.trainers ?? []).some((t: PersonOpt) => t.id === id)))
  }
  async function doApprove() {
    if (!sel) return
    const ok = await run(() => api({ action: 'approve', calendarId: sel.id, ownerIds }), `Version ${sel.version} approved.`)
    if (ok) setApproveOpen(false)
  }

  async function toggleMonth(item: Item, month: number) {
    if (!perms?.canEdit) return
    const months = item.months.includes(month) ? item.months.filter((m) => m !== month) : [...item.months, month]
    setView((v) => v && ({ ...v, items: v.items.map((i) => (i.id === item.id ? { ...i, months } : i)) }))
    try { await api({ action: 'updateItem', itemId: item.id, months }) }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not save'); load() }
  }
  async function changeDept(item: Item, departmentId: string) {
    await run(() => api({ action: 'updateItem', itemId: item.id, departmentId: departmentId || null }))
  }
  async function removeItem(item: Item) {
    const yes = await confirm({ title: `Remove "${item.topicName}"?`, message: `From ${item.department} on this version.`, confirmLabel: 'Remove', tone: 'danger' })
    if (yes) await run(() => api({ action: 'removeItem', itemId: item.id }))
  }

  async function openPicker() {
    if (!sel) return
    setPickerOpen(true); setSelected(new Set()); setPickerSearch(''); setPickerDept('')
    const res = await fetch(`/api/training-calendar?unit=${encodeURIComponent(unitCode)}&year=${year}&addable=${sel.id}`)
    const j = await res.json()
    setAddable(j.topics ?? [])
  }
  const deptKey = pickerDept || 'ALL'
  const filteredAddable = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase()
    return q ? addable.filter((t) => t.name.toLowerCase().includes(q) || t.sopReference?.toLowerCase().includes(q)) : addable
  }, [addable, pickerSearch])
  async function addSelected() {
    if (!sel || selected.size === 0) return
    const ok = await run(() => api({ action: 'addItems', calendarId: sel.id, topicIds: [...selected], departmentId: pickerDept || null }), 'Trainings added — now tick the months.')
    if (ok) setPickerOpen(false)
  }

  function exportCal(format: 'csv' | 'pdf') {
    if (!sel) return
    const p = new URLSearchParams({ unit: unitCode, year: String(year), versionId: sel.id, format })
    exportWithJustification(`/api/training-calendar?${p}`, { title: `Export Training Calendar — ${format === 'pdf' ? 'PDF' : 'Excel'}` })
  }

  // ── Render ──
  return (
    <div>
      <div className="flex items-center justify-between mb-4 gap-4 flex-wrap">
        <div>
          <h2 className="text-sm font-semibold text-gray-700">Training Calendar</h2>
          <p className="text-xs text-gray-400 mt-0.5 max-w-3xl">
            Unit-wise yearly training plan covering all departments of the unit. A QA Trainer of the unit prepares it,
            a QA Trainer reviews and approves it, and the 2 QA Trainers named at approval get the reminders and assign
            the scheduled trainings. An approved version is locked — changes go through a new revision. Format QbD/QA/F/007-03
          </p>
        </div>
        <div className="flex rounded-lg border overflow-hidden" style={{ borderColor: '#e5e7eb' }}>
          {(['calendar', 'report'] as const).map((t) => (
            <button
              key={t} onClick={() => setTab(t)}
              className="px-4 py-2 text-sm font-medium"
              style={{ background: tab === t ? GREEN : '#fff', color: tab === t ? '#fff' : '#374151' }}
            >
              {t === 'calendar' ? 'Calendar' : 'Monthly report'}
            </button>
          ))}
        </div>
      </div>

      {tab === 'report' ? (
        <MonthlyReportView units={units} defaultUnitCode={unitCode} defaultYear={year} />
      ) : (
        <>
          {/* Unit · Year · Version */}
          <div className="bg-white rounded-xl border p-4 mb-4 flex items-center gap-3 flex-wrap" style={{ borderColor: '#e5e7eb' }}>
            <select value={unitCode} onChange={(e) => setUnitCode(e.target.value)} aria-label="Unit" className={input} style={{ borderColor: '#e5e7eb' }}>
              {units.length === 0 && <option value="">Loading units…</option>}
              {units.map((u) => <option key={u.code} value={u.code}>{u.name}</option>)}
            </select>
            <select value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Year" className={input} style={{ borderColor: '#e5e7eb' }}>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
            {view && view.versions.length > 0 && (
              <select value={sel?.id ?? ''} onChange={(e) => setVersionId(e.target.value)} aria-label="Version" className={input} style={{ borderColor: '#e5e7eb' }}>
                {view.versions.map((v) => (
                  <option key={v.id} value={v.id}>Version {v.version} — {STATUS_STYLE[v.status]?.label ?? v.status}</option>
                ))}
              </select>
            )}

            <div className="ml-auto flex items-center gap-2 flex-wrap">
              {perms?.canCreate && (
                <button onClick={() => { setCopyPrev(false); setCreateOpen(true) }} disabled={busy} className={btnMain} style={{ background: GREEN }}>
                  + Create {year} calendar
                </button>
              )}
              {perms?.canRevise && (
                <button onClick={doRevise} disabled={busy} className={btn} style={{ borderColor: '#e5e7eb', color: GREEN }}>
                  Start revision
                </button>
              )}
              {sel && (
                <>
                  <button onClick={() => exportCal('csv')} className={btn} style={{ borderColor: '#e5e7eb', color: '#374151' }}>Export Excel</button>
                  <button onClick={() => exportCal('pdf')} className={btn} style={{ borderColor: '#e5e7eb', color: '#374151' }}>Export PDF</button>
                </>
              )}
            </div>
          </div>

          {error && (
            <div className="mb-3 px-4 py-2 rounded-lg text-sm" style={{ background: '#fef2f2', color: '#dc2626' }}>{error}</div>
          )}

          {loading && !view ? (
            <div className="p-4"><SkeletonRows rows={4} label="Loading calendar" /></div>
          ) : !view ? null : !sel ? (
            <div className="bg-white rounded-xl border px-5 py-12 text-center text-sm text-gray-400" style={{ borderColor: '#e5e7eb' }}>
              No Training Calendar for {view.unit.name} in {view.year} yet.
              {perms?.canCreate
                ? ' Use “Create calendar” above to prepare it.'
                : ' A QA Trainer of this unit prepares it.'}
            </div>
          ) : (
            <>
              {/* Version status */}
              <div className="bg-white rounded-xl border p-4 mb-4 text-sm" style={{ borderColor: '#e5e7eb' }}>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-gray-900">{view.unit.name} · {view.year} · Version {sel.version}</span>
                  <span className="px-2 py-0.5 rounded-full text-xs font-semibold" style={{ background: STATUS_STYLE[sel.status].bg, color: STATUS_STYLE[sel.status].color }}>
                    {STATUS_STYLE[sel.status].label}
                  </span>
                  {sel.status !== 'APPROVED' && view.approvedId && sel.id !== view.approvedId && (
                    <button onClick={() => setVersionId(view.approvedId!)} className="text-xs font-medium underline" style={{ color: GREEN }}>
                      View the version in force
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2 mt-3 text-xs text-gray-500">
                  <div>Prepared by <span className="text-gray-900 font-medium">{sel.createdBy.name}</span>{sel.submittedAt && <> · submitted {formatDateTime(sel.submittedAt)}</>}</div>
                  <div>Reviewer <span className="text-gray-900 font-medium">{sel.reviewer?.name ?? '—'}</span>{sel.approvedAt && <> · approved {formatDateTime(sel.approvedAt)}</>}</div>
                  <div>Reminders &amp; assigning <span className="text-gray-900 font-medium">{sel.owners.map((o) => o.name).join(', ') || '—'}</span></div>
                </div>
                {sel.status === 'RETURNED' && sel.returnComment && (
                  <div className="mt-3 px-3 py-2 rounded-lg text-sm" style={{ background: '#fffbeb', color: '#92400e' }}>
                    <span className="font-semibold">Returned for correction{sel.returnedAt ? ` on ${formatDateTime(sel.returnedAt)}` : ''}:</span> {sel.returnComment}
                  </div>
                )}
                {sel.status === 'IN_REVIEW' && perms?.canReview && (
                  <p className="mt-3 text-xs text-gray-500">You are the reviewer: correct the calendar directly below, return it with comments, or approve it.</p>
                )}

                {(perms?.canEdit || perms?.canSubmit || perms?.canReview || perms?.canDiscard) && (
                  <div className="flex items-center gap-2 flex-wrap mt-4">
                    {perms?.canEdit && (
                      <button onClick={() => (pickerOpen ? setPickerOpen(false) : openPicker())} className={btnMain} style={{ background: GREEN }}>
                        {pickerOpen ? 'Close topic picker' : '+ Add trainings'}
                      </button>
                    )}
                    {perms?.canSubmit && (
                      <button onClick={() => { setReviewerId(sel.reviewer?.id ?? ''); setSubmitOpen(true) }} disabled={busy} className={btn} style={{ borderColor: GREEN, color: GREEN }}>
                        {sel.status === 'RETURNED' ? 'Resubmit for review' : 'Submit for review'}
                      </button>
                    )}
                    {perms?.canReview && (
                      <>
                        <button onClick={() => setReturnOpen(true)} disabled={busy} className={btn} style={{ borderColor: '#fde68a', color: '#92400e' }}>
                          Return for correction
                        </button>
                        <button onClick={openApprove} disabled={busy} className={btnMain} style={{ background: '#166534' }}>
                          Approve
                        </button>
                      </>
                    )}
                    {perms?.canDiscard && (
                      <button onClick={doDiscard} disabled={busy} className={`${btn} ml-auto`} style={{ borderColor: '#fecaca', color: '#dc2626' }}>
                        Discard version
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Topic picker */}
              {perms?.canEdit && pickerOpen && unit && (
                <div className="bg-white rounded-xl border mb-4" style={{ borderColor: '#e5e7eb' }}>
                  <div className="px-4 py-3 flex items-center gap-3 flex-wrap" style={{ borderBottom: '1px solid #f3f4f6' }}>
                    <div className="flex-1 min-w-[200px]">
                      <h3 className="text-sm font-semibold text-gray-700">Add trainings from the Topics list</h3>
                      <p className="text-xs text-gray-400 mt-0.5">Pick the department they are for (or all departments of {unit.name}), tick topics, then add them.</p>
                    </div>
                    <select value={pickerDept} onChange={(e) => setPickerDept(e.target.value)} className={input} style={{ borderColor: '#e5e7eb' }} aria-label="Department">
                      <option value="">All departments</option>
                      {unit.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </select>
                    <button onClick={addSelected} disabled={selected.size === 0 || busy} className={btnMain} style={{ background: GREEN }}>
                      {selected.size ? `Add ${selected.size} selected` : 'Add selected'}
                    </button>
                  </div>
                  <div className="px-4 py-3" style={{ borderBottom: '1px solid #f3f4f6' }}>
                    <input value={pickerSearch} onChange={(e) => setPickerSearch(e.target.value)} placeholder="Search topics…" className={`${input} w-full`} style={{ borderColor: '#e5e7eb' }} />
                  </div>
                  <div className="max-h-72 overflow-y-auto">
                    {filteredAddable.length === 0 ? (
                      <div className="px-4 py-8 text-center text-sm text-gray-400">No topics found.</div>
                    ) : filteredAddable.map((t) => {
                      const already = t.onCalendarFor.includes(deptKey)
                      return (
                        <label key={t.id} className={`flex items-center gap-3 px-4 py-2.5 text-sm ${already ? 'opacity-50' : 'hover:bg-gray-50 cursor-pointer'}`} style={{ borderBottom: '1px solid #f7f7f8' }}>
                          <input
                            type="checkbox" disabled={already} checked={already || selected.has(t.id)}
                            onChange={(e) => setSelected((prev) => {
                              const next = new Set(prev)
                              if (e.target.checked) next.add(t.id); else next.delete(t.id)
                              return next
                            })}
                          />
                          <span className="flex-1 text-gray-900">{t.name}{t.sopReference && <span className="text-gray-400"> — {t.sopReference}</span>}</span>
                          {already && <span className="text-xs font-medium" style={{ color: '#166534' }}>Already on the calendar</span>}
                        </label>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Grid */}
              <div className="bg-white rounded-xl border overflow-x-auto" style={{ borderColor: '#e5e7eb' }}>
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr style={{ background: '#f9fafb', borderBottom: '1px solid #e5e7eb' }}>
                      <th className="px-3 py-2 text-xs font-semibold text-gray-500" style={{ width: 44 }}>Sr.</th>
                      <th className="text-left px-3 py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide" style={{ minWidth: 200 }}>Topic of Training</th>
                      <th className="text-left px-3 py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide" style={{ minWidth: 150 }}>Department</th>
                      {MONTHS.map((m) => <th key={m} className="px-1 py-2 text-xs font-semibold text-gray-500" style={{ width: 42 }}>{m}</th>)}
                      {perms?.canEdit && <th style={{ width: 40 }} />}
                    </tr>
                  </thead>
                  <tbody>
                    {view.items.length === 0 ? (
                      <tr>
                        <td colSpan={16} className="px-3 py-10 text-center text-sm text-gray-400">
                          No trainings yet.{perms?.canEdit ? ' Use “+ Add trainings” above.' : ''}
                        </td>
                      </tr>
                    ) : view.items.map((item, idx) => (
                      <tr key={item.id} style={{ borderBottom: '1px solid #f3f4f6' }}>
                        <td className="px-3 py-2 text-xs text-gray-400 text-center">{idx + 1}</td>
                        <td className="px-3 py-2 text-xs font-medium text-gray-900">
                          {item.topicName}
                          {!item.topicActive && <span className="ml-2 text-[10px] font-semibold" style={{ color: '#dc2626' }}>Inactive topic</span>}
                        </td>
                        <td className="px-3 py-2 text-xs text-gray-700">
                          {perms?.canEdit && unit ? (
                            <select value={item.departmentId ?? ''} onChange={(e) => changeDept(item, e.target.value)} disabled={busy} className="px-2 py-1 rounded border text-xs" style={{ borderColor: '#e5e7eb' }}>
                              <option value="">All departments</option>
                              {unit.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                            </select>
                          ) : item.department}
                        </td>
                        {MONTHS.map((_, mi) => {
                          const m  = mi + 1
                          const on = item.months.includes(m)
                          const st = on ? cellState(item, m, view.year, isApprovedView) : null
                          const sty = st ? CELL[st] : null
                          const slot = item.slots[m]
                          const clickable = perms?.canEdit || (on && perms?.canAssign && !!slot)
                          const tip = !on
                            ? (perms?.canEdit ? 'Click to plan this month' : '')
                            : `${sty!.label}${slot ? ` · ${slot.assigned} assigned, ${slot.completed} completed` : ''}` +
                              (slot?.completedAt ? ` · marked completed by ${slot.completedBy} on ${formatDateTime(slot.completedAt)}` : '') +
                              (perms?.canEdit ? ' — click to unplan' : perms?.canAssign ? ' — click to assign or mark completed' : '')
                          return (
                            <td key={mi} className="px-1 py-2 text-center">
                              <button
                                type="button" disabled={!clickable}
                                onClick={() => (perms?.canEdit ? toggleMonth(item, m) : setCellMenu({ item, month: m }))}
                                title={tip} aria-label={`${MONTHS[mi]}: ${on ? sty!.label : 'not planned'}`}
                                className="w-6 h-6 rounded border flex items-center justify-center mx-auto disabled:cursor-default"
                                style={{ borderColor: sty?.border ?? '#d1d5db', background: sty?.bg ?? '#fff', color: sty?.color ?? '#fff' }}
                              >
                                {on && (
                                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                                    <polyline points="20 6 9 17 4 12" />
                                  </svg>
                                )}
                              </button>
                            </td>
                          )
                        })}
                        {perms?.canEdit && (
                          <td className="px-2 py-2 text-center">
                            <button onClick={() => removeItem(item)} aria-label="Remove training" className="text-gray-300 hover:text-red-500">
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <polyline points="3 6 5 6 21 6" />
                                <path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" />
                              </svg>
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {isApprovedView && (
                  <div className="px-5 py-3 flex flex-wrap items-center gap-4 text-xs text-gray-500" style={{ borderTop: '1px solid #f3f4f6' }}>
                    {(Object.keys(CELL) as CellState[]).map((k) => (
                      <span key={k} className="flex items-center gap-1.5">
                        <span className="w-3.5 h-3.5 rounded border inline-block" style={{ borderColor: CELL[k].border, background: CELL[k].bg }} />
                        {CELL[k].label}
                      </span>
                    ))}
                    <span className="text-gray-400">
                      Reminders go to the 2 named QA Trainers, the reviewer and every Viewer at 10:00 and 16:00 from 2 days before the planned month until it is marked completed.
                    </span>
                  </div>
                )}
              </div>
            </>
          )}
        </>
      )}

      {/* Create */}
      {createOpen && (
        <Modal title={`Create the ${year} Training Calendar`} subtitle={unit?.name} onClose={() => setCreateOpen(false)}>
          <p className="text-sm text-gray-600">The calendar covers every department of {unit?.name}. It starts as version 1.0 in draft.</p>
          <label className="flex items-center gap-2 text-sm mt-3">
            <input type="checkbox" checked={copyPrev} onChange={(e) => setCopyPrev(e.target.checked)} />
            Start from the approved {year - 1} calendar
          </label>
          <div className="flex justify-end gap-2 mt-5">
            <button onClick={() => setCreateOpen(false)} className={btn} style={{ borderColor: '#e5e7eb', color: '#374151' }}>Cancel</button>
            <button onClick={doCreate} disabled={busy} className={btnMain} style={{ background: GREEN }}>Create</button>
          </div>
        </Modal>
      )}

      {/* Submit — pick reviewer */}
      {submitOpen && sel && (
        <Modal title="Submit for review" subtitle={`${view?.unit.name} · ${year} · Version ${sel.version}`} onClose={() => setSubmitOpen(false)}>
          <p className="text-sm text-gray-600 mb-3">Search and select the QA Trainer who reviews and approves this calendar.</p>
          <PersonPicker
            people={reviewers.filter((r) => r.id !== sel.createdBy.id)}
            value={reviewerId} onChange={setReviewerId} placeholder="Search QA Trainer by name or employee ID…"
          />
          <div className="flex justify-end gap-2 mt-5">
            <button onClick={() => setSubmitOpen(false)} className={btn} style={{ borderColor: '#e5e7eb', color: '#374151' }}>Cancel</button>
            <button onClick={doSubmit} disabled={!reviewerId || busy} className={btnMain} style={{ background: GREEN }}>Submit</button>
          </div>
        </Modal>
      )}

      {/* Return */}
      {returnOpen && sel && (
        <Modal title="Return for correction" subtitle={`${view?.unit.name} · ${year} · Version ${sel.version}`} onClose={() => setReturnOpen(false)}>
          <p className="text-sm text-gray-600 mb-2">Tell {sel.createdBy.name} what to correct. They correct it and submit it again.</p>
          <textarea value={returnText} onChange={(e) => setReturnText(e.target.value)} rows={4} className={`${input} w-full`} style={{ borderColor: '#e5e7eb' }} placeholder="Comments for correction…" />
          <div className="flex justify-end gap-2 mt-4">
            <button onClick={() => setReturnOpen(false)} className={btn} style={{ borderColor: '#e5e7eb', color: '#374151' }}>Cancel</button>
            <button onClick={doReturn} disabled={!returnText.trim() || busy} className={btnMain} style={{ background: '#b45309' }}>Return</button>
          </div>
        </Modal>
      )}

      {/* Approve — pick owners */}
      {approveOpen && sel && (
        <Modal title={`Approve version ${sel.version}`} subtitle={`${view?.unit.name} · ${year}`} onClose={() => setApproveOpen(false)}>
          {!ownerOpts ? (
            <p className="text-sm text-gray-400">Loading QA Trainers…</p>
          ) : ownerOpts.required === 0 ? (
            <p className="text-sm" style={{ color: '#dc2626' }}>{view?.unit.name} has no active QA Trainer to receive the reminders.</p>
          ) : (
            <>
              <p className="text-sm text-gray-600 mb-3">
                Select {ownerOpts.required === 2 ? '2 QA Trainers' : 'the QA Trainer'} of {view?.unit.name} who receive the reminders and assign the scheduled trainings to the users of the unit.
                {ownerOpts.required < 2 && <span className="block text-xs mt-1" style={{ color: '#b45309' }}>{view?.unit.name} has only {ownerOpts.trainers.length} QA Trainer.</span>}
              </p>
              <div className="border rounded-lg max-h-64 overflow-y-auto" style={{ borderColor: '#e5e7eb' }}>
                {ownerOpts.trainers.map((t) => {
                  const checked = ownerIds.includes(t.id)
                  const full    = !checked && ownerIds.length >= ownerOpts.required
                  return (
                    <label key={t.id} className={`flex items-center gap-2 px-3 py-2 text-sm ${full ? 'opacity-50' : 'cursor-pointer hover:bg-gray-50'}`} style={{ borderBottom: '1px solid #f3f4f6' }}>
                      <input
                        type="checkbox" checked={checked} disabled={full}
                        onChange={(e) => setOwnerIds((prev) => (e.target.checked ? [...prev, t.id] : prev.filter((id) => id !== t.id)))}
                      />
                      <span className="text-gray-900">{t.name}</span>
                      <span className="text-xs text-gray-400">{t.employeeId} · {t.designation}</span>
                    </label>
                  )
                })}
              </div>
              {view?.approvedId && (
                <p className="text-xs text-gray-400 mt-2">Approving makes this the version in force; the current approved version is superseded.</p>
              )}
            </>
          )}
          <div className="flex justify-end gap-2 mt-5">
            <button onClick={() => setApproveOpen(false)} className={btn} style={{ borderColor: '#e5e7eb', color: '#374151' }}>Cancel</button>
            <button onClick={doApprove} disabled={!ownerOpts || ownerOpts.required === 0 || ownerIds.length !== ownerOpts.required || busy} className={btnMain} style={{ background: '#166534' }}>
              Approve
            </button>
          </div>
        </Modal>
      )}

      {/* Owner: scheduled month → assign / completed */}
      {cellMenu && view && (
        <SlotDialog
          item={cellMenu.item} month={cellMenu.month} year={view.year} unitName={view.unit.name}
          onClose={() => setCellMenu(null)}
          onChanged={() => { load() }}
        />
      )}
    </div>
  )
}

// ── Owner dialog for one scheduled month ────────────────────────────
function SlotDialog({ item, month, year, unitName, onClose, onChanged }: {
  item: Item; month: number; year: number; unitName: string; onClose: () => void; onChanged: () => void
}) {
  const { toast, confirm } = useFeedback()
  const slot = item.slots[month]
  const [data, setData] = useState<{
    defaultDueDate: string
    slot: { topicActive: boolean }
    people: { id: string; name: string; employeeId: string; designation: string; department: { id: string; name: string }; isSelf: boolean; assignedStatus: string | null }[]
  } | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [due, setDue] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!slot) return
    fetch(`/api/training-calendar?assign=${slot.slotId}`)
      .then(async (r) => {
        const j = await r.json()
        if (!r.ok) throw new Error(j.message ?? 'Could not load users')
        setData(j)
        setDue(j.defaultDueDate)
        setPicked(new Set(j.people.filter((p: { isSelf: boolean; assignedStatus: string | null }) => !p.isSelf && !p.assignedStatus).map((p: { id: string }) => p.id)))
      })
      .catch((e) => setErr(e.message))
  }, [slot])

  if (!slot) return null
  const assignable = data?.people.filter((p) => !p.isSelf && !p.assignedStatus) ?? []

  async function assign() {
    setBusy(true); setErr(null)
    try {
      const j = await api({ action: 'assign', slotId: slot!.slotId, personIds: [...picked], dueDate: due })
      toast.success(`Assigned to ${j.created} user(s)${j.skipped ? `, ${j.skipped} skipped (already due)` : ''}.`)
      onChanged(); onClose()
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not assign') } finally { setBusy(false) }
  }
  async function setCompleted(completed: boolean) {
    if (!completed) {
      const ok = await confirm({ title: 'Undo completion?', message: 'Reminders start again until it is marked completed.', confirmLabel: 'Undo', tone: 'danger' })
      if (!ok) return
    }
    setBusy(true); setErr(null)
    try {
      await api({ action: 'setCompleted', slotId: slot!.slotId, completed })
      toast.success(completed ? 'Marked completed — reminders stopped.' : 'Completion undone.')
      onChanged(); onClose()
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not update') } finally { setBusy(false) }
  }

  // Group by department
  const groups = new Map<string, NonNullable<typeof data>['people']>()
  for (const p of data?.people ?? []) {
    const g = groups.get(p.department.name) ?? []
    g.push(p); groups.set(p.department.name, g)
  }

  return (
    <Modal title={item.topicName} subtitle={`${MONTH_NAMES[month - 1]} ${year} · ${unitName} · ${item.department}`} onClose={onClose} wide>
      <p className="text-xs text-gray-500 mb-3">
        {slot.assigned} assigned · {slot.completed} completed
        {slot.completedAt && <> · marked completed by {slot.completedBy} on {formatDateTime(slot.completedAt)}</>}
      </p>
      {err && <div className="mb-3 px-3 py-2 rounded-lg text-sm" style={{ background: '#fef2f2', color: '#dc2626' }}>{err}</div>}

      {!data ? (
        <p className="text-sm text-gray-400">{err ? '' : 'Loading users…'}</p>
      ) : (
        <>
          <div className="flex items-center gap-3 mb-2">
            <span className="text-sm font-medium text-gray-700 flex-1">Assign to users of {unitName}</span>
            <button onClick={() => setPicked(new Set(assignable.map((p) => p.id)))} className="text-xs font-medium" style={{ color: GREEN }}>Select all ({assignable.length})</button>
            <button onClick={() => setPicked(new Set())} className="text-xs font-medium text-gray-500">Clear</button>
          </div>
          <div className="border rounded-lg max-h-72 overflow-y-auto" style={{ borderColor: '#e5e7eb' }}>
            {[...groups.entries()].map(([dept, people]) => (
              <div key={dept}>
                <div className="px-3 py-1.5 text-xs font-semibold text-gray-500 bg-gray-50">{dept}</div>
                {people.map((p) => {
                  const locked = p.isSelf || !!p.assignedStatus
                  return (
                    <label key={p.id} className={`flex items-center gap-2 px-3 py-2 text-sm ${locked ? 'opacity-60' : 'cursor-pointer hover:bg-gray-50'}`} style={{ borderBottom: '1px solid #f3f4f6' }}>
                      <input
                        type="checkbox" disabled={locked} checked={!locked && picked.has(p.id)}
                        onChange={(e) => setPicked((prev) => { const n = new Set(prev); if (e.target.checked) n.add(p.id); else n.delete(p.id); return n })}
                      />
                      <span className="flex-1 text-gray-900">{p.name} <span className="text-xs text-gray-400">· {p.employeeId} · {p.designation}</span></span>
                      {p.isSelf && <span className="text-xs text-gray-400">You</span>}
                      {p.assignedStatus && <span className="text-xs font-medium" style={{ color: ASSIGN_STATUS[p.assignedStatus]?.color }}>{ASSIGN_STATUS[p.assignedStatus]?.label ?? p.assignedStatus}</span>}
                    </label>
                  )
                })}
              </div>
            ))}
            {data.people.length === 0 && <p className="text-sm text-gray-400 px-3 py-4 text-center">No users in this unit / department.</p>}
          </div>
          <div className="flex items-center gap-3 mt-3 flex-wrap">
            <label className="text-sm text-gray-600">Due date</label>
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={input} style={{ borderColor: '#e5e7eb' }} />
            <button onClick={assign} disabled={busy || picked.size === 0 || !due || !data.slot.topicActive} className={`${btnMain} ml-auto`} style={{ background: GREEN }}>
              Assign {picked.size > 0 ? `to ${picked.size}` : ''}
            </button>
          </div>
        </>
      )}

      <div className="flex items-center justify-between gap-2 mt-5 pt-4" style={{ borderTop: '1px solid #f3f4f6' }}>
        {slot.completedAt ? (
          <button onClick={() => setCompleted(false)} disabled={busy} className={btn} style={{ borderColor: '#fecaca', color: '#dc2626' }}>Undo completion</button>
        ) : (
          <button onClick={() => setCompleted(true)} disabled={busy} className={btn} style={{ borderColor: '#bbf7d0', color: '#166534' }}>Mark completed (stops reminders)</button>
        )}
        <button onClick={onClose} className={btn} style={{ borderColor: '#e5e7eb', color: '#374151' }}>Close</button>
      </div>
    </Modal>
  )
}

// ── Monthly report ──────────────────────────────────────────────────
function MonthlyReportView({ units, defaultUnitCode, defaultYear }: {
  units: UnitOpt[]; defaultUnitCode: string; defaultYear: number
}) {
  const [unitCode, setUnitCode] = useState(defaultUnitCode)
  const [departmentId, setDepartmentId] = useState('')
  const [year, setYear]   = useState(defaultYear)
  const [month, setMonth] = useState(defaultYear === CURRENT_YEAR ? new Date().getMonth() + 1 : 1)
  const [report, setReport] = useState<MonthlyReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<Set<number>>(new Set())
  const unit = units.find((u) => u.code === unitCode)
  const years = YEARS.includes(year) ? YEARS : [...YEARS, year].sort()

  useEffect(() => { if (!unitCode && defaultUnitCode) setUnitCode(defaultUnitCode) }, [defaultUnitCode, unitCode])

  useEffect(() => {
    if (!unitCode) return
    setLoading(true); setError(null); setOpen(new Set())
    const p = new URLSearchParams({ report: '1', unit: unitCode, year: String(year), month: String(month), ...(departmentId && { departmentId }) })
    fetch(`/api/training-calendar?${p}`)
      .then(async (r) => {
        const j = await r.json()
        if (!r.ok) throw new Error(j.message ?? 'Could not load the report')
        setReport(j.report)
      })
      .catch((e) => { setError(e.message); setReport(null) })
      .finally(() => setLoading(false))
  }, [unitCode, departmentId, year, month])

  const totals = report?.rows.reduce(
    (t, r) => ({ inScope: t.inScope + r.inScope, assigned: t.assigned + r.assigned, completed: t.completed + r.completed }),
    { inScope: 0, assigned: 0, completed: 0 },
  )
  const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '—')

  return (
    <div>
      <div className="bg-white rounded-xl border p-4 mb-4 flex items-center gap-3 flex-wrap" style={{ borderColor: '#e5e7eb' }}>
        <select value={unitCode} onChange={(e) => { setUnitCode(e.target.value); setDepartmentId('') }} aria-label="Unit" className={input} style={{ borderColor: '#e5e7eb' }}>
          {units.map((u) => <option key={u.code} value={u.code}>{u.name}</option>)}
        </select>
        <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} aria-label="Department" className={input} style={{ borderColor: '#e5e7eb' }}>
          <option value="">All departments</option>
          {unit?.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <select value={month} onChange={(e) => setMonth(Number(e.target.value))} aria-label="Month" className={input} style={{ borderColor: '#e5e7eb' }}>
          {MONTH_NAMES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </select>
        <select value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Year" className={input} style={{ borderColor: '#e5e7eb' }}>
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
        {report?.version && <span className="text-xs text-gray-400 ml-auto">From approved calendar version {report.version}</span>}
      </div>

      {error && <div className="mb-3 px-4 py-2 rounded-lg text-sm" style={{ background: '#fef2f2', color: '#dc2626' }}>{error}</div>}

      {loading ? (
        <div className="p-4"><SkeletonRows rows={4} label="Loading report" /></div>
      ) : report && !report.version ? (
        <div className="bg-white rounded-xl border px-5 py-12 text-center text-sm text-gray-400" style={{ borderColor: '#e5e7eb' }}>
          There is no approved {report.year} Training Calendar for {report.unit.name}.
        </div>
      ) : report ? (
        <div className="bg-white rounded-xl border overflow-x-auto" style={{ borderColor: '#e5e7eb' }}>
          <div className="px-5 py-3 text-sm" style={{ borderBottom: '1px solid #e5e7eb', background: '#f9fafb' }}>
            <span className="font-semibold text-gray-900">{report.unit.name} · {MONTH_NAMES[report.month - 1]} {report.year}</span>
            {totals && report.rows.length > 0 && (
              <span className="text-gray-500"> — {totals.completed} of {totals.inScope} completed ({pct(totals.completed, totals.inScope)}), {totals.assigned} assigned</span>
            )}
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
                {['Training', 'Department', 'Users', 'Assigned', 'Completed', 'In progress', 'Not started', 'Overdue', 'Completed %'].map((h) => (
                  <th key={h} className="text-left px-3 py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.rows.length === 0 ? (
                <tr><td colSpan={9} className="px-3 py-10 text-center text-sm text-gray-400">No trainings are scheduled for this month.</td></tr>
              ) : report.rows.map((r, i) => (
                <Fragment key={i}>
                  <tr className="cursor-pointer hover:bg-gray-50" style={{ borderBottom: '1px solid #f3f4f6' }}
                    onClick={() => setOpen((prev) => { const n = new Set(prev); if (n.has(i)) n.delete(i); else n.add(i); return n })}>
                    <td className="px-3 py-2 text-gray-900 font-medium">{open.has(i) ? '▾' : '▸'} {r.topicName}</td>
                    <td className="px-3 py-2 text-gray-600">{r.department}</td>
                    <td className="px-3 py-2">{r.inScope}</td>
                    <td className="px-3 py-2">{r.assigned}</td>
                    <td className="px-3 py-2 font-semibold" style={{ color: '#166534' }}>{r.completed}</td>
                    <td className="px-3 py-2">{r.inProgress}</td>
                    <td className="px-3 py-2">{r.notStarted}</td>
                    <td className="px-3 py-2" style={{ color: r.overdue ? '#dc2626' : undefined }}>{r.overdue}</td>
                    <td className="px-3 py-2 font-semibold">{pct(r.completed, r.inScope)}</td>
                  </tr>
                  {open.has(i) && (
                    <tr>
                      <td colSpan={9} className="px-6 py-2 bg-gray-50">
                        <table className="w-full text-xs">
                          <tbody>
                            {r.people.map((p) => (
                              <tr key={p.id} style={{ borderBottom: '1px solid #eef0f2' }}>
                                <td className="py-1.5 text-gray-900">{p.name} <span className="text-gray-400">· {p.employeeId}</span></td>
                                <td className="py-1.5 text-gray-500">{p.department}</td>
                                <td className="py-1.5 font-medium" style={{ color: ASSIGN_STATUS[p.status]?.color }}>{ASSIGN_STATUS[p.status]?.label ?? p.status}</td>
                                <td className="py-1.5 text-gray-500">{p.completedAt ? formatDate(p.completedAt) : ''}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  )
}
