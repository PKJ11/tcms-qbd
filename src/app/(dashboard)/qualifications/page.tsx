import { getSession }   from '@/lib/auth'
import { redirect }     from 'next/navigation'
import { prisma }       from '@/lib/prisma'
import {
  PERMISSIONS, hasAnyRole, canViewReviewerQualifications,
} from '@/lib/permissions'
import type { QualificationKind } from '@/modules/qualification/kinds'

// Qualification landing — choose Analyst or Reviewer qualification.
// Reviewer qualifications are visible only to the Viewer and QA department;
// everyone else goes straight to the analyst qualifications.
export default async function QualificationsLandingPage() {
  const session = await getSession()
  if (!session) redirect('/login')
  if (!canViewReviewerQualifications(session.user)) redirect('/qualifications/analyst')

  const isOrgWide = hasAnyRole(session.user, PERMISSIONS.VIEW_QUALIFICATIONS)

  // Org-wide counts (shown to org-wide roles only) + records awaiting the
  // current user's sign-off (shown to everyone who sees this page).
  const [statusCounts, awaitingMine] = await Promise.all([
    isOrgWide
      ? prisma.qualificationRecord.groupBy({
          by:     ['type', 'status'],
          where:  { person: { isActive: true } },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    prisma.qualificationRecord.groupBy({
      by:    ['type'],
      where: {
        status:      'IN_PROGRESS',
        signatories: { some: { status: 'PENDING', assignedToId: session.user.id } },
      },
      _count: { _all: true },
    }),
  ])

  const countOf = (type: QualificationKind, status: string) =>
    statusCounts.find((c) => c.type === type && c.status === status)?._count._all ?? 0
  const awaitingOf = (type: QualificationKind) =>
    awaitingMine.find((c) => c.type === type)?._count._all ?? 0

  return (
    <div className="min-h-screen p-6" style={{ background: '#f4f6f8' }}>
      <div className="max-w-6xl mx-auto">

        <div className="mb-8">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] mb-2" style={{ color: '#2d6a4f' }}>
            Scientist Qualifications
          </p>
          <h1 className="text-3xl font-bold text-gray-900 tracking-tight">
            Choose a qualification type
          </h1>
          <p className="text-sm text-gray-500 mt-2 max-w-2xl">
            Each type has its own workflow, sign-off chain, certificate and report.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <QualificationTypeCard
            href="/qualifications/analyst"
            eyebrow="Technique competency"
            title="Analyst Qualification"
            tagline="Qualify an analyst on an analytical technique."
            gradient="linear-gradient(135deg, #12291d 0%, #1f4d38 45%, #2d6a4f 75%, #40916c 100%)"
            accent="#2d6a4f"
            accentSoft="#ecfdf5"
            icon={<FlaskIcon />}
            steps={['Evidence upload', 'QC Trainer sign-off', 'QA Trainer approval']}
            facts={[
              { label: 'Qualifies',      value: 'Analysts, on a selected technique' },
              { label: 'Prepared by',    value: 'QA Trainer / Trainee' },
              { label: 'Signed off by',  value: 'QC Trainer, then QA Trainer' },
            ]}
            stats={isOrgWide ? [
              { label: 'In progress', value: countOf('ANALYST', 'IN_PROGRESS') },
              { label: 'Qualified',   value: countOf('ANALYST', 'APPROVED') },
            ] : null}
            awaiting={awaitingOf('ANALYST')}
            cta="Open analyst qualifications"
          />

          <QualificationTypeCard
            href="/qualifications/reviewer"
            eyebrow="Analytical Data Review"
            title="Reviewer Qualification"
            tagline="Qualify QA personnel to review analytical data."
            gradient="linear-gradient(135deg, #14123a 0%, #27236f 45%, #3730a3 75%, #6366f1 100%)"
            accent="#3730a3"
            accentSoft="#eef2ff"
            icon={<ReviewIcon />}
            restricted
            steps={['Evidence upload', 'QA Trainer review sign-off']}
            facts={[
              { label: 'Qualifies',      value: 'QA department personnel' },
              { label: 'Prepared by',    value: 'QA Trainer / Trainee' },
              { label: 'Signed off by',  value: 'One selected QA Trainer' },
            ]}
            stats={isOrgWide ? [
              { label: 'In progress', value: countOf('REVIEWER', 'IN_PROGRESS') },
              { label: 'Qualified',   value: countOf('REVIEWER', 'APPROVED') },
            ] : null}
            awaiting={awaitingOf('REVIEWER')}
            cta="Open reviewer qualifications"
          />
        </div>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────

function QualificationTypeCard({
  href, eyebrow, title, tagline, gradient, accent, accentSoft, icon,
  restricted = false, steps, facts, stats, awaiting, cta,
}: {
  href:        string
  eyebrow:     string
  title:       string
  tagline:     string
  gradient:    string
  accent:      string
  accentSoft:  string
  icon:        React.ReactNode
  restricted?: boolean
  steps:       string[]
  facts:       { label: string; value: string }[]
  stats:       { label: string; value: number }[] | null
  awaiting:    number
  cta:         string
}) {
  return (
    <a
      href={href}
      className="group relative flex flex-col bg-white rounded-3xl border overflow-hidden transition-all duration-300 hover:-translate-y-1 focus:outline-none focus-visible:ring-2"
      style={{
        borderColor: '#e5e7eb',
        boxShadow:   '0 1px 2px rgba(16,24,40,0.04), 0 8px 24px -12px rgba(16,24,40,0.10)',
      }}
    >
      {/* Hero band */}
      <div className="relative px-7 pt-7 pb-8 overflow-hidden" style={{ background: gradient }}>
        {/* Decorative rings */}
        <svg
          aria-hidden="true"
          className="absolute -right-16 -top-16 opacity-[0.16] transition-transform duration-500 group-hover:scale-110"
          width="260" height="260" viewBox="0 0 260 260" fill="none"
        >
          <circle cx="130" cy="130" r="128" stroke="white" strokeWidth="1.5" />
          <circle cx="130" cy="130" r="96"  stroke="white" strokeWidth="1.5" />
          <circle cx="130" cy="130" r="64"  stroke="white" strokeWidth="1.5" />
        </svg>

        <div className="relative flex items-start justify-between gap-4">
          <div
            className="w-14 h-14 rounded-2xl flex items-center justify-center text-white"
            style={{
              background: 'rgba(255,255,255,0.14)',
              border:     '1px solid rgba(255,255,255,0.25)',
              boxShadow:  'inset 0 1px 0 rgba(255,255,255,0.2)',
            }}
          >
            {icon}
          </div>

          <div className="flex flex-col items-end gap-2">
            {restricted && (
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold text-white"
                style={{ background: 'rgba(255,255,255,0.14)', border: '1px solid rgba(255,255,255,0.25)' }}
              >
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <rect x="4" y="11" width="16" height="10" rx="2" />
                  <path d="M8 11V7a4 4 0 018 0v4" />
                </svg>
                QA &amp; Viewer only
              </span>
            )}
            {awaiting > 0 && (
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold"
                style={{ background: '#fff', color: accent }}
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: '#f59e0b' }} />
                {awaiting} awaiting your sign-off
              </span>
            )}
          </div>
        </div>

        <p className="relative mt-6 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/70">
          {eyebrow}
        </p>
        <h2 className="relative mt-1 text-2xl font-bold text-white tracking-tight">{title}</h2>
        <p className="relative mt-1.5 text-sm text-white/80">{tagline}</p>
      </div>

      {/* Body */}
      <div className="flex-1 flex flex-col px-7 py-6">
        {/* Workflow pipeline */}
        <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 mb-3">Workflow</p>
        <ol className="flex items-center gap-2 flex-wrap mb-6">
          {steps.map((step, i) => (
            <li key={step} className="flex items-center gap-2">
              <span
                className="inline-flex items-center gap-2 pl-1 pr-3 py-1 rounded-full text-xs font-medium"
                style={{ background: accentSoft, color: accent }}
              >
                <span
                  className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold text-white"
                  style={{ background: accent }}
                >
                  {i + 1}
                </span>
                {step}
              </span>
              {i < steps.length - 1 && (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#d1d5db" strokeWidth="2.5">
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              )}
            </li>
          ))}
          <li className="flex items-center gap-2">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#d1d5db" strokeWidth="2.5">
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium"
              style={{ background: '#fffbeb', color: '#92400e' }}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <circle cx="12" cy="8" r="6" /><path d="M15.477 12.89L17 22l-5-3-5 3 1.523-9.11" />
              </svg>
              Certificate
            </span>
          </li>
        </ol>

        {/* Facts */}
        <dl className="grid grid-cols-1 gap-2.5 mb-6">
          {facts.map((f) => (
            <div key={f.label} className="flex items-baseline gap-3 text-sm">
              <dt className="w-28 flex-shrink-0 text-gray-400">{f.label}</dt>
              <dd className="text-gray-800 font-medium">{f.value}</dd>
            </div>
          ))}
        </dl>

        {/* Stats */}
        {stats && (
          <div className="grid grid-cols-2 gap-3 mb-6">
            {stats.map((st) => (
              <div key={st.label} className="rounded-2xl border px-4 py-3" style={{ borderColor: '#f0f1f3', background: '#fafbfc' }}>
                <div className="text-2xl font-bold text-gray-900 tabular-nums">{st.value}</div>
                <div className="text-xs text-gray-500 mt-0.5">{st.label}</div>
              </div>
            ))}
          </div>
        )}

        {/* CTA */}
        <div
          className="mt-auto flex items-center justify-between pt-5 border-t text-sm font-semibold"
          style={{ borderColor: '#f0f1f3', color: accent }}
        >
          {cta}
          <span
            className="w-9 h-9 rounded-full flex items-center justify-center text-white transition-transform duration-300 group-hover:translate-x-1"
            style={{ background: accent }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </span>
        </div>
      </div>
    </a>
  )
}

function FlaskIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 3h6" />
      <path d="M10 3v6.5L4.6 18.2A2 2 0 006.3 21h11.4a2 2 0 001.7-2.8L14 9.5V3" />
      <path d="M7.5 15h9" />
    </svg>
  )
}

function ReviewIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h4" />
      <path d="M14 3v5h5" />
      <path d="M19 8v2" />
      <circle cx="16.5" cy="16.5" r="3.5" />
      <path d="M19 19l2.5 2.5" />
      <path d="M8.5 9h3M8.5 13h2" />
    </svg>
  )
}
