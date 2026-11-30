import type { AppRole } from '@prisma/client'

export type SessionUser = { roles: AppRole[] }

export function hasRole(user: SessionUser, role: AppRole): boolean {
  return user.roles.includes(role)
}

export function hasAnyRole(user: SessionUser, roles: AppRole[]): boolean {
  return roles.some((r) => user.roles.includes(r))
}

export const PERMISSIONS = {
  MANAGE_USERS:         ['ADMINISTRATOR'],
  MANAGE_ORG:           ['ADMINISTRATOR'],
  AUTHOR_CONTENT:       ['TRAINER', 'GUEST_TRAINER'],
  ASSIGN_TRAINING:      ['TRAINER', 'GUEST_TRAINER'],
  APPROVE_CONTENT:      ['TRAINER', 'GUEST_TRAINER'],
  MANAGE_REFRESHER:     ['TRAINER', 'GUEST_TRAINER'],
  MANAGE_DEFAULT_TOPICS:  ['TRAINER', 'GUEST_TRAINER'],
  MANAGE_QUALIFICATIONS: ['TRAINER', 'GUEST_TRAINER'],
  ATTEND_TRAINING:      ['TRAINEE'],
  VIEW_REPORTS:         ['ADMINISTRATOR', 'VIEWER', 'TRAINER', 'GUEST_TRAINER'],
  // Reports module (menu + /reports pages). Administrator and Guest Trainer excluded per OQ 8.1.8.
  VIEW_REPORTS_MODULE:  ['VIEWER', 'TRAINER'],
  // Audit Trail (menu + /audit-trail page, read-only) is available to every user (OQ review, Nov 2026).
  VIEW_AUDIT_TRAIL:     ['ADMINISTRATOR', 'VIEWER', 'TRAINER', 'GUEST_TRAINER', 'TRAINEE', 'CONTRACTUAL_EMPLOYEE'],
  VIEW_PERSONNEL:       ['ADMINISTRATOR', 'VIEWER'],
  VIEW_QUALIFICATIONS:  ['TRAINER', 'GUEST_TRAINER', 'VIEWER'],
} as const satisfies Record<string, AppRole[]>

export type Permission = keyof typeof PERMISSIONS

export function can(user: SessionUser, permission: Permission): boolean {
  return hasAnyRole(user, PERMISSIONS[permission] as AppRole[])
}

// ── Qualification workflow: department-scoped authorization ────────
// QA department Trainer/Trainee create techniques & qualifications and
// upload evidence. QC department Trainer signs step 1. QA department
// Trainer signs the final step 2.

export type QualificationUser = SessionUser & { departmentCode: string }

export function canManageQualifications(user: QualificationUser): boolean {
  return user.departmentCode === 'QA' && hasAnyRole(user, ['TRAINER', 'TRAINEE'])
}

export function canSignQcStep(user: QualificationUser): boolean {
  return user.departmentCode === 'QC' && hasRole(user, 'TRAINER')
}

export function canSignQaStep(user: QualificationUser): boolean {
  return user.departmentCode === 'QA' && hasRole(user, 'TRAINER')
}

// Reviewer (Analytical Data Review) qualifications — their records, list,
// card and report — are visible only to the Viewer and QA department people.
export function canViewReviewerQualifications(user: QualificationUser): boolean {
  return hasRole(user, 'VIEWER') || user.departmentCode === 'QA'
}

// Archived report data (records of deactivated users) — QA department
// Trainer/Trainee and the Viewer only.
export function canViewArchive(user: QualificationUser): boolean {
  return (
    hasRole(user, 'VIEWER') ||
    (user.departmentCode === 'QA' && hasAnyRole(user, ['TRAINER', 'TRAINEE']))
  )
}

// Viewers only monitor: anyone holding the Viewer role is never assigned
// trainings (even with another role) and has no "My Training".
export function isViewer(user: SessionUser): boolean {
  return hasRole(user, 'VIEWER')
}
// Prisma person filter: people who may receive trainings
export const ASSIGNABLE_PERSON = { roles: { none: { role: 'VIEWER' as const } } }

export const ROLE_LABELS: Record<AppRole, string> = {
  ADMINISTRATOR:        'Administrator',
  VIEWER:               'Viewer',
  TRAINER:              'Trainer',
  TRAINEE:              'Trainee',
  GUEST_TRAINER:        'Guest Trainer',
  CONTRACTUAL_EMPLOYEE: 'Contractual Employee',
}

export const ROLE_DESCRIPTIONS: Record<AppRole, string> = {
  ADMINISTRATOR:        'Have rights of user management',
  VIEWER:               'Have rights of view only',
  TRAINER:              'Can prepare training material and assign trainings',
  TRAINEE:              'Have rights to attend trainings',
  GUEST_TRAINER:        'External trainer, have rights to provide trainings',
  CONTRACTUAL_EMPLOYEE: 'Have rights of Trainee only — Contractual employees cannot be assigned Trainer access',
}

export const ROLE_COLORS: Record<AppRole, { bg: string; color: string }> = {
  ADMINISTRATOR:        { bg: '#fef2f2', color: '#dc2626' },
  VIEWER:                { bg: '#fefce8', color: '#854d0e' },
  TRAINER:               { bg: '#f5f3ff', color: '#6d28d9' },
  TRAINEE:               { bg: '#f0fdf4', color: '#166534' },
  GUEST_TRAINER:         { bg: '#fff7ed', color: '#c2410c' },
  CONTRACTUAL_EMPLOYEE:  { bg: '#eff6ff', color: '#1d4ed8' },
}
