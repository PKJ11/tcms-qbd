import { getSession }            from '@/lib/auth'
import { redirect }              from 'next/navigation'
import { hasRole }               from '@/lib/permissions'
import { FlaggedTraineesReview } from '@/components/escalations/FlaggedTraineesReview'

// Job-reassignment review of trainees flagged after 3 failed retraining cycles.
// Reviewed and resolved by the respective Trainer (SOP QbD-QA-SOP-007 Section 5.11).
export default async function EscalationsPage() {
  const session = await getSession()
  if (!session) redirect('/login')
  if (!hasRole(session.user, 'TRAINER')) redirect('/unauthorised')

  return (
    <div className="min-h-screen p-6" style={{ background: '#f4f6f8' }}>
      <div className="max-w-5xl mx-auto">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900">Retraining Escalations</h1>
          <p className="text-sm text-gray-500 mt-1">
            Trainees you are responsible for who could not achieve competency after 3 complete retraining
            cycles. Review each trainee and resolve the flag with justification.
          </p>
        </div>
        <FlaggedTraineesReview />
      </div>
    </div>
  )
}
