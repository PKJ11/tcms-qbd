// Qualification types — shared by server and client code (no 'use server').
//
// ANALYST  — technique competency of an analyst: evidence → QC Trainer
//            sign-off → QA Trainer final approval.
// REVIEWER — Analytical Data Review qualification of a person of any department:
//            evidence → one QA Trainer sign-off. Carries no technique.

export type QualificationKind = 'ANALYST' | 'REVIEWER'

export const REVIEWER_SUBJECT = {
  name: 'Analytical Data Review',
  code: 'ADR',
} as const

export const KIND_META: Record<QualificationKind, {
  label:      string   // "Analyst qualification"
  plural:     string   // "Analyst qualifications"
  listPath:   string
  newPath:    string
}> = {
  ANALYST: {
    label:    'Analyst qualification',
    plural:   'Analyst qualifications',
    listPath: '/qualifications/analyst',
    newPath:  '/qualifications/new',
  },
  REVIEWER: {
    label:    'Reviewer qualification',
    plural:   'Reviewer qualifications',
    listPath: '/qualifications/reviewer',
    newPath:  '/qualifications/new?type=reviewer',
  },
}

export function parseKind(v: string | null | undefined): QualificationKind {
  return String(v ?? '').toUpperCase() === 'REVIEWER' ? 'REVIEWER' : 'ANALYST'
}

// What the record qualifies the person on — the technique for an analyst
// qualification, "Analytical Data Review" for a reviewer qualification.
export function qualificationSubject(q: {
  technique: { name: string; code: string } | null
}): { name: string; code: string } {
  return q.technique ?? REVIEWER_SUBJECT
}
