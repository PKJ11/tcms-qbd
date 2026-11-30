import { getSession }          from '@/lib/auth'
import { redirect }            from 'next/navigation'
import { QualificationsView }  from '@/components/qualifications/QualificationsView'
import {
  PERMISSIONS, hasAnyRole, canManageQualifications, canViewReviewerQualifications,
} from '@/lib/permissions'

// Analyst qualification — technique competency of an analyst
// (evidence → QC Trainer sign-off → QA Trainer final approval).
export default async function AnalystQualificationsPage() {
  const session = await getSession()
  if (!session) redirect('/login')

  // Every authenticated user can access analyst qualifications — Trainee/Contractual
  // Employee see only their own records; elevated roles see the org-wide view.
  const canManage   = canManageQualifications(session.user)
  const isOrgWide   = hasAnyRole(session.user, PERMISSIONS.VIEW_QUALIFICATIONS)
  // Only people who also see the Reviewer card get the landing page to go back to
  const hasLanding  = canViewReviewerQualifications(session.user)

  return (
    <div className="min-h-screen p-6" style={{ background: '#f4f6f8' }}>
      <div className="max-w-7xl mx-auto">

        {hasLanding && (
          <a
            href="/qualifications"
            className="text-sm flex items-center gap-1 mb-4 w-fit"
            style={{ color: '#2d6a4f' }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M19 12H5M12 19l-7-7 7-7"/>
            </svg>
            All qualification types
          </a>
        )}

        <div className="flex items-start justify-between mb-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: '#2d6a4f' }}>
              Scientist Qualifications
            </p>
            <h1 className="text-2xl font-bold text-gray-900">
              Analyst Qualifications
            </h1>
            <p className="text-sm text-gray-500 mt-1">
              Technique competency records, certificates, and the competency matrix.
              Use the filters to view your own, your team&apos;s, or every record.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {canManage && (
              <a
                href="/qualifications/techniques"
                className="px-4 py-2 rounded-lg text-sm font-medium border transition-colors"
                style={{ borderColor: '#e5e7eb', color: '#374151' }}
              >
                Manage techniques
              </a>
            )}
            {canManage && (
              <a
                href="/qualifications/new"
                className="px-4 py-2 rounded-lg text-sm font-medium text-white flex items-center gap-2"
                style={{ background: '#2d6a4f' }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="12" y1="5" x2="12" y2="19"/>
                  <line x1="5" y1="12" x2="19" y2="12"/>
                </svg>
                New analyst qualification
              </a>
            )}
          </div>
        </div>

        <QualificationsView
          canCreate={canManage}
          isOrgWide={isOrgWide}
          isSubScope={false}
        />
      </div>
    </div>
  )
}
