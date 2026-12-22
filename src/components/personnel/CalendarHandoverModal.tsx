'use client'

import { useState } from 'react'

export interface HandoverInfo {
  owned:      { calendarId: string; unitCode: string; year: number; version: string }[]
  candidates: { id: string; name: string; employeeId: string; designation: string; unitName: string }[]
}

// Ask the server whether this change ends the person's role as one of the 2
// QA Trainers named on an approved Training Calendar. Returns null when no
// hand-over is needed.
export async function checkCalendarHandover(
  personId: string,
  change: { deactivate?: boolean; unitId?: string; departmentId?: string; roles?: string[] },
): Promise<HandoverInfo | null> {
  const res = await fetch(`/api/personnel/${personId}/calendar-ownership`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change),
  })
  if (!res.ok) return null
  const j = await res.json()
  return j.required ? { owned: j.owned, candidates: j.candidates } : null
}

// Pop-up: the Admin picks who takes over the reminders and the assigning of
// the scheduled trainings before the person is deactivated / changed.
export function CalendarHandoverModal({ personName, info, onConfirm, onCancel }: {
  personName: string
  info:       HandoverInfo
  onConfirm:  (replacementId: string | null) => void
  onCancel:   () => void
}) {
  const [picked, setPicked] = useState('')
  const calendars = info.owned.map((o) => `${o.unitCode} ${o.year} (version ${o.version})`).join(', ')
  const none = info.candidates.length === 0

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center px-4" style={{ background: 'rgba(0,0,0,0.4)' }}>
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl p-6" style={{ border: '1px solid #e5e7eb' }}>
        <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">Training Calendar</p>
        <h3 className="text-base font-semibold text-gray-900 mt-1">Select who takes over from {personName}</h3>
        <p className="text-sm text-gray-600 mt-2">
          {personName} receives the reminders and assigns the scheduled trainings of the Training Calendar {calendars}.
          {none
            ? ' There is no other QA Trainer in the unit to take over — the calendar continues with its other named QA Trainer only. Add a QA Trainer and revise the calendar to name a second one.'
            : ' Select the QA Trainer of the unit who takes over.'}
        </p>
        {!none && (
          <div className="border rounded-lg max-h-60 overflow-y-auto mt-3" style={{ borderColor: '#e5e7eb' }}>
            {info.candidates.map((c) => (
              <label key={c.id} className="flex items-center gap-2 px-3 py-2 text-sm cursor-pointer hover:bg-gray-50" style={{ borderBottom: '1px solid #f3f4f6' }}>
                <input type="radio" checked={picked === c.id} onChange={() => setPicked(c.id)} />
                <span className="text-gray-900">{c.name}</span>
                <span className="text-xs text-gray-400">{c.employeeId} · {c.designation} · {c.unitName}</span>
              </label>
            ))}
          </div>
        )}
        <div className="flex justify-end gap-2 mt-5">
          <button onClick={onCancel} className="px-4 py-2 rounded-lg text-sm border font-medium" style={{ borderColor: '#e5e7eb', color: '#374151' }}>
            Cancel
          </button>
          <button
            onClick={() => onConfirm(none ? null : picked)}
            disabled={!none && !picked}
            className="px-4 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-40"
            style={{ background: '#2d6a4f' }}
          >
            Continue
          </button>
        </div>
      </div>
    </div>
  )
}
