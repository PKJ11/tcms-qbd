// Runs once when the Next.js server starts.
export async function register() {
  // Background jobs only in the Node.js server runtime (not edge / build)
  if (process.env.NEXT_RUNTIME !== 'nodejs') return

  const { startTrainingCalendarReminderScheduler } = await import('./modules/notifications/calendar-reminders')
  startTrainingCalendarReminderScheduler()
}
