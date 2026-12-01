import { getSession } from '@/lib/auth'
import { redirect }   from 'next/navigation'
import { getAssignmentById } from '@/modules/assignments'
import { AssignmentDetailView } from '@/components/assignments/AssignmentDetailView'
import { hasAnyRole } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'

export default async function AssignmentDetailPage({
  params,
}: {
  params: { id: string }
}) {
  const session = await getSession()
  if (!session) redirect('/login')

  const assignment = await getAssignmentById(params.id)
  if (!assignment) redirect('/assignments')

  const isElevated = hasAnyRole(session.user, ['ADMINISTRATOR', 'VIEWER', 'TRAINER', 'GUEST_TRAINER'])
  if (!isElevated && assignment.person.id !== session.user.id) {
    redirect('/assignments')
  }
  const isOwner = assignment.person.id === session.user.id

  // Failed Schedule cycles for this person + topic (escalation happens at 3)
  // — counted up to and including this assignment, so an earlier cycle keeps its own number.
  let failedCycles = 0
  if (assignment.status === 'FAILED') {
    const self = await prisma.trainingAssignment.findUnique({ where: { id: assignment.id }, select: { createdAt: true } })
    failedCycles = await prisma.trainingAssignment.count({
      where: {
        personId: assignment.person.id, topicId: assignment.topic.id, trigger: 'SCHEDULE', status: 'FAILED',
        ...(self ? { createdAt: { lte: self.createdAt } } : {}),
      },
    })
  }

  return (
    <div className="min-h-screen p-6" style={{ background: '#f4f6f8' }}>
      <div className="max-w-3xl mx-auto">
        <a
          href="/assignments"
          className="text-sm flex items-center gap-1 mb-4"
          style={{ color: '#2d6a4f' }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M19 12H5M12 19l-7-7 7-7"/>
          </svg>
          {isOwner ? 'Back to my training' : 'Back to assignments'}
        </a>

        <AssignmentDetailView initialAssignment={assignment} isOwner={isOwner} failedCycles={failedCycles} />
      </div>
    </div>
  )
}
