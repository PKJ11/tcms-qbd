'use client'

import { useState, useEffect, useCallback } from 'react'
import { formatDate } from '@/lib/utils'
import { JustificationModal } from '@/components/JustificationModal'
import { ApprovalSignModal }  from './ApprovalSignModal'
import { ReturnForChangesModal } from './ReturnForChangesModal'
import { Icon, type IconName } from '@/components/ui/Icon'
import { SkeletonRows } from '@/components/ui/Skeleton'
import { qualificationSubject } from '@/modules/qualification/kinds'
import { exportWithJustification } from '@/lib/export-with-justification'
import { uploadWithProgress } from '@/lib/upload-with-progress'

interface Signatory {
  id:            string
  stepOrder:     number
  requiredRole:  string
  status:        string
  signedAt:      string | null
  justification: string | null
  signedBy:      { id: string; name: string } | null
  assignedTo:    { id: string; name: string } | null
}

interface EligibleSignatory {
  id:         string
  name:       string
  employeeId: string
}

interface ScannedDoc {
  id:          string
  fileName:    string
  fileType:    string
  description: string
  uploadedAt:  string
  uploadedBy:  { id: string; name: string }
  removedAt:     string | null
  removedReason: string | null
  removedBy:     { id: string; name: string } | null
}

interface ReturnEntry {
  id:              string
  stepOrder:       number
  returnedAt:      string
  justification:   string
  changesRequired: string
  resolvedAt:      string | null
  resubmitNote:    string | null
  returnedBy:      { id: string; name: string }
  resolvedBy:      { id: string; name: string } | null
}

interface Qualification {
  id:          string
  type:        'ANALYST' | 'REVIEWER'
  status:      string
  outcome:     string | null
  performedOn: string | null
  initiatedAt: string
  approvedAt:  string | null
  person:      { id: string; name: string; employeeId: string }
  technique:   { id: string; name: string; code: string; type: string } | null
  initiatedBy: { id: string; name: string }
  signatories: Signatory[]
  returns:     ReturnEntry[]
  certificate: { id: string; certNumber: string; issuedAt: string; fileUrl: string } | null
  _count:      { scannedDocuments: number }
}

const STATUS_STYLES: Record<string, { bg: string; color: string; label: string }> = {
  INITIATED:   { bg: '#f5f3ff', color: '#6d28d9', label: 'Initiated'   },
  IN_PROGRESS: { bg: '#eff6ff', color: '#1d4ed8', label: 'In progress' },
  RETURNED:    { bg: '#fffbeb', color: '#b45309', label: 'Returned for changes' },
  APPROVED:    { bg: '#f0fdf4', color: '#166534', label: 'Approved'    },
  REVOKED:     { bg: '#f9fafb', color: '#6b7280', label: 'Revoked'     },
}

const STEP_LABELS: Record<string, string> = {
  QC_TRAINER: 'QC department Trainer sign-off',
  QA_TRAINER: 'QA department Trainer final approval',
}
const REVIEWER_STEP_LABEL = 'QA department Trainer review sign-off'

const FILE_ICONS: Record<string, IconName> = {
  pdf: 'file-text', jpg: 'image', jpeg: 'image', png: 'image', mp4: 'video', mov: 'video', webm: 'video',
}

const VIDEO_EXT = /\.(mp4|mov|webm)$/i

interface Props {
  qualificationId: string
  currentUserId:   string
  canUpload:       boolean
  canSignQc:       boolean
  canSignQa:       boolean
}

