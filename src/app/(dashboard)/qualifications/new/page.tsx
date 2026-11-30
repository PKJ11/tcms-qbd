import { getSession }              from '@/lib/auth'
import { redirect }                from 'next/navigation'
import { getPersonsAndTechniques, getReviewerCandidates } from '@/modules/qualification'
import { CreateQualificationForm } from '@/components/qualifications/CreateQualificationForm'
import { canManageQualifications } from '@/lib/permissions'
import { KIND_META, parseKind }    from '@/modules/qualification/kinds'

export default async function NewQualificationPage({
  searchParams,
}: {
  searchParams: { type?: string }
}) {
  const session = await getSession()
  if (!session) redirect('/login')

  // QA department Trainer/Trainee create both analyst and reviewer qualifications
  if (!canManageQualifications(session.user)) {
    redirect('/unauthorised')
  }

  const kind       = parseKind(searchParams.type)
  const isReviewer = kind === 'REVIEWER'
  const meta       = KIND_META[kind]

  // Reviewer: only QA department personnel can be qualified, and there is no technique
  const { persons, techniques } = isReviewer
    ? { persons: await getReviewerCandidates(), techniques: [] }
    : await getPersonsAndTechniques()

  const accent = isReviewer ? '#3730a3' : '#2d6a4f'

  return (
    <div className="min-h-screen p-6" style={{ background: '#f4f6f8' }}>
      <div className="max-w-2xl mx-auto">
        <div className="mb-6">
          <a
            href={meta.listPath}
            className="text-sm flex items-center gap-1 mb-4"
            style={{ color: accent }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M19 12H5M12 19l-7-7 7-7"/>
            </svg>
            Back to {meta.plural.toLowerCase()}
          </a>
          <p className="text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: accent }}>
            {isReviewer ? 'Reviewer qualification · Analytical Data Review' : 'Analyst qualification'}
          </p>
          <h1 className="text-2xl font-bold text-gray-900">
            {isReviewer ? 'New reviewer qualification' : 'New analyst qualification'}
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            {isReviewer
              ? 'Record that a QA department person is being qualified to review analytical data.'
              : 'Record that an analyst has performed a technique and is being assessed for competency.'}
          </p>
        </div>

        {!isReviewer && techniques.length === 0 ? (
          <div
            className="bg-white rounded-2xl border p-8 text-center"
            style={{ borderColor: '#e5e7eb' }}
          >
            <svg
              className="mx-auto mb-3"
              width="40" height="40"
              viewBox="0 0 24 24" fill="none"
              stroke="#d1d5db" strokeWidth="1.5"
            >
              <circle cx="12" cy="8" r="6"/>
              <path d="M15.477 12.89L17 22l-5-3-5 3 1.523-9.11"/>
            </svg>
            <p className="text-sm text-gray-500 mb-3">
              No analytical techniques configured yet.
              You must add at least one technique before creating an analyst qualification.
            </p>
            <a
              href="/qualifications/techniques"
              className="px-4 py-2 rounded-lg text-sm font-medium text-white inline-block"
              style={{ background: '#2d6a4f' }}
            >
              Add techniques first →
            </a>
          </div>
        ) : (
          <CreateQualificationForm persons={persons} techniques={techniques} kind={kind} />
        )}
      </div>
    </div>
  )
}
