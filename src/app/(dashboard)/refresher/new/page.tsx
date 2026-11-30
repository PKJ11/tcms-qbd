import { redirect } from 'next/navigation'

// Assign refresher training through the standard Assign Training form,
// with the trigger preselected as "Refresher".
export default function NewRefresherPage() {
  redirect('/assignments/new?trigger=refresher')
}
