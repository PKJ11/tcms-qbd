import { getSession } from '@/lib/auth'
import { redirect }   from 'next/navigation'
import { personHasSubordinates } from '@/modules/assignments'
import { AssignmentsTabs } from '@/components/assignments/AssignmentsTabs'
import { PERMISSIONS, hasAnyRole, isViewer } from '@/lib/permissions'
import { getSelectedYear } from '@/lib/year-filter'
import { YearSelect, PastYearBanner } from '@/components/shared/YearSelect'

export default async function AssignmentsPage() {
  const session = await getSession()
  if (!session) redirect('/login')

  const canAssign = hasAnyRole(session.user, PERMISSIONS.ASSIGN_TRAINING)
  // Org-wide "All Assignments" visibility — Administrator restored (OQ 8.1.16 9.1, 13-Nov-2026).
  const isOrgWide = hasAnyRole(session.user, ['ADMINISTRATOR', 'TRAINER', 'GUEST_TRAINER', 'VIEWER'])

  // Any Trainer/Guest Trainer or Administrator can revert a mistaken assignment,
  // regardless of who originally assigned it.
  const canRevert = hasAnyRole(session.user, [...PERMISSIONS.ASSIGN_TRAINING, 'ADMINISTRATOR'])

  // Check REAL subordinates, not just role label
  const hasSubordinates = isOrgWide || await personHasSubordinates(session.user.id)
  const year = getSelectedYear()

  return (
    <div className="min-h-screen p-6" style={{ background: '#f4f6f8' }}>
      <div className="max-w-7xl mx-auto">

        <div className="flex items-start justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">
              Training Assignments
            </h1>
            <p className="text-sm text-gray-500 mt-1">
              {isViewer(session.user)
                ? 'Organisation-wide monitoring of all trainings (view only).'
                : hasSubordinates
                ? `Your training, and ${isOrgWide ? 'organisation-wide monitoring' : 'your direct reports'}.`
                : 'Your assigned trainings and progress.'}
              
            </p>
          </div>
          <div className="flex items-center gap-3">
          <YearSelect year={year} />
          {canAssign && (
            <a
              href="/assignments/new"
              className="px-4 py-2 rounded-lg text-sm font-medium text-white flex items-center gap-2"
              style={{ background: '#2d6a4f' }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="12" y1="5" x2="12" y2="19"/>
                <line x1="5" y1="12" x2="19" y2="12"/>
              </svg>
              Assign training
            </a>
          )}
          </div>
        </div>

        <PastYearBanner year={year} />

        <AssignmentsTabs
          canMonitor={hasSubordinates}
          isManager={!isOrgWide && hasSubordinates}
          canAssign={canAssign}
          canRevert={canRevert}
          showMine={!isViewer(session.user)}
        />
      </div>
    </div>
  )
}