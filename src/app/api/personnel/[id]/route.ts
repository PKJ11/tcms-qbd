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
  const { justification, password, action, ...input } = body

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
    // Handle different actions
    if (action === 'deactivate') {
      await deactivatePerson(params.id, justification, session.user.id, password)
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
    return NextResponse.json({ person })

  } catch (error) {
    const message = error instanceof Error ? error.message : 'Operation failed'
    return NextResponse.json({ message }, { status: 400 })
  }
}