import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { PERMISSIONS, hasAnyRole } from '@/lib/permissions'
import { ownerReplacementCheck } from '@/modules/training-calendar/service'

// Before deactivating or changing a person: are they one of the 2 QA Trainers
// named on an approved Training Calendar, and would the change end that? If
// so the Admin picks who takes over (from the returned candidates).
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }
  if (!hasAnyRole(session.user, PERMISSIONS.MANAGE_USERS)) {
    return NextResponse.json({ message: 'You do not have permission to perform this action.' }, { status: 403 })
  }
  const body = await req.json().catch(() => ({}))
  const result = await ownerReplacementCheck(params.id, {
    deactivate:   !!body.deactivate,
    unitId:       body.unitId || undefined,
    departmentId: body.departmentId || undefined,
    roles:        Array.isArray(body.roles) ? body.roles.map(String) : undefined,
  })
  return NextResponse.json(result)
}
