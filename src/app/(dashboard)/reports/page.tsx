import { getSession }      from '@/lib/auth'
import { redirect }        from 'next/navigation'
import { ReportsHub }      from '@/components/reports/ReportsHub'
import { PERMISSIONS, hasAnyRole, canViewReviewerQualifications, canViewArchive } from '@/lib/permissions'
import { getTeamIds, REPORT_OVERSIGHT_ROLES } from '@/lib/subordinates'
import { prisma } from '@/lib/prisma'

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: { open?: string; departmentId?: string; unitId?: string; year?: string }
}) {
  const session = await getSession()
  if (!session) redirect('/login')

  if (!hasAnyRole(session.user, PERMISSIONS.VIEW_REPORTS_MODULE)) redirect('/unauthorised')

  const canViewAll = hasAnyRole(session.user, REPORT_OVERSIGHT_ROLES)
  const teamIds     = await getTeamIds(session.user.id)
  const me          = await prisma.person.findUnique({
    where:  { id: session.user.id },
    select: { departmentId: true, unitId: true },
  })

  return (
    <div className="min-h-screen p-6" style={{ background: '#f4f6f8' }}>
      <div className="max-w-7xl mx-auto">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900">Reports</h1>
          <p className="text-sm text-gray-500 mt-1">
            Organisation-wide reports. All exportable to Excel and PDF.
          </p>
        </div>

        <ReportsHub
          roles={session.user.roles}
          userId={session.user.id}
          userName={session.user.name}
          canViewAll={canViewAll}
          teamIds={teamIds}
          canViewReviewer={canViewReviewerQualifications(session.user)}
          canViewArchive={canViewArchive(session.user)}
          userDepartmentId={me?.departmentId ?? ''}
          userUnitId={me?.unitId ?? ''}
          initialReport={searchParams.open}
          initialCalendar={{
            departmentId: searchParams.departmentId,
            unitId:       searchParams.unitId,
            year:         searchParams.year ? Number(searchParams.year) : undefined,
          }}
        />
      </div>
    </div>
  )
}
