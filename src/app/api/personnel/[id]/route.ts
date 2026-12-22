import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import {
  getPersonById,
  updatePerson,
  deactivatePerson,
  resetPersonPassword,
  unlockPersonAccount,
} from '@/modules/personnel'
import { PERMISSIONS, hasAnyRole } from '@/lib/permissions'
import { ownerReplacementCheck, replaceOwner } from '@/modules/training-calendar/service'

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }

  const person = await getPersonById(params.id)
  if (!person) {
    return NextResponse.json({ message: 'Person not found' }, { status: 404 })
  }

  return NextResponse.json({ person })
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await getSession()

  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }

  if (!hasAnyRole(session.user, PERMISSIONS.MANAGE_USERS)) {
    return NextResponse.json({ message: 'You do not have permission to perform this action.' }, { status: 403 })
  }

  const body = await req.json()
  const { justification, password, action, calendarReplacementId, ...input } = body

  if (!justification) {
    return NextResponse.json(
      { message: 'Justification is required' },
      { status: 400 }
    )
  }
  if (!password) {
    return NextResponse.json(
      { message: 'Password is required' },
      { status: 400 }
    )
  }

  try {
    // One of the 2 QA Trainers named on an approved Training Calendar can't be
    // deactivated, moved or lose the Trainer role until the Admin picks who
    // takes over the reminders and assigning.
    let calendarHandover: { replacementId: string | null } | null = null
    if (action === 'deactivate' || action === undefined) {
      const check = await ownerReplacementCheck(params.id, {
        deactivate:   action === 'deactivate' || input.isActive === false,
        unitId:       input.unitId || undefined,
        departmentId: input.departmentId || undefined,
        roles:        Array.isArray(input.roles) ? input.roles : undefined,
      })
      if (check.required) {
        const replacementId = typeof calendarReplacementId === 'string' && calendarReplacementId ? calendarReplacementId : null
        if (check.candidates.length > 0 && !check.candidates.some((c) => c.id === replacementId)) {
          return NextResponse.json({
            message: 'This user receives the Training Calendar reminders and assigns its trainings. Select who takes over.',
            code:    'CALENDAR_OWNER_REPLACEMENT_REQUIRED',
            owned:   check.owned,
            candidates: check.candidates,
          }, { status: 409 })
        }
        calendarHandover = { replacementId: check.candidates.length > 0 ? replacementId : null }
      }
    }
    const handOver = async () => {
      if (!calendarHandover) return
      await replaceOwner({
        personId: params.id, replacementId: calendarHandover.replacementId,
        actorId: session.user.id, reason: justification,
      })
    }

    // Handle different actions
    if (action === 'deactivate') {
      await deactivatePerson(params.id, justification, session.user.id, password)
      await handOver()
      return NextResponse.json({ message: 'Person deactivated successfully' })
    }

    if (action === 'reset-password') {
      const tempPassword = await resetPersonPassword(
        params.id,
        justification,
        session.user.id,
        password
      )
      return NextResponse.json({
        message:     'Password reset successfully',
        tempPassword, // shown once to the admin
      })
    }

    if (action === 'unlock') {
      await unlockPersonAccount(params.id, justification, session.user.id, password)
      return NextResponse.json({ message: 'Account unlocked successfully' })
    }

    // Default — update person details
    const person = await updatePerson(
      params.id,
      input,
      justification,
      session.user.id,
      password
    )
    await handOver()
    return NextResponse.json({ person })

  } catch (error) {
    const message = error instanceof Error ? error.message : 'Operation failed'
    return NextResponse.json({ message }, { status: 400 })
  }
}