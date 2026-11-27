'use client'

import { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { formatDate, formatDateTime } from '@/lib/utils'
import { NOTIFICATIONS_CHANGED_EVENT } from './events'
import { NOTIFICATION_TYPES, DEFAULT_NOTIFICATION_TYPE, notificationHref } from './notificationTypes'
import { Icon } from '@/components/ui/Icon'
import { SkeletonRows } from '@/components/ui/Skeleton'

interface Notification {
  id:      string
  type:    string
  title:   string
  message: string
  isRead:  boolean
  sentAt:  string
  readAt:  string | null
  link?:   string | null
}

// "Today", "Yesterday" or the date — used to group the list by day
function dayLabel(iso: string): string {
  const d = new Date(iso)
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const that  = new Date(d); that.setHours(0, 0, 0, 0)
  const diff  = Math.round((today.getTime() - that.getTime()) / 86400000)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Yesterday'
  return formatDate(d)
}

export function AllNotificationsView() {
  const router = useRouter()
  const [notifications, setNotifications]   = useState<Notification[]>([])
  const [loading,        setLoading]        = useState(true)
  const [typeFilter,     setTypeFilter]     = useState('')
  const [readFilter,     setReadFilter]     = useState('')

  const fetchNotifications = useCallback(async () => {
    setLoading(true)
    const res  = await fetch('/api/notifications')
    const data = await res.json()
    setNotifications(data.notifications ?? [])
    setLoading(false)
  }, [])

  useEffect(() => { fetchNotifications() }, [fetchNotifications])

  // Tell the top-bar bell to refetch so its unread badge updates immediately
  function notifyBell() {
    window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT))
  }

  async function handleMarkRead(id: string) {
    await fetch(`/api/notifications/${id}`, { method: 'PATCH' })
    setNotifications((prev) =>
      prev.map((n) => n.id === id ? { ...n, isRead: true, readAt: new Date().toISOString() } : n)
    )
    notifyBell()
  }

  async function handleMarkAllRead() {
    await fetch('/api/notifications', {
      method:  'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ action: 'markAllRead' }),
    })
    setNotifications((prev) => prev.map((n) => ({
      ...n,
      isRead: true,
      readAt: new Date().toISOString(),
    })))
    notifyBell()
  }

  // Open the record / screen the notification is about (marks it read first)
  async function handleOpen(n: Notification) {
    if (!n.isRead) await handleMarkRead(n.id)
    router.push(notificationHref(n))
  }

  const filtered = notifications.filter((n) => {
    if (typeFilter && n.type !== typeFilter) return false
    if (readFilter === 'unread' && n.isRead)  return false
    if (readFilter === 'read'   && !n.isRead) return false
    return true
  })

  const unreadCount = notifications.filter((n) => !n.isRead).length

  return (
    <>
      {/* Filters */}
      <div
        className="bg-white rounded-xl border p-4 mb-4 flex flex-wrap gap-3"
        style={{ borderColor: '#e5e7eb' }}
      >
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border text-sm outline-none"
          style={{ borderColor: '#e5e7eb' }}
        >
          <option value="">All types</option>
          {Object.entries(NOTIFICATION_TYPES).map(([key, style]) => (
            <option key={key} value={key}>{style.label}</option>
          ))}
        </select>

        <select
          value={readFilter}
          onChange={(e) => setReadFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border text-sm outline-none"
          style={{ borderColor: '#e5e7eb' }}
        >
          <option value="">All</option>
          <option value="unread">Unread only</option>
          <option value="read">Read only</option>
        </select>

        <div className="ml-auto flex items-center gap-3">
          <span className="text-sm text-gray-400">
            {filtered.length} notification{filtered.length !== 1 ? 's' : ''}
            {unreadCount > 0 && ` · ${unreadCount} unread`}
          </span>
          {unreadCount > 0 && (
            <button
              onClick={handleMarkAllRead}
              className="text-xs font-medium"
              style={{ color: '#2d6a4f' }}
            >
              Mark all read
            </button>
          )}
        </div>
      </div>

      {/* Notification list — grouped by day */}
      {loading ? (
        <SkeletonRows rows={5} label="Loading notifications" />
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 gap-2">
          <Icon name="bell" size={40} strokeWidth={1.5} className="text-gray-300" />
          <p className="text-sm text-gray-400">No notifications found</p>
          {(typeFilter || readFilter) && (
            <p className="text-xs text-gray-400">Try clearing the type or read filter.</p>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {filtered.map((n, idx) => {
            const style = NOTIFICATION_TYPES[n.type] ?? DEFAULT_NOTIFICATION_TYPE
            const day   = dayLabel(n.sentAt)
            const showDay = idx === 0 || dayLabel(filtered[idx - 1].sentAt) !== day
            return (
              <div key={n.id}>
                {showDay && (
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-400 mt-3 mb-2 first:mt-0">
                    {day}
                  </h3>
                )}
                <div
                  className="bg-white rounded-xl border p-4 flex items-start gap-4 transition-all"
                  style={{
                    borderColor: n.isRead ? '#e5e7eb' : '#bbf7d0',
                    background:  n.isRead ? '#fff'    : '#f0fdf4',
                  }}
                >
                  {/* Icon */}
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
                    style={{ background: style.bg, color: style.color }}
                  >
                    <Icon name={style.icon} size={18} />
                  </div>

                  {/* Content */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span
                          className="text-xs px-2 py-0.5 rounded-full font-medium mr-2"
                          style={{ background: style.bg, color: style.color }}
                        >
                          {style.label}
                        </span>
                        <span
                          className="text-sm font-semibold"
                          style={{ color: n.type === 'ASSIGNMENT_WITHDRAWN' ? '#dc2626' : '#111827' }}
                        >
                          {n.title}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 flex-shrink-0">
                        {!n.isRead && (
                          <button
                            onClick={() => handleMarkRead(n.id)}
                            className="text-xs font-medium"
                            style={{ color: '#2d6a4f' }}
                          >
                            Mark read
                          </button>
                        )}
                        <button
                          onClick={() => handleOpen(n)}
                          className="text-xs font-semibold"
                          style={{ color: '#2d6a4f' }}
                          aria-label={`Open: ${n.title}`}
                        >
                          Open →
                        </button>
                      </div>
                    </div>
                    <p className="text-sm text-gray-600 mt-1 leading-relaxed">
                      {n.message}
                    </p>
                    <div className="flex items-center gap-3 mt-2">
                      <span className="text-xs text-gray-400">
                        {formatDateTime(n.sentAt)}
                      </span>
                      {n.readAt && (
                        <span className="text-xs text-gray-300">
                          Read {formatDateTime(n.readAt)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}