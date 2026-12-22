'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { JustificationModal } from '@/components/JustificationModal'
import { TransferTrainingModal } from '@/components/personnel/TransferTrainingModal'
import { CalendarHandoverModal, checkCalendarHandover, type HandoverInfo } from '@/components/personnel/CalendarHandoverModal'
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from '@/lib/permissions'
import type { AppRole } from '@/lib/types'
import { isManagerOptional, MANAGER_REQUIRED_MESSAGE } from '@/modules/personnel/schema'

interface Section    { id: string; name: string; code: string }
interface Unit       { id: string; name: string; code: string; sections: Section[] }
interface Department { id: string; name: string; code: string; units: Unit[] }
interface Manager    { id: string; name: string; designation: string }

interface Person {
  id:           string
  name:         string
  roles:        AppRole[]
  designation:  string
  email:        string
  joiningDate:  string // yyyy-mm-dd, or '' if not set
  departmentId: string
  unitId:       string
  sectionId:    string
  managerId:    string
}

interface Props {
  person:      Person
  departments: Department[]
}

const QBD_ROLES: AppRole[]         = ['ADMINISTRATOR', 'VIEWER', 'TRAINER', 'TRAINEE']
// Contractual employees may only ever be Trainees — no Trainer access.
const CONTRACTUAL_ROLES: AppRole[] = ['TRAINEE']