function Toast({ message, type, onClose }: {
  message: string
  type:    'success' | 'error'
  onClose: () => void
}) {
  useEffect(() => {
    const t = setTimeout(onClose, 3000)
    return () => clearTimeout(t)
  }, [onClose])

  return (
    <div
      className="fixed bottom-6 right-6 z-50 flex items-center gap-3 px-4 py-3 rounded-xl shadow-lg"
      style={{
        background: type === 'success' ? '#f0fdf4' : '#fef2f2',
        border:     `1px solid ${type === 'success' ? '#bbf7d0' : '#fecaca'}`,
        color:      type === 'success' ? '#166534' : '#dc2626',
        minWidth:   '260px',
      }}
    >
      <span className="text-sm font-medium">{message}</span>
      <button onClick={onClose} aria-label="Dismiss message" className="ml-auto opacity-60 hover:opacity-100">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <line x1="18" y1="6" x2="6" y2="18"/>
          <line x1="6" y1="6" x2="18" y2="18"/>
        </svg>
      </button>
    </div>
  )
}

export function QualificationDetailView({
  qualificationId,
  currentUserId,
  canUpload,
  canSignQc,
  canSignQa,
}: Props) {
  const [qual,      setQual]      = useState<Qualification | null>(null)
  const [loading,   setLoading]   = useState(true)
  const [docs,        setDocs]        = useState<ScannedDoc[]>([])
  const [loadingDocs, setLoadingDocs] = useState(true)
  const [file,        setFile]        = useState<File | null>(null)
  const [description, setDescription] = useState('')
  const [uploading,   setUploading]   = useState(false)
  const [viewingUrl,  setViewingUrl]  = useState<string | null>(null)
  const [viewingName, setViewingName] = useState('')

  const [showSignModal,   setShowSignModal]   = useState(false)
  const [showRejectModal, setShowRejectModal] = useState(false)
  const [showReturnModal, setShowReturnModal] = useState(false)
  const [showResubmit,    setShowResubmit]    = useState(false)
  const [removeTarget,    setRemoveTarget]    = useState<ScannedDoc | null>(null)
  const [showRemovedDocs, setShowRemovedDocs] = useState(false)
  const [actionLoading,   setActionLoading]   = useState(false)
  const [modalError,      setModalError]      = useState<string | null>(null)
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)

  const [eligibleQc,   setEligibleQc]   = useState<EligibleSignatory[]>([])
  const [eligibleQa,   setEligibleQa]   = useState<EligibleSignatory[]>([])
  const [qcAssigneeId, setQcAssigneeId] = useState('')   // step-1 approver being assigned
  const [assigningQc,  setAssigningQc]  = useState(false)
  const isReviewer = qual?.type === 'REVIEWER'

  const showToast = (message: string, type: 'success' | 'error' = 'success') => setToast({ message, type })

  const fetchQual = useCallback(async () => {
    setLoading(true)
    const res  = await fetch(`/api/qualifications/${qualificationId}`)
    const data = await res.json()
    setQual(data.qualification ?? null)
    setLoading(false)
  }, [qualificationId])

  const fetchDocs = useCallback(async () => {
    setLoadingDocs(true)
    const res  = await fetch(`/api/qualifications/${qualificationId}/documents`)
    const data = await res.json()
    setDocs(data.documents ?? [])
    setLoadingDocs(false)
  }, [qualificationId])

  useEffect(() => { fetchQual() }, [fetchQual])
  useEffect(() => { fetchDocs() }, [fetchDocs])

  // Step-1 approver choices for QA (uploader): QC Trainers for an analyst
  // qualification, QA Trainers for a reviewer qualification.
  useEffect(() => {
    if (!canUpload || !qual || isReviewer) return
    fetch('/api/qualifications/eligible-signatories?department=QC')
      .then((res) => res.json())
      .then((data) => setEligibleQc(data.signatories ?? []))
  }, [canUpload, qual, isReviewer])

  // QA Trainers: reviewer choices (reviewer qualification) or the final
  // approver chosen by the QC Trainer when signing step 1 (analyst).
  useEffect(() => {
    if (!qual) return
    if (!(isReviewer ? canUpload : canSignQc)) return
    fetch('/api/qualifications/eligible-signatories?department=QA')
      .then((res) => res.json())
      .then((data) => setEligibleQa(data.signatories ?? []))
  }, [canUpload, canSignQc, qual, isReviewer])

  async function handleAssignQc() {
    if (!qcAssigneeId) return
    setAssigningQc(true)
    const res  = await fetch(`/api/qualifications/${qualificationId}/assign`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ assigneeId: qcAssigneeId }),
    })
    const data = await res.json()
    setAssigningQc(false)

    if (!res.ok) {
      showToast(data.message ?? 'Could not assign approver. Please try again.', 'error')
      return
    }

    showToast(isReviewer ? 'QA reviewer assigned' : 'QC sign-off approver assigned')
    fetchQual()
  }

  async function handleUpload() {
    if (!file || !description.trim()) {
      showToast('File and description are required', 'error')
      return
    }
    setUploading(true)

    const formData = new FormData()
    formData.append('file', file)
    formData.append('description', description)

    const res = await uploadWithProgress(`/api/qualifications/${qualificationId}/documents`, formData)
    setUploading(false)

    if (!res.ok) {
      showToast(res.data.message ?? 'Upload failed', 'error')
      return
    }

    setFile(null)
    setDescription('')
    const fileInput = document.getElementById('detail-file-input') as HTMLInputElement
    if (fileInput) fileInput.value = ''

    await fetchDocs()
    await fetchQual()
    showToast('Document uploaded successfully')
  }

  async function handleView(docId: string, fileName: string) {
    const res  = await fetch(`/api/qualifications/${qualificationId}/documents/${docId}/url`)
    const data = await res.json()
    if (data.url) {
      setViewingUrl(data.url)
      setViewingName(fileName)
    }
  }

  async function handleSign(justification: string, password: string, nextAssigneeId?: string) {
    setActionLoading(true)
    setModalError(null)

    const res  = await fetch(`/api/qualifications/${qualificationId}`, {
      method:  'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ action: 'sign', justification, password, nextAssigneeId }),
    })
    const data = await res.json()
    setActionLoading(false)

    if (!res.ok) {
      setModalError(data.message ?? 'Sign-off failed')
      return
    }

    setShowSignModal(false)
    showToast(data.fullyApproved ? 'Qualification fully approved. Certificate generated.' : 'Step signed successfully')
    fetchQual()
  }

  async function patchAction(body: Record<string, unknown>): Promise<boolean> {
    setActionLoading(true)
    setModalError(null)
    const res  = await fetch(`/api/qualifications/${qualificationId}`, {
      method:  'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(body),
    })
    const data = await res.json()
    setActionLoading(false)
    if (!res.ok) {
      setModalError(data.message ?? 'Action failed')
      return false
    }
    return true
  }

  async function handleReject(justification: string, password: string) {
    if (!(await patchAction({ action: 'reject', justification, password }))) return
    setShowRejectModal(false)
    showToast('Qualification rejected — not competent', 'error')
    fetchQual()
  }

  async function handleReturn(justification: string, changesRequired: string, password: string) {
    if (!(await patchAction({ action: 'return', justification, changesRequired, password }))) return
    setShowReturnModal(false)
    showToast('Returned to the creator for changes')
    fetchQual()
  }

  async function handleResubmit(note: string) {
    if (!(await patchAction({ action: 'resubmit', justification: note }))) return
    setShowResubmit(false)
    showToast('Resubmitted — approval restarts from step 1')
    fetchQual()
  }

  async function handleRemoveDoc(reason: string) {
    if (!removeTarget) return
    setActionLoading(true)
    const res  = await fetch(`/api/qualifications/${qualificationId}/documents/${removeTarget.id}`, {
      method:  'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ reason }),
    })
    const data = await res.json()
    setActionLoading(false)
    setRemoveTarget(null)
    if (!res.ok) {
      showToast(data.message ?? 'Could not remove the document', 'error')
      return
    }
    showToast('Document removed — kept in the record history')
    await fetchDocs()
    await fetchQual()
  }

  if (loading || !qual) {
    return (
      <div className="p-4">
        <SkeletonRows rows={4} label="Loading qualification record" />
      </div>
    )
  }

  const statusStyle  = STATUS_STYLES[qual.status] ?? STATUS_STYLES.IN_PROGRESS
  const nextStep     = qual.signatories.find((s) => s.status === 'PENDING')
  const hasEvidence  = qual._count.scannedDocuments > 0
  const isAssignedApprover = nextStep?.assignedTo?.id === currentUserId
  const subject      = qualificationSubject(qual)
  // Approval is gated by the step's required role; step 1 also needs evidence
  const canApproveNextStep =
    qual.status === 'IN_PROGRESS' && nextStep && isAssignedApprover
      ? (nextStep.requiredRole === 'QC_TRAINER' ? canSignQc : canSignQa) &&
        (nextStep.stepOrder !== 1 || hasEvidence)
      : false
  // Step-1 approver choices (the person being qualified can never sign their own record)
  const step1Choices = (isReviewer ? eligibleQa : eligibleQc).filter((p) => p.id !== qual.person.id)
  const isLastPendingStep = !!nextStep && nextStep.stepOrder === qual.signatories.length
  // A resubmitted record keeps its approvers — no need to pick the next one again
  const followingStepAssigned = !!nextStep &&
    !!qual.signatories.find((st) => st.stepOrder === nextStep.stepOrder + 1)?.assignedTo
  const isReturned   = qual.status === 'RETURNED'
  // Evidence can be changed while returned, or in progress before anyone signs
  const canEditDocs  = canUpload && (
    isReturned || (qual.status === 'IN_PROGRESS' && qual.signatories.every((st) => st.status === 'PENDING'))
  )
  const openReturn   = qual.returns.find((r) => !r.resolvedAt) ?? null
  const pastReturns  = qual.returns.filter((r) => r.resolvedAt)
  const activeDocs   = docs.filter((d) => !d.removedAt)
  const removedDocs  = docs.filter((d) => d.removedAt)
  const stepName = (stepOrder: number) => {
    const st = qual.signatories.find((x) => x.stepOrder === stepOrder)
    if (!st) return `Step ${stepOrder + 1}`
    return `Step ${stepOrder + 1} — ${isReviewer ? REVIEWER_STEP_LABEL : STEP_LABELS[st.requiredRole] ?? st.requiredRole}`
  }

  return (
    <>
      {/* Header card */}
      <div className="bg-white rounded-2xl border p-5 mb-4 flex items-start justify-between" style={{ borderColor: '#e5e7eb' }}>
        <div>
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <span className="px-2 py-0.5 rounded-full text-xs font-semibold" style={statusStyle}>
              {statusStyle.label}
            </span>
            <span className="text-xs text-gray-400">{qual.person.employeeId}</span>
          </div>
          <div className="text-xs text-gray-400">
            Performed: {qual.performedOn ? formatDate(qual.performedOn) : '—'}
          </div>
          {qual.certificate && (
            <div className="mt-2">
              <span className="text-xs px-2 py-1 rounded-full font-medium" style={{ background: '#f0fdf4', color: '#166534' }}>
                <Icon name="award" size={12} /> {qual.certificate.certNumber} · Issued {formatDate(qual.certificate.issuedAt)}
              </span>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {qual.status === 'APPROVED' && qual.certificate && (
            <button
              onClick={() => exportWithJustification(`/api/qualifications/${qualificationId}/certificate`, { title: 'Print certificate', open: 'tab' })}
              className="px-4 py-2 rounded-lg text-sm font-medium text-white flex items-center gap-2"
              style={{ background: '#2d6a4f' }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <polyline points="6 9 6 2 18 2 18 9"/>
                <path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"/>
                <rect x="6" y="14" width="12" height="8"/>
              </svg>
              Print certificate
            </button>
          )}
          <button
            onClick={() => exportWithJustification(`/api/qualifications/${qualificationId}?format=pdf`, { title: 'Export qualification record — PDF' })}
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

      {/* Returned for changes — what the approver asked for, and resubmit */}
      {isReturned && openReturn && (
        <div className="rounded-2xl border p-5 mb-4" style={{ background: '#fffbeb', borderColor: '#fcd34d' }}>
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div className="flex-1 min-w-[260px]">
              <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: '#b45309' }}>
                Returned for changes
              </p>
              <p className="text-sm text-gray-800 mt-1">
                <span className="font-semibold">{openReturn.returnedBy.name}</span> returned this record at{' '}
                <span className="font-medium">{stepName(openReturn.stepOrder)}</span> on {formatDate(openReturn.returnedAt)}.
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className="bg-white rounded-xl border p-3" style={{ borderColor: '#fde68a' }}>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 mb-1">Justification</p>
                  <p className="text-sm text-gray-800 whitespace-pre-wrap">{openReturn.justification}</p>
                </div>
                <div className="bg-white rounded-xl border p-3" style={{ borderColor: '#fde68a' }}>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 mb-1">Changes required</p>
                  <p className="text-sm text-gray-800 whitespace-pre-wrap">{openReturn.changesRequired}</p>
                </div>
              </div>
              {canUpload && (
                <p className="text-xs mt-3" style={{ color: '#92400e' }}>
                  Update the evidence below — remove documents that need replacing and upload new ones — then
                  resubmit. Approval restarts from step 1 with the same approvers.
                </p>
              )}
            </div>
            {canUpload && (
              <button
                onClick={() => { setModalError(null); setShowResubmit(true) }}
                disabled={activeDocs.length === 0}
                className="px-4 py-2 rounded-lg text-sm font-semibold text-white flex-shrink-0 disabled:opacity-40"
                style={{ background: '#b45309' }}
                title={activeDocs.length === 0 ? 'Add at least one evidence document first' : undefined}
              >
                Resubmit for approval
              </button>
            )}
          </div>
        </div>
      )}

      {/* Step 1 — Evidence documents */}
      <div className="bg-white rounded-2xl border p-5 mb-4" style={{ borderColor: '#e5e7eb' }}>
        <h3 className="text-sm font-semibold text-gray-900 mb-1">Step 1 — Evidence documents</h3>
        <p className="text-xs text-gray-500 mb-4">Uploaded by the QA department (Trainer/Trainee).</p>

        {loadingDocs ? (
          <SkeletonRows rows={3} label="Loading documents" />
        ) : activeDocs.length === 0 ? (
          <p className="text-xs text-gray-400 mb-3">No evidence documents uploaded yet.</p>
        ) : (
          <div className="flex flex-wrap gap-2 mb-4">
            {activeDocs.map((doc) => (
              <div
                key={doc.id}
                className="flex items-center gap-2 px-3 py-2 rounded-lg border group cursor-pointer hover:shadow-sm transition-shadow"
                style={{ borderColor: '#e5e7eb', background: '#fafafa', maxWidth: '220px' }}
                onClick={() => handleView(doc.id, doc.fileName)}
                title={`Click to view — ${doc.description}`}
              >
                <span className="flex-shrink-0 text-gray-500"><Icon name={FILE_ICONS[doc.fileType] ?? 'paperclip'} size={16} /></span>
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-medium text-gray-800 truncate" title={doc.fileName}>{doc.fileName}</div>
                  <div className="text-xs text-gray-400 truncate" title={doc.description}>{doc.description}</div>
                  <div className="text-xs text-gray-300">{formatDate(doc.uploadedAt)} · {doc.uploadedBy.name}</div>
                </div>
                {canEditDocs && (
                  <button
                    onClick={(e) => { e.stopPropagation(); setRemoveTarget(doc) }}
                    aria-label={`Remove ${doc.fileName}`}
                    title="Remove this document"
                    className="flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-gray-400 hover:text-red-600 hover:bg-red-50"
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                    </svg>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {removedDocs.length > 0 && (
          <div className="mb-4">
            <button
              onClick={() => setShowRemovedDocs((v) => !v)}
              className="text-xs font-medium text-gray-500 hover:text-gray-700"
            >
              {showRemovedDocs ? '▾' : '▸'} Removed documents ({removedDocs.length})
            </button>
            {showRemovedDocs && (
              <ul className="mt-2 flex flex-col gap-1.5">
                {removedDocs.map((doc) => (
                  <li key={doc.id} className="text-xs px-3 py-2 rounded-lg border" style={{ borderColor: '#f3f4f6', background: '#fafafa' }}>
                    <button onClick={() => handleView(doc.id, doc.fileName)} className="line-through text-gray-500 hover:text-gray-700">
                      {doc.fileName}
                    </button>
                    <span className="text-gray-400"> — uploaded {formatDate(doc.uploadedAt)} by {doc.uploadedBy.name}; removed {formatDate(doc.removedAt!)} by {doc.removedBy?.name ?? '—'}</span>
                    {doc.removedReason && <div className="text-gray-500 italic mt-0.5">Reason: {doc.removedReason}</div>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {canEditDocs && (
          <div className="flex flex-col gap-2 p-3 rounded-lg border" style={{ borderColor: '#e5e7eb', background: '#fafafa' }}>
            <p className="text-xs font-medium text-gray-600">Upload evidence document</p>
            <input
              type="text"
              placeholder="Description (e.g. Bench worksheet 30-Jun-2026)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border text-xs outline-none"
              style={{ borderColor: '#e5e7eb', background: '#fff' }}
            />
            <div className="flex items-center gap-2">
              <input
                id="detail-file-input"
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.mp4,.mov,.webm"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="text-xs text-gray-500 flex-1"
              />
              <button
                onClick={handleUpload}
                disabled={uploading || !file || !description.trim()}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-white flex-shrink-0 disabled:opacity-40"
                style={{ background: '#2d6a4f' }}
              >
                {uploading ? 'Uploading...' : 'Upload'}
              </button>
            </div>
            <p className="text-xs text-gray-400">Accepted: PDF, JPG, PNG, video (MP4, MOV, WEBM) · Max 100MB</p>
          </div>
        )}

        {canUpload && qual.signatories[0]?.status === 'PENDING' && !qual.signatories[0]?.assignedTo && (
          hasEvidence ? (
            <div className="flex flex-col gap-2 p-3 mt-3 rounded-lg border" style={{ borderColor: '#e5e7eb', background: '#fafafa' }}>
              <p className="text-xs font-medium text-gray-600">
                {isReviewer ? 'Assign QA reviewer (QA department Trainer)' : 'Assign QC sign-off approver'}
              </p>
              <p className="text-xs text-gray-400">Once assigned, the approver cannot be changed.</p>
              <div className="flex items-center gap-2">
                <select
                  value={qcAssigneeId}
                  onChange={(e) => setQcAssigneeId(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-lg border text-xs outline-none"
                  style={{ borderColor: '#e5e7eb', background: '#fff' }}
                >
                  <option value="">
                    {isReviewer ? 'Select a QA department trainer...' : 'Select a QC department trainer...'}
                  </option>
                  {step1Choices.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} ({p.employeeId})</option>
                  ))}
                </select>
                <button
                  onClick={handleAssignQc}
                  disabled={assigningQc || !qcAssigneeId}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-white flex-shrink-0 disabled:opacity-40"
                  style={{ background: '#2d6a4f' }}
                >
                  {assigningQc ? 'Assigning...' : 'Assign'}
                </button>
              </div>
            </div>
          ) : (
            <p className="text-xs mt-3" style={{ color: '#ca8a04' }}>
              Upload at least one evidence document before assigning {isReviewer ? 'the QA reviewer' : 'a QC sign-off approver'}.
            </p>
          )
        )}
      </div>

      {/* Steps 2 & 3 — signatory chain */}
      {qual.signatories.map((s) => {
        const isCurrent = nextStep?.id === s.id
        return (
          <div key={s.id} className="bg-white rounded-2xl border p-5 mb-4" style={{ borderColor: '#e5e7eb' }}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-gray-900 mb-1">
                  Step {s.stepOrder + 1} — {isReviewer
                    ? REVIEWER_STEP_LABEL
                    : STEP_LABELS[s.requiredRole] ?? s.requiredRole.replace(/_/g, ' ')}
                </h3>
                <div
                  className="inline-block px-2 py-1 rounded-lg text-xs"
                  style={{
                    background: s.status === 'SIGNED'   ? '#f0fdf4'
                              : s.status === 'REJECTED' ? '#fef2f2'
                              : '#fafafa',
                    color:      s.status === 'SIGNED'   ? '#166534'
                              : s.status === 'REJECTED' ? '#dc2626'
                              : '#6b7280',
                  }}
                >
                  {s.status === 'SIGNED'
                    ? `✓ Signed by ${s.signedBy?.name} · ${formatDate(s.signedAt!)}`
                    : s.status === 'REJECTED'
                    ? (isReturned && openReturn?.stepOrder === s.stepOrder ? '↩ Returned for changes' : '✗ Rejected')
                    : s.assignedTo
                    ? `⏳ Pending · Assigned to ${s.assignedTo.name}`
                    : '⏳ Pending · Not yet assigned'}
                </div>
                {s.justification && (s.status === 'SIGNED' || s.status === 'REJECTED') && (
                  <p className="text-xs italic text-gray-500 mt-1">&quot;{s.justification}&quot;</p>
                )}
                {isCurrent && s.stepOrder === 1 && !hasEvidence && (
                  <p className="text-xs mt-2" style={{ color: '#ca8a04' }}>
                    Upload at least one evidence document before this step can be signed.
                  </p>
                )}
              </div>

              {isCurrent && (
                <div className="flex items-center gap-2 flex-shrink-0">
                  {canApproveNextStep && (
                    <button
                      onClick={() => { setModalError(null); setShowSignModal(true) }}
                      className="px-3 py-1.5 rounded-lg border text-xs font-medium"
                      style={{ borderColor: '#bbf7d0', color: '#166534' }}
                    >
                      Approve
                    </button>
                  )}
                  {isAssignedApprover && qual.status === 'IN_PROGRESS' && (
                    <>
                      <button
                        onClick={() => { setModalError(null); setShowReturnModal(true) }}
                        className="px-3 py-1.5 rounded-lg border text-xs font-medium"
                        style={{ borderColor: '#fcd34d', color: '#b45309' }}
                      >
                        Return for changes
                      </button>
                      <button
                        onClick={() => { setModalError(null); setShowRejectModal(true) }}
                        className="px-3 py-1.5 rounded-lg border text-xs font-medium"
                        style={{ borderColor: '#fecaca', color: '#dc2626' }}
                      >
                        Reject – not competent
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        )
      })}

      {/* Return history — earlier return/resubmit cycles */}
      {pastReturns.length > 0 && (
        <div className="bg-white rounded-2xl border p-5 mb-4" style={{ borderColor: '#e5e7eb' }}>
          <h3 className="text-sm font-semibold text-gray-900 mb-3">Return history</h3>
          <ol className="flex flex-col gap-3">
            {pastReturns.map((r) => (
              <li key={r.id} className="text-xs rounded-xl border p-3" style={{ borderColor: '#f3f4f6', background: '#fafafa' }}>
                <div className="text-gray-700">
                  <span className="font-semibold">Returned</span> by {r.returnedBy.name} at {stepName(r.stepOrder)} · {formatDate(r.returnedAt)}
                </div>
                <div className="mt-1 text-gray-600"><span className="text-gray-400">Justification:</span> {r.justification}</div>
                <div className="text-gray-600"><span className="text-gray-400">Changes required:</span> {r.changesRequired}</div>
                <div className="mt-1.5 text-gray-700">
                  <span className="font-semibold">Resubmitted</span> by {r.resolvedBy?.name ?? '—'} · {formatDate(r.resolvedAt!)}
                  {r.resubmitNote && <span className="text-gray-600"> — “{r.resubmitNote}”</span>}
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* Sign modal */}
      <ApprovalSignModal
        isOpen={showSignModal}
        title={`Sign off — ${qual.person.name}`}
        description={isReviewer
          ? `Confirm that ${qual.person.name} is competent to review analytical data (${subject.name}). Approving qualifies them.`
          : `Confirm that ${qual.person.name} has demonstrated competency on ${subject.name}.`}
        error={modalError}
        loading={actionLoading}
        onConfirm={handleSign}
        onCancel={() => { setShowSignModal(false); setModalError(null) }}
        nextApproverOptions={!isReviewer && !isLastPendingStep && !followingStepAssigned ? eligibleQa : undefined}
        nextApproverLabel="Select the QA department Trainer for final approval"
      />

      {/* Reject – not competent (final; password = e-signature) */}
      <ApprovalSignModal
        isOpen={showRejectModal}
        title={`Reject – not competent — ${qual.person.name}`}
        description={`This closes the record as Not Yet Competent. It cannot be resubmitted; a new qualification would be needed. The person and the record's creator are notified.`}
        error={modalError}
        loading={actionLoading}
        onConfirm={(justification, password) => handleReject(justification, password)}
        onCancel={() => { setShowRejectModal(false); setModalError(null) }}
        confirmLabel="Reject"
        confirmColor="#dc2626"
      />

      {/* Return for changes */}
      <ReturnForChangesModal
        isOpen={showReturnModal}
        personName={qual.person.name}
        stepLabel={nextStep ? stepName(nextStep.stepOrder) : ''}
        error={modalError}
        loading={actionLoading}
        onConfirm={handleReturn}
        onCancel={() => { setShowReturnModal(false); setModalError(null) }}
      />

      {/* Resubmit after changes */}
      <JustificationModal
        isOpen={showResubmit}
        title="Resubmit for approval"
        description="Describe what was changed. All sign-off steps reset and approval restarts from step 1 with the same approvers, who are notified."
        onConfirm={handleResubmit}
        onCancel={() => { setShowResubmit(false); setModalError(null) }}
        loading={actionLoading}
        error={modalError}
      />

      {/* Remove an evidence document */}
      <JustificationModal
        isOpen={!!removeTarget}
        title={`Remove document — ${removeTarget?.fileName ?? ''}`}
        description="The document is removed from the active evidence but kept in the record history and audit trail. Give the reason for removal."
        onConfirm={handleRemoveDoc}
        onCancel={() => setRemoveTarget(null)}
        loading={actionLoading}
      />

      {/* Document viewer modal */}      {/* Document viewer modal */}
      {viewingUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4" style={{ background: 'rgba(0,0,0,0.7)' }}>
          <div className="bg-white rounded-2xl overflow-hidden shadow-2xl" style={{ width: '90vw', height: '85vh', maxWidth: '900px' }}>
            <div className="flex items-center justify-between px-4 py-3 border-b" style={{ borderColor: '#e5e7eb' }}>
              <span className="text-sm font-medium text-gray-900">{viewingName}</span>
              <div className="flex items-center gap-2">
                <a href={viewingUrl} target="_blank" rel="noreferrer" className="px-3 py-1.5 rounded-lg text-xs font-medium text-white" style={{ background: '#2d6a4f' }}>
                  Open in new tab ↗
                </a>
                <button onClick={() => { setViewingUrl(null); setViewingName('') }} className="px-3 py-1.5 rounded-lg text-xs border font-medium" style={{ borderColor: '#e5e7eb', color: '#374151' }}>
                  Close
                </button>
              </div>
            </div>
            <div className="w-full h-full">
              {viewingName.toLowerCase().endsWith('.pdf') ? (
                <iframe src={viewingUrl} className="w-full" style={{ height: 'calc(85vh - 52px)' }} title={viewingName} />
              ) : VIDEO_EXT.test(viewingName) ? (
                <div className="flex items-center justify-center h-full p-8">
                  <video src={viewingUrl} controls className="max-w-full max-h-full rounded-lg" />
                </div>
              ) : (
                <div className="flex items-center justify-center h-full p-8">
                  <img src={viewingUrl} alt={viewingName} className="max-w-full max-h-full object-contain rounded-lg" />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </>
  )
}
