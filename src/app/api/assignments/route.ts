import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import {
  getAssignments,
  getMyAssignments,
  createAssignments,
  personHasSubordinates,
} from '@/modules/assignments'
import { PERMISSIONS, hasAnyRole } from '@/lib/permissions'
import { getSelectedYear } from '@/lib/year-filter'

const CAN_VIEW_ALL_ORGS = ['ADMINISTRATOR', 'TRAINER', 'GUEST_TRAINER', 'VIEWER'] as const

export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }

  const { searchParams } = new URL(req.url)
  const view = searchParams.get('view')
  // Year-wise view: the year picked in the Year drop-down
  const year = getSelectedYear()

  if (view === 'mine') {
    const assignments = await getMyAssignments(session.user.id, year)
    return NextResponse.json({ assignments })
  }

  // Trainings THIS trainer personally assigned, regardless of who they went to
  if (view === 'assigned-by-me') {
    if (!hasAnyRole(session.user, PERMISSIONS.ASSIGN_TRAINING)) {
      return NextResponse.json({ message: 'You do not have permission to perform this action.' }, { status: 403 })
    }
    const assignments = await getAssignments({
    year,
      assignedById: session.user.id,
      topicId:      searchParams.get('topicId') ?? undefined,
      status:       searchParams.get('status')  ?? undefined,
      departmentId: searchParams.get('departmentId') ?? undefined,
      unitId:       searchParams.get('unitId')       ?? undefined,
      sectionId:    searchParams.get('sectionId')    ?? undefined,
    })
    return NextResponse.json({ assignments })
  }

  // Org-wide visibility — Trainer, Guest Trainer, Viewer
  if (hasAnyRole(session.user, [...CAN_VIEW_ALL_ORGS])) {
    const assignments = await getAssignments({
      year,
      personId:     searchParams.get('personId') ?? undefined,
      topicId:      searchParams.get('topicId')  ?? undefined,
      status:       searchParams.get('status')   ?? undefined,
      trigger:      searchParams.get('trigger')  ?? undefined,
      departmentId: searchParams.get('departmentId') ?? undefined,
      unitId:       searchParams.get('unitId')       ?? undefined,
      sectionId:    searchParams.get('sectionId')    ?? undefined,
    })
    return NextResponse.json({ assignments })
  }

  // Anyone else — check if they actually have subordinates
  const hasSubordinates = await personHasSubordinates(session.user.id)

  if (!hasSubordinates) {
    return NextResponse.json({ message: 'You do not have permission to perform this action.' }, { status: 403 })
  }

  const assignments = await getAssignments({
      year,
    personId:     searchParams.get('personId') ?? undefined,
    topicId:      searchParams.get('topicId')  ?? undefined,
    status:       searchParams.get('status')   ?? undefined,
    trigger:      searchParams.get('trigger')  ?? undefined,
    departmentId: searchParams.get('departmentId') ?? undefined,
    unitId:       searchParams.get('unitId')       ?? undefined,
    sectionId:    searchParams.get('sectionId')    ?? undefined,
    managerId:    session.user.id, // subordinates of THIS person, regardless of their role label
  })

  return NextResponse.json({ assignments })
}

export async function POST(req: NextRequest) {
  const session = await getSession()

  if (!session) {
    return NextResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 })
  }

  if (!hasAnyRole(session.user, PERMISSIONS.ASSIGN_TRAINING)) {
    return NextResponse.json({ message: 'You do not have permission to perform this action.' }, { status: 403 })
  }

  const body = await req.json()
  const { justification, ...input } = body

  if (!justification) {
    return NextResponse.json(
      { message: 'Justification is required' },
      { status: 400 }
    )
  }

  try {
    const result = await createAssignments(input, justification, session.user.id)
    return NextResponse.json({ result }, { status: 201 })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create assignment'
    return NextResponse.json({ message }, { status: 400 })
  }
}