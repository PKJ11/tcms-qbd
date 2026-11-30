import { getSession }   from '@/lib/auth'
import { redirect }     from 'next/navigation'
import { prisma }       from '@/lib/prisma'
import {
  PERMISSIONS, hasAnyRole,
} from '@/lib/permissions'
import type { QualificationKind } from '@/modules/qualification/kinds'

// Qualification landing — choose Analyst or Reviewer qualification.
// Both cards are shown to every user, whatever their department.
export default async function QualificationsLandingPage() {
  const session = await getSession()
  if (!session) redirect('/login')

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
    <div className="p-6" style={{ background: '#f4f6f8' }}>
      <div className="max-w-5xl mx-auto">

        <div className="mb-5">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] mb-1" style={{ color: '#2d6a4f' }}>
            Scientist Qualifications
          </p>
          <h1 className="text-2xl font-bold text-gray-900 tracking-tight">
            Choose a qualification type
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Each type has its own workflow, sign-off chain, certificate and report.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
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
            tagline="Qualify a person to review analytical data."
            gradient="linear-gradient(135deg, #14123a 0%, #27236f 45%, #3730a3 75%, #6366f1 100%)"
            accent="#3730a3"
            accentSoft="#eef2ff"
            icon={<ReviewIcon />}
            steps={['Evidence upload', 'QA Trainer review sign-off']}
            facts={[
              { label: 'Qualifies',      value: 'Personnel of any department' },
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
  steps, facts, stats, awaiting, cta,
}: {
  href:        string
  eyebrow:     string
  title:       string
  tagline:     string
  gradient:    string
  accent:      string
  accentSoft:  string
  icon:        React.ReactNode
  steps:       string[]
  facts:       { label: string; value: string }[]
  stats:       { label: string; value: number }[] | null
  awaiting:    number
  cta:         string
}) {
  return (
    <a
      href={href}
      className="group relative flex flex-col bg-white rounded-2xl border overflow-hidden transition-all duration-300 hover:-translate-y-0.5 focus:outline-none focus-visible:ring-2"
      style={{
        borderColor: '#e5e7eb',
        boxShadow:   '0 1px 2px rgba(16,24,40,0.04), 0 8px 24px -12px rgba(16,24,40,0.10)',
      }}
    >
      {/* Hero band */}
      <div className="relative px-5 py-4 overflow-hidden" style={{ background: gradient }}>
        <svg
          aria-hidden="true"
          className="absolute -right-12 -top-12 opacity-[0.16] transition-transform duration-500 group-hover:scale-110"
          width="180" height="180" viewBox="0 0 260 260" fill="none"
        >
          <circle cx="130" cy="130" r="128" stroke="white" strokeWidth="1.5" />
          <circle cx="130" cy="130" r="96"  stroke="white" strokeWidth="1.5" />
          <circle cx="130" cy="130" r="64"  stroke="white" strokeWidth="1.5" />
        </svg>

        <div className="relative flex items-center gap-3">
          <div
            className="w-10 h-10 flex-shrink-0 rounded-xl flex items-center justify-center text-white"
            style={{ background: 'rgba(255,255,255,0.14)', border: '1px solid rgba(255,255,255,0.25)' }}
          >
            {icon}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/70">{eyebrow}</p>
            <h2 className="text-lg font-bold text-white tracking-tight leading-tight">{title}</h2>
          </div>
          {awaiting > 0 && (
            <span
              className="flex-shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold"
              style={{ background: '#fff', color: accent }}
            >
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: '#f59e0b' }} />
              {awaiting} awaiting your sign-off
            </span>
          )}
        </div>
        <p className="relative mt-2 text-xs text-white/80">{tagline}</p>
      </div>

      {/* Body */}
      <div className="flex-1 flex flex-col px-5 py-4">
        {/* Workflow pipeline */}
        <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 mb-2">Workflow</p>
        <ol className="flex items-center gap-1.5 flex-wrap mb-4">
          {steps.map((step, i) => (
            <li key={step} className="flex items-center gap-1.5">
              <span
                className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-0.5 rounded-full text-[11px] font-medium"
                style={{ background: accentSoft, color: accent }}
              >
                <span
                  className="w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-bold text-white"
                  style={{ background: accent }}
                >
                  {i + 1}
                </span>
                {step}
              </span>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#d1d5db" strokeWidth="2.5">
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </li>
          ))}
          <li>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium"
              style={{ background: '#fffbeb', color: '#92400e' }}>
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <circle cx="12" cy="8" r="6" /><path d="M15.477 12.89L17 22l-5-3-5 3 1.523-9.11" />
              </svg>
              Certificate
            </span>
          </li>
        </ol>

        {/* Facts */}
        <dl className="grid grid-cols-1 gap-1.5 mb-4">
          {facts.map((f) => (
            <div key={f.label} className="flex items-baseline gap-3 text-[13px]">
              <dt className="w-24 flex-shrink-0 text-gray-400">{f.label}</dt>
              <dd className="text-gray-800 font-medium">{f.value}</dd>
            </div>
          ))}
        </dl>

        {/* Stats */}
        {stats && (
          <div className="grid grid-cols-2 gap-2 mb-4">
            {stats.map((st) => (
              <div key={st.label} className="flex items-baseline gap-2 rounded-xl border px-3 py-2" style={{ borderColor: '#f0f1f3', background: '#fafbfc' }}>
                <span className="text-lg font-bold text-gray-900 tabular-nums">{st.value}</span>
                <span className="text-xs text-gray-500">{st.label}</span>
              </div>
            ))}
          </div>
        )}

        {/* CTA */}
        <div
          className="mt-auto flex items-center justify-between pt-3 border-t text-sm font-semibold"
          style={{ borderColor: '#f0f1f3', color: accent }}
        >
          {cta}
          <span
            className="w-7 h-7 rounded-full flex items-center justify-center text-white transition-transform duration-300 group-hover:translate-x-1"
            style={{ background: accent }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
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
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 3h6" />
      <path d="M10 3v6.5L4.6 18.2A2 2 0 006.3 21h11.4a2 2 0 001.7-2.8L14 9.5V3" />
      <path d="M7.5 15h9" />
    </svg>
  )
}

function ReviewIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h4" />
      <path d="M14 3v5h5" />
      <path d="M19 8v2" />
      <circle cx="16.5" cy="16.5" r="3.5" />
      <path d="M19 19l2.5 2.5" />
      <path d="M8.5 9h3M8.5 13h2" />
    </svg>
  )
}
