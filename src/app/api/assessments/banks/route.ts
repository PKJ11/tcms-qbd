import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import {
  getAllQuestionBanks,
  createQuestionBank,
  getTopicsWithoutBank,
} from '@/modules/assessment'
import { PERMISSIONS, hasAnyRole } from '@/lib/permissions'
import { ForbiddenError } from '@/lib/errors'

export async function GET() {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }

  const [banks, topicsWithoutBank] = await Promise.all([
    getAllQuestionBanks(),
    getTopicsWithoutBank(),
  ])

  return NextResponse.json({ banks, topicsWithoutBank })
}

export async function POST(req: NextRequest) {
  const session = await getSession()

  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }
  if (!hasAnyRole(session.user, PERMISSIONS.AUTHOR_CONTENT)) {
    return NextResponse.json({ message: 'You do not have permission to perform this action.' }, { status: 403 })
  }

  const body = await req.json()
  const { justification, ...input } = body

  if (!justification) {
    return NextResponse.json({ message: 'Justification is required' }, { status: 400 })
  }

  try {
    const bank = await createQuestionBank(input, justification, session.user.id)
    return NextResponse.json({ bank }, { status: 201 })
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return NextResponse.json({ message: error.message }, { status: 403 })
    }
    const message = error instanceof Error ? error.message : 'Failed to create questions'
    return NextResponse.json({ message }, { status: 400 })
  }
}