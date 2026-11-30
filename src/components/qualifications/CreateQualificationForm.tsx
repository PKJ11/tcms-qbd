'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { JustificationModal } from '@/components/JustificationModal'
import { useWorkDraft } from '@/hooks/useWorkDraft'
import {
  QUALIFICATION_NEW_DRAFT_KEY, QUALIFICATION_NEW_DRAFT_SCHEMA, REVIEWER_QUALIFICATION_NEW_DRAFT_KEY,
} from '@/lib/work-drafts'
import { KIND_META, REVIEWER_SUBJECT, type QualificationKind } from '@/modules/qualification/kinds'
import { useFeedback } from '@/components/ui/Feedback'

interface Person    { id: string; name: string; employeeId: string; designation: string }
interface Technique { id: string; name: string; code: string; type: string }

interface Props {
  persons:    Person[]
  techniques: Technique[]
  kind?:      QualificationKind   // ANALYST (default) or REVIEWER
}

const EMPTY_FORM = {
  personId:     '',
  techniqueId:  '',
  performedOn:  '',
}

type QualForm = typeof EMPTY_FORM

export function CreateQualificationForm({ persons, techniques, kind = 'ANALYST' }: Props) {
  const { toast } = useFeedback()
  const router = useRouter()
  const isReviewer = kind === 'REVIEWER'
  const meta       = KIND_META[kind]
  const accent     = isReviewer ? '#3730a3' : '#2d6a4f'

  const [form, setForm] = useState<QualForm>(EMPTY_FORM)

  const [modalOpen, setModalOpen] = useState(false)
  const [loading,   setLoading]   = useState(false)
  const [error,     setError]     = useState<string | null>(null)

  // Autosave in-progress input so an idle/manual logout doesn't discard it.
  const draft = useWorkDraft<{ form: QualForm }>(
    isReviewer ? REVIEWER_QUALIFICATION_NEW_DRAFT_KEY : QUALIFICATION_NEW_DRAFT_KEY, {
    routePath:     meta.newPath,
    schemaVersion: QUALIFICATION_NEW_DRAFT_SCHEMA,
    watch:         [form],
    snapshot:      () => ({ form }),
    isEmpty:       (s) => Object.values(s.form ?? {}).every((v) => !v),
    // Drafts saved before the supervisor field was removed may still carry it
    onRestore:     (s) => {
      const { personId, techniqueId, performedOn } = { ...EMPTY_FORM, ...s.form }
      setForm({ personId, techniqueId, performedOn })
    },
  })

  function handleSubmitClick(e: React.FormEvent) {
    e.preventDefault()
    setError(null)

    if (!form.personId || (!isReviewer && !form.techniqueId) || !form.performedOn) {
      setError('All fields are required.')
      return
    }

    setModalOpen(true)
  }

  async function handleConfirm(justification: string) {
    setModalOpen(false)
    setLoading(true)
    setError(null)

    const res  = await fetch('/api/qualifications', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({
        type:        kind,
        personId:    form.personId,
        performedOn: form.performedOn,
        ...(isReviewer ? {} : { techniqueId: form.techniqueId }),
        justification,
      }),
    })
    const data = await res.json()
    setLoading(false)

    if (!res.ok) {
      setError(data.message ?? 'Could not create qualification record. Please try again.')
      return
    }

    draft.clear()
    toast.success(isReviewer ? 'Reviewer qualification created.' : 'Qualification record created.')
    router.push(meta.listPath)
    router.refresh()
  }

  const inputClass = "w-full px-4 py-2.5 rounded-lg border text-sm outline-none transition-all"
  const inputStyle = { borderColor: '#d1d5db', background: '#fff' }
  const focusOn  = (e: React.FocusEvent<HTMLInputElement | HTMLSelectElement>) =>
    e.target.style.borderColor = accent
  const focusOff = (e: React.FocusEvent<HTMLInputElement | HTMLSelectElement>) =>
    e.target.style.borderColor = '#d1d5db'

  return (
    <>
      <div className="bg-white rounded-2xl border p-6" style={{ borderColor: '#e5e7eb' }}>
        <form onSubmit={handleSubmitClick} className="flex flex-col gap-5">

          {/* Analyst */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">
              {isReviewer ? 'QA person to qualify' : 'Analyst'} <span className="text-red-500">*</span>
            </label>
            <select
              value={form.personId}
              onChange={(e) => setForm({ ...form, personId: e.target.value })}
              className={inputClass}
              style={inputStyle}
              onFocus={focusOn}
              onBlur={focusOff}
            >
              <option value="">{isReviewer ? 'Select a QA department person' : 'Select analyst'}</option>
              {persons.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {p.employeeId} · {p.designation}
                </option>
              ))}
            </select>
          </div>

          {/* Technique (analyst) / fixed subject (reviewer) */}
          {isReviewer ? (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">Qualification</label>
              <div
                className="flex items-center gap-3 px-4 py-2.5 rounded-lg border text-sm"
                style={{ borderColor: '#c7d2fe', background: '#eef2ff', color: '#3730a3' }}
              >
                <span className="font-semibold">{REVIEWER_SUBJECT.name}</span>
                <span className="px-1.5 py-0.5 rounded text-xs bg-white">{REVIEWER_SUBJECT.code}</span>
                <span className="ml-auto text-xs" style={{ color: '#6366f1' }}>No technique needed</span>
              </div>
              {persons.length === 0 && (
                <p className="text-xs text-gray-400 mt-1">No active QA department personnel found.</p>
              )}
            </div>
          ) : (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">
                Analytical technique <span className="text-red-500">*</span>
              </label>
              <select
                value={form.techniqueId}
                onChange={(e) => setForm({ ...form, techniqueId: e.target.value })}
                className={inputClass}
                style={inputStyle}
                onFocus={focusOn}
                onBlur={focusOff}
              >
                <option value="">Select technique</option>
                {techniques.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.code}) — {t.type}
                  </option>
                ))}
              </select>
              {techniques.length === 0 && (
                <p className="text-xs text-gray-400 mt-1">
                  No techniques configured.{' '}
                  <a href="/qualifications/techniques" style={{ color: '#2d6a4f' }}>
                    Add techniques first →
                  </a>
                </p>
              )}
            </div>
          )}

          {/* Date performed */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">
                Date performed <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                value={form.performedOn}
                onChange={(e) => setForm({ ...form, performedOn: e.target.value })}
                className={inputClass}
                style={inputStyle}
                onFocus={focusOn}
                onBlur={focusOff}
              />
            </div>
          </div>

          {/* Info box */}
          <div
            className="text-xs px-4 py-3 rounded-lg"
            style={isReviewer ? { background: '#eef2ff', color: '#3730a3' } : { background: '#f0fdf4', color: '#166534' }}
          >
            After creating this record:
            {isReviewer ? (
              <ul className="mt-1 ml-3 list-disc flex flex-col gap-0.5">
                <li>QA uploads evidence documents</li>
                <li>QA selects one QA department Trainer as the reviewer</li>
                <li>When that Trainer approves, the person is qualified and the certificate is generated</li>
                <li>The reviewer can return the record for changes; QA then updates the evidence and resubmits</li>
              </ul>
            ) : (
              <ul className="mt-1 ml-3 list-disc flex flex-col gap-0.5">
                <li>QA uploads evidence documents (bench worksheets, etc.)</li>
                <li>A QC department Trainer gives the QC sign-off</li>
                <li>A QA department Trainer gives final approval</li>
                <li>On final approval the certificate is generated</li>
                <li>Any approver can return the record for changes; QA then updates the evidence and resubmits (approval restarts from step 1)</li>
              </ul>
            )}
          </div>

          {/* Error */}
          {error && (
            <div
              className="text-sm px-4 py-3 rounded-lg border"
              style={{ background: '#fef2f2', borderColor: '#fecaca', color: '#dc2626' }}
            >
              {error}
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center justify-end gap-3 pt-2">
            <a
              href={meta.listPath}
              className="px-4 py-2 rounded-lg text-sm border font-medium"
              style={{ borderColor: '#e5e7eb', color: '#374151' }}
            >
              Cancel
            </a>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2 rounded-lg text-sm font-medium text-white"
              style={{ background: accent, opacity: loading ? 0.7 : 1 }}
            >
              {loading ? 'Creating...' : 'Create record'}
            </button>
          </div>
        </form>
      </div>

      <JustificationModal
        isOpen={modalOpen}
        title={isReviewer ? 'Confirm reviewer qualification creation' : 'Confirm qualification record creation'}
        description={isReviewer
          ? 'This creates a formal Reviewer (Analytical Data Review) qualification record with a single QA Trainer sign-off.'
          : 'This creates a formal On-Job Training competency record. The 2-step signatory chain will be initiated.'}
        onConfirm={handleConfirm}
        onCancel={() => setModalOpen(false)}
        loading={loading}
      />
    </>
  )
}