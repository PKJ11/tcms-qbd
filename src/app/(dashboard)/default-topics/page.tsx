import { getSession } from '@/lib/auth'
import { redirect }   from 'next/navigation'
import { PERMISSIONS, hasAnyRole } from '@/lib/permissions'
import { DefaultTopicListPageView } from '@/components/default-topics/DefaultTopicListPageView'

export default async function DefaultTopicListPage() {
  const session = await getSession()
  if (!session) redirect('/login')

  if (!hasAnyRole(session.user, PERMISSIONS.MANAGE_DEFAULT_TOPICS)) redirect('/unauthorised')

  return (
    <div className="min-h-screen p-6" style={{ background: '#f4f6f8' }}>
      <div className="max-w-7xl mx-auto">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900">Default Topics</h1>
          <p className="text-sm text-gray-500 mt-1">
            View your team and curate department induction topic bundles — every new joinee of a
            department automatically receives that department's default topics list as induction training,
            due one month from their joining date.
          </p>
        </div>

        <DefaultTopicListPageView />
      </div>
    </div>
  )
}
