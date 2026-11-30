import { getSession }          from '@/lib/auth'
import { redirect }            from 'next/navigation'
import { QualificationsList }  from '@/components/qualifications/QualificationsList'
import {
  PERMISSIONS, hasAnyRole, canManageQualifications, canViewReviewerQualifications,
} from '@/lib/permissions'

// Reviewer qualification — Analytical Data Review, QA department only
// (evidence → one QA Trainer review sign-off). Visible to the Viewer and QA.
export default async function ReviewerQualificationsPage() {
  const session = await getSession()
  if (!session) redirect('/login')
  if (!canViewReviewerQualifications(session.user)) redirect('/unauthorised')

  const canManage = canManageQualifications(session.user)
  const isOrgWide = hasAnyRole(session.user, PERMISSIONS.VIEW_QUALIFICATIONS)

  return (
    <div className="min-h-screen p-6" style={{ background: '#f4f6f8' }}>
      <div className="max-w-7xl mx-auto">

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

        <div className="flex items-start justify-between mb-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: '#3730a3' }}>
              Scientist Qualifications · Restricted to QA &amp; Viewer
            </p>
            <h1 className="text-2xl font-bold text-gray-900">
              Reviewer Qualifications
            </h1>
            <p className="text-sm text-gray-500 mt-1">
              Analytical Data Review qualification for QA department personnel — evidence upload
              and a single QA Trainer review sign-off.
            </p>
          </div>

          {canManage && (
            <a
              href="/qualifications/new?type=reviewer"
              className="px-4 py-2 rounded-lg text-sm font-medium text-white flex items-center gap-2 flex-shrink-0"
              style={{ background: '#3730a3' }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="12" y1="5" x2="12" y2="19"/>
                <line x1="5" y1="12" x2="19" y2="12"/>
              </svg>
              New reviewer qualification
            </a>
          )}
        </div>

        <QualificationsList canCreate={canManage} isOrgWide={isOrgWide} kind="REVIEWER" />
      </div>
    </div>
  )
}