export function EditPersonForm({ person, departments }: Props) {
  const router = useRouter()

  const employeeType: 'QBD' | 'GUEST' | 'CONTRACTUAL' = person.roles.includes('GUEST_TRAINER')
    ? 'GUEST'
    : person.roles.includes('CONTRACTUAL_EMPLOYEE')
    ? 'CONTRACTUAL'
    : 'QBD'

  const editableInitialRoles = person.roles.filter(
    (r) => r !== 'GUEST_TRAINER' && r !== 'CONTRACTUAL_EMPLOYEE'
  )

  const [roles, setRoles] = useState<AppRole[]>(editableInitialRoles)
  const [designation,  setDesignation]  = useState(person.designation)
  const [email,        setEmail]        = useState(person.email)
  const [joiningDate,  setJoiningDate]  = useState(person.joiningDate)
  const [departmentId, setDepartmentId] = useState(person.departmentId)
  const [unitId,       setUnitId]       = useState(person.unitId)
  const [sectionId,    setSectionId]    = useState(person.sectionId)
  const [managerId,    setManagerId]    = useState(person.managerId)

  const [units,    setUnits]    = useState<Unit[]>([])
  const [sections, setSections] = useState<Section[]>([])
  const [managers, setManagers] = useState<Manager[]>([])

  const [modalOpen, setModalOpen] = useState(false)
  const [loading,   setLoading]   = useState(false)
  const [error,     setError]     = useState<string | null>(null)
  const [success,   setSuccess]   = useState<string | null>(null)

  const [transferModalOpen, setTransferModalOpen] = useState(false)
  const [pendingTopicIds,   setPendingTopicIds]   = useState<string[]>([])
  const [pendingDueDate,    setPendingDueDate]    = useState('')
  // Training Calendar owner hand-over (when this change ends their owner role)
  const [handover,          setHandover]          = useState<HandoverInfo | null>(null)
  const [replacementId,     setReplacementId]     = useState<string | null | undefined>(undefined)

  // Initialise unit/section pickers from the person's current department/unit
  useEffect(() => {
    const dept = departments.find((d) => d.id === departmentId)
    setUnits(dept?.units ?? [])
  }, [departmentId, departments])

  useEffect(() => {
    const dept = departments.find((d) => d.id === departmentId)
    const unit = dept?.units.find((u) => u.id === unitId)
    setSections(unit?.sections ?? [])
  }, [unitId, departmentId, departments])

  // Fetch potential managers: Administrators and Trainers of the selected
  // department, plus every active Viewer from any department. The person
  // being edited is never offered as their own manager.
  useEffect(() => {
    if (!departmentId) {
      setManagers([])
      return
    }

    let cancelled = false

    async function fetchManagers() {
      const deptParams   = new URLSearchParams({ departmentId, isActive: 'true' })
      const viewerParams = new URLSearchParams({ role: 'VIEWER', isActive: 'true' })

      const [deptRes, viewerRes] = await Promise.all([
        fetch(`/api/personnel?${deptParams}`),
        fetch(`/api/personnel?${viewerParams}`),
      ])
      const [deptData, viewerData] = await Promise.all([deptRes.json(), viewerRes.json()])

      const managerRoles: AppRole[] = ['ADMINISTRATOR', 'TRAINER']
      const deptManagers: (Manager & { roles: AppRole[] })[] = (deptData.persons ?? []).filter(
        (p: { id: string; roles: AppRole[] }) =>
          p.id !== person.id && p.roles.some((r) => managerRoles.includes(r))
      )
      const viewers: Manager[] = (viewerData.persons ?? []).filter(
        (p: Manager) => p.id !== person.id
      )

      const seen   = new Set(deptManagers.map((m) => m.id))
      const merged = [...deptManagers, ...viewers.filter((v) => !seen.has(v.id))]
        .sort((a, b) => a.name.localeCompare(b.name))

      if (!cancelled) setManagers(merged)
    }

    fetchManagers()
    return () => { cancelled = true }
  }, [departmentId, person.id])

  function handleDepartmentChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const deptId = e.target.value
    setDepartmentId(deptId)
    setUnitId('')
    setSectionId('')
    setManagerId('')
  }

  function handleUnitChange(e: React.ChangeEvent<HTMLSelectElement>) {
    setUnitId(e.target.value)
    setSectionId('')
  }

  function toggleRole(role: AppRole) {
    setRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]
    )
  }

  const availableRoles = employeeType === 'QBD' ? QBD_ROLES : employeeType === 'CONTRACTUAL' ? CONTRACTUAL_ROLES : []

  // Reporting manager is compulsory unless the person has Viewer access
  const managerOptional = employeeType !== 'GUEST' && isManagerOptional(roles)

  async function handleSubmitClick(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSuccess(null)

    if (!designation.trim()) {
      setError('Designation is required.')
      return
    }
    if (!departmentId || !unitId) {
      setError('Department and Unit are required.')
      return
    }
    if (employeeType !== 'GUEST' && roles.length === 0) {
      setError('Select at least one role.')
      return
    }
    if (!managerOptional && !managerId) {
      setError(MANAGER_REQUIRED_MESSAGE)
      return
    }

    // Named on an approved Training Calendar and this change ends that? The
    // Admin first picks who takes over.
    setReplacementId(undefined)
    const info = await checkCalendarHandover(person.id, { departmentId, unitId, roles: buildFinalRoles() })
    if (info) {
      setHandover(info)
      return
    }
    continueAfterHandover()
  }

  function buildFinalRoles(): AppRole[] {
    return employeeType === 'GUEST'        ? ['GUEST_TRAINER'] :
           employeeType === 'CONTRACTUAL'  ? ['CONTRACTUAL_EMPLOYEE', ...roles] :
           roles
  }

  function continueAfterHandover() {
    const orgChanged =
      departmentId !== person.departmentId ||
      unitId       !== person.unitId ||
      sectionId    !== (person.sectionId || '')

    if (orgChanged) {
      setTransferModalOpen(true)
      return
    }

    setModalOpen(true)
  }

  function handleTransferContinue(selectedTopicIds: string[], dueDate: string) {
    setPendingTopicIds(selectedTopicIds)
    setPendingDueDate(dueDate)
    setTransferModalOpen(false)
    setModalOpen(true)
  }

  async function handleConfirm(justification: string, password?: string) {
    setModalOpen(false)
    setLoading(true)
    setError(null)

    const finalRoles: AppRole[] =
      employeeType === 'GUEST'        ? ['GUEST_TRAINER'] :
      employeeType === 'CONTRACTUAL'  ? ['CONTRACTUAL_EMPLOYEE', ...roles] :
      roles

    const res = await fetch(`/api/personnel/${person.id}`, {
      method:  'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({
        designation:  designation.trim(),
        email:        email.trim() || null,
        joiningDate:  joiningDate || null,
        roles:        finalRoles,
        departmentId,
        unitId,
        sectionId:    sectionId || undefined,
        managerId:    managerId || null,
        ...(replacementId !== undefined && { calendarReplacementId: replacementId }),
        justification,
        password,
      }),
    })

    const data = await res.json()

    if (!res.ok) {
      setLoading(false)
      setError(data.message ?? 'Could not update person. Please try again.')
      return
    }

    let successMessage = 'Person updated successfully.'

    if (pendingTopicIds.length > 0) {
      const assignRes = await fetch(`/api/personnel/${person.id}/scoped-trainings`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({
          topicIds:      pendingTopicIds,
          dueDate:       pendingDueDate,
          justification,
        }),
      })
      const assignData = await assignRes.json()

      if (!assignRes.ok) {
        setLoading(false)
        setError(
          `Person updated, but assigning trainings failed: ${assignData.message ?? 'unknown error'}`
        )
        return
      }

      successMessage += ` ${assignData.result.created} training(s) assigned.`
    }

    setPendingTopicIds([])
    setPendingDueDate('')
    setLoading(false)
    setSuccess(successMessage)
    router.refresh()
  }

  const inputClass = "w-full px-4 py-2.5 rounded-lg border text-sm outline-none transition-all"
  const inputStyle = { borderColor: '#d1d5db', background: '#fff' }

  return (
    <>
      <div
        className="bg-white rounded-2xl border p-6"
        style={{ borderColor: '#e5e7eb' }}
      >
        <h2 className="text-sm font-semibold text-gray-700 mb-4">
          Edit person details
        </h2>

        <form onSubmit={handleSubmitClick} className="flex flex-col gap-5">

          {/* Designation + Email */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">
                Designation <span className="text-red-500">*</span>
              </label>
              <input
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
                placeholder="Senior Analyst"
                className={inputClass}
                style={inputStyle}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">
                Email
                <span className="text-gray-400 font-normal ml-1">(optional)</span>
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="john@company.com"
                className={inputClass}
                style={inputStyle}
              />
            </div>
          </div>

          {/* Joining Date */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">
                Joining Date
                <span className="text-gray-400 font-normal ml-1">(optional)</span>
              </label>
              <input
                type="date"
                value={joiningDate}
                onChange={(e) => setJoiningDate(e.target.value)}
                className={inputClass}
                style={inputStyle}
              />
            </div>
          </div>

          {/* Roles */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">
              Role(s)
            </label>

            {employeeType === 'GUEST' ? (
              <div
                className="px-4 py-3 rounded-lg border text-sm"
                style={{ borderColor: '#e5e7eb', background: '#f9fafb' }}
              >
                <span className="font-medium" style={{ color: '#c2410c' }}>
                  {ROLE_LABELS.GUEST_TRAINER}
                </span>
                <p className="text-xs text-gray-500 mt-0.5">
                  Guest Trainer's role is fixed and cannot be changed here.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {availableRoles.map((role) => (
                  <label
                    key={role}
                    className="flex items-start gap-3 px-4 py-2.5 rounded-lg border cursor-pointer"
                    style={{
                      borderColor: roles.includes(role) ? '#2d6a4f' : '#e5e7eb',
                      background:  roles.includes(role) ? '#f0fdf4' : '#fff',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={roles.includes(role)}
                      onChange={() => toggleRole(role)}
                      className="w-4 h-4 mt-0.5 rounded border-gray-300 accent-green-700"
                    />
                    <div>
                      <div className="text-sm font-medium text-gray-800">
                        {ROLE_LABELS[role]}
                      </div>
                      <div className="text-xs text-gray-500">
                        {ROLE_DESCRIPTIONS[role]}
                      </div>
                    </div>
                  </label>
                ))}
                {employeeType === 'CONTRACTUAL' && (
                  <p className="text-xs text-gray-400 mt-1">
                    Also tagged as {ROLE_LABELS.CONTRACTUAL_EMPLOYEE} — this stays fixed.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Department + Unit + Section */}
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">
                Department <span className="text-red-500">*</span>
              </label>
              <select
                value={departmentId}
                onChange={handleDepartmentChange}
                className={inputClass}
                style={inputStyle}
              >
                <option value="">Select department</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">
                Unit <span className="text-red-500">*</span>
              </label>
              <select
                value={unitId}
                onChange={handleUnitChange}
                disabled={units.length === 0}
                className={inputClass}
                style={{
                  ...inputStyle,
                  opacity: units.length === 0 ? 0.5 : 1,
                  cursor:  units.length === 0 ? 'not-allowed' : 'auto',
                }}
              >
                <option value="">
                  {!departmentId ? 'Select a department first' : 'Select unit'}
                </option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">
                Section
                <span className="text-gray-400 font-normal ml-1">(optional)</span>
              </label>
              <select
                value={sectionId}
                onChange={(e) => setSectionId(e.target.value)}
                disabled={sections.length === 0}
                className={inputClass}
                style={{
                  ...inputStyle,
                  opacity: sections.length === 0 ? 0.5 : 1,
                  cursor:  sections.length === 0 ? 'not-allowed' : 'auto',
                }}
              >
                <option value="">
                  {!unitId
                    ? 'Select a unit first'
                    : sections.length === 0
                    ? 'This unit has no sections'
                    : 'No specific section'}
                </option>
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Manager */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">
              Reporting Manager
              {managerOptional
                ? <span className="text-gray-400 font-normal ml-1">(optional for Viewer access)</span>
                : <span className="text-red-500"> *</span>}
            </label>
            <select
              value={managerId}
              onChange={(e) => setManagerId(e.target.value)}
              disabled={!departmentId}
              className={inputClass}
              style={{
                ...inputStyle,
                opacity: departmentId ? 1 : 0.5,
                cursor:  departmentId ? 'auto' : 'not-allowed',
              }}
            >
              <option value="">
                {!departmentId
                  ? 'Select a department first'
                  : managers.length === 0
                  ? 'No managers available in this department'
                  : managerOptional ? 'No reporting manager' : 'Select reporting manager'}
              </option>
              {managers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} — {m.designation}
                </option>
              ))}
            </select>
            <p className="text-xs text-gray-400 mt-1">
              Shows active Administrators and Trainers of this department, and all active Viewers.
            </p>
          </div>

          {error && (
            <div
              className="text-sm px-4 py-3 rounded-lg border"
              style={{ background: '#fef2f2', borderColor: '#fecaca', color: '#dc2626' }}
            >
              {error}
            </div>
          )}

          {success && (
            <div
              className="text-sm px-4 py-3 rounded-lg border"
              style={{ background: '#f0fdf4', borderColor: '#bbf7d0', color: '#166534' }}
            >
              {success}
            </div>
          )}

          <div className="flex items-center justify-end">
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2 rounded-lg text-sm font-medium text-white"
              style={{ background: loading ? '#4a9e6f' : '#2d6a4f' }}
            >
              {loading ? 'Saving...' : 'Save changes'}
            </button>
          </div>
        </form>
      </div>

      <TransferTrainingModal
        isOpen={transferModalOpen}
        personId={person.id}
        targetDepartmentId={departmentId}
        targetUnitId={unitId}
        targetSectionId={sectionId}
        onContinue={handleTransferContinue}
        onCancel={() => setTransferModalOpen(false)}
      />

      {handover && (
        <CalendarHandoverModal
          personName={person.name}
          info={handover}
          onCancel={() => setHandover(null)}
          onConfirm={(id) => { setReplacementId(id); setHandover(null); continueAfterHandover() }}
        />
      )}

      <JustificationModal
        isOpen={modalOpen}
        title="Confirm person update"
        description="This will update the person's details, role(s), and/or organizational placement."
        onConfirm={handleConfirm}
        onCancel={() => {
          setModalOpen(false)
          setPendingTopicIds([])
          setPendingDueDate('')
        }}
        loading={loading}
        requirePassword
      />
    </>
  )
}
