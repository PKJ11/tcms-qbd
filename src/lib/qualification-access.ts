import {
  PERMISSIONS, hasAnyRole, canViewReviewerQualifications,
  type SessionUser, type QualificationUser,
} from '@/lib/permissions'

// Trainers, Guest Trainers and the Viewer see qualification records organisation-wide.
// Everyone else (Trainee / Contractual Employee) sees only the records that concern
// them: their own qualification, records they created (QA trainee prepares the
// qualification of a QC analyst), records they supervise, or records they sign off.
export function hasOrgWideQualificationAccess(user: SessionUser): boolean {
  return hasAnyRole(user, PERMISSIONS.VIEW_QUALIFICATIONS)
}

// List scopes a restricted user may not use.
export const ORG_WIDE_SCOPES = ['all', 'reportees', 'team'] as const

interface QualificationParties {
  type?:       string   // 'ANALYST' | 'REVIEWER' — absent means ANALYST
  person:      { id: string }
  initiatedBy: { id: string }
  supervisor:  { id: string } | null
  signatories: { signedBy: { id: string } | null; assignedTo: { id: string } | null }[]
}

export function canViewQualificationRecord(
  user: QualificationUser & { id: string },
  qual: QualificationParties
): boolean {
  // Reviewer qualifications are restricted to the Viewer and QA department
  if (qual.type === 'REVIEWER' && !canViewReviewerQualifications(user)) return false
  if (hasOrgWideQualificationAccess(user)) return true
  const uid = user.id
  return (
    qual.person.id === uid ||
    qual.initiatedBy.id === uid ||
    qual.supervisor?.id === uid ||
    qual.signatories.some((s) => s.signedBy?.id === uid || s.assignedTo?.id === uid)
  )
}
