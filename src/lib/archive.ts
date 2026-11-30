import { NextResponse } from 'next/server'
import { canViewArchive, type QualificationUser } from '@/lib/permissions'

// Reports show active users by default. `?archived=1` switches a report to
// the archival list — data of deactivated users — which only QA department
// Trainers/Trainees and the Viewer may see.
export function readArchivedParam(
  user: QualificationUser,
  searchParams: URLSearchParams
): { archived: boolean; denied: NextResponse | null } {
  const archived = searchParams.get('archived') === '1'
  if (archived && !canViewArchive(user)) {
    return {
      archived,
      denied: NextResponse.json(
        { message: 'Only QA department Trainers/Trainees and the Viewer can see archived data.' },
        { status: 403 }
      ),
    }
  }
  return { archived, denied: null }
}
