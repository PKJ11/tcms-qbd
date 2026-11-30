'use client'

import { useState } from 'react'
import { NoSavePasswordInput } from '@/components/shared/NoSavePasswordInput'
import { useEscapeKey } from '@/hooks/useEscapeKey'

// Approver decision: send the record back to its creator with a
// justification (why) and the changes required (what to fix). Password is
// the electronic signature.
export function ReturnForChangesModal({
  isOpen, personName, stepLabel, error = null, loading = false, onConfirm, onCancel,
}: {
  isOpen:     boolean
  personName: string
  stepLabel:  string
  error?:     string | null
  loading?:   boolean
  onConfirm:  (justification: string, changesRequired: string, password: string) => void
  onCancel:   () => void
}) {
  useEscapeKey(onCancel, isOpen)
  const [justification,   setJustification]   = useState('')
  const [changesRequired, setChangesRequired] = useState('')
  const [password,        setPassword]        = useState('')

  const isValid =
    justification.trim().length >= 10 &&
    changesRequired.trim().length >= 10 &&
    password.length > 0

  function reset() {
    setJustification('')
    setChangesRequired('')
    setPassword('')
  }

  function handleCancel() {
    reset()
    onCancel()
  }

  if (!isOpen) return null

  const field = 'w-full px-3 py-2 rounded-lg border text-sm outline-none resize-none'

  return (
    <div
      role="dialog" aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center px-4"
      style={{ background: 'rgba(0,0,0,0.4)' }}
      onClick={(e) => { if (e.target === e.currentTarget) handleCancel() }}
    >
      <div className="w-full max-w-lg bg-white rounded-2xl shadow-xl" style={{ border: '1px solid #e5e7eb' }}>
        <div className="px-6 pt-6 pb-4" style={{ borderBottom: '1px solid #f3f4f6' }}>
          <h3 className="text-base font-semibold text-gray-900">Return for changes — {personName}</h3>
          <p className="text-xs text-gray-500 mt-0.5">
            {stepLabel}. The record goes back to the person who created it. After they update the
            evidence and resubmit, approval restarts from step 1.
          </p>
        </div>

        <div className="px-6 py-4 flex flex-col gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">
              Justification <span className="text-red-500">*</span>
            </label>
            <textarea
              rows={3}
              value={justification}
              onChange={(e) => setJustification(e.target.value)}
              placeholder="Why is the record being returned? (minimum 10 characters)"
              className={field}
              style={{ borderColor: '#d1d5db' }}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">
              Changes required <span className="text-red-500">*</span>
            </label>
            <textarea
              rows={3}
              value={changesRequired}
              onChange={(e) => setChangesRequired(e.target.value)}
              placeholder="What must be changed? e.g. Replace the bench worksheet with the signed copy; add the chromatogram printout."
              className={field}
              style={{ borderColor: '#d1d5db' }}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">
              Password <span className="text-red-500">*</span>
            </label>
            <NoSavePasswordInput
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Your account password"
              className="w-full px-3 py-2 rounded-lg border text-sm outline-none"
              style={{ borderColor: '#d1d5db' }}
            />
          </div>

          <p className="text-xs text-gray-500 px-3 py-2 rounded-lg" style={{ background: '#fffbeb', color: '#92400e' }}>
            This is an electronic signature. Your justification, the changes required and your identity
            are recorded in the audit trail.
          </p>

          {error && (
            <div className="text-sm px-3 py-2 rounded-lg border" style={{ background: '#fef2f2', borderColor: '#fecaca', color: '#dc2626' }}>
              {error}
            </div>
          )}
        </div>

        <div className="px-6 pb-6 flex justify-end gap-3">
          <button
            onClick={handleCancel}
            className="px-4 py-2 rounded-lg text-sm border font-medium"
            style={{ borderColor: '#e5e7eb', color: '#374151' }}
          >
            Cancel
          </button>
          <button
            onClick={() => isValid && onConfirm(justification.trim(), changesRequired.trim(), password)}
            disabled={!isValid || loading}
            className="px-4 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-40"
            style={{ background: '#d97706' }}
          >
            {loading ? 'Returning...' : 'Return for changes'}
          </button>
        </div>
      </div>
    </div>
  )
}
