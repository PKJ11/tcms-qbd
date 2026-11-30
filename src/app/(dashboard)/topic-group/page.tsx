import { redirect } from 'next/navigation'

// "Topic Groups" were renamed to "Default Topics" — keep old links working.
export default function TopicGroupRedirect() {
  redirect('/default-topics')
}
