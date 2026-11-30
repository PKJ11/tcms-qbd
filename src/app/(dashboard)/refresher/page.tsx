import { redirect } from 'next/navigation'

// Refresher training is a normal training assignment with trigger
// "Refresher" — same flow as scheduled training. Refresher assignments are
// listed in Assignments (filter by trigger).
export default function RefresherPage() {
  redirect('/assignments')
}
