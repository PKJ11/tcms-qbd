'use client'

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { Icon } from '@/components/ui/Icon'

// Application-wide user feedback:
//   toast.success('Saved') / toast.error('Could not save')  — short message, bottom-right
//   await confirm({ title, message, confirmLabel, tone })    — styled confirmation dialog
//                                                             (instead of the browser's confirm pop-up)

type ToastTone = 'success' | 'error' | 'info'
interface ToastItem { id: number; tone: ToastTone; message: string }

interface ConfirmOptions {
  title:         string
  message?:      string
  confirmLabel?: string
  cancelLabel?:  string
  tone?:         'danger' | 'default'
}

interface FeedbackApi {
  toast: {
    success: (message: string) => void
    error:   (message: string) => void
    info:    (message: string) => void
  }
  confirm: (opts: ConfirmOptions) => Promise<boolean>
}

const FeedbackContext = createContext<FeedbackApi | null>(null)

const TONE: Record<ToastTone, { bg: string; border: string; color: string; icon: 'check-circle' | 'x-circle' | 'alert-circle' }> = {
  success: { bg: '#f0fdf4', border: '#bbf7d0', color: '#166534', icon: 'check-circle' },
  error:   { bg: '#fef2f2', border: '#fecaca', color: '#b91c1c', icon: 'x-circle' },
  info:    { bg: '#eff6ff', border: '#bfdbfe', color: '#1d4ed8', icon: 'alert-circle' },
}

export function FeedbackProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [dialog, setDialog] = useState<(ConfirmOptions & { resolve: (ok: boolean) => void }) | null>(null)
  const nextId = useRef(1)
  const confirmBtn = useRef<HTMLButtonElement>(null)

  const push = useCallback((tone: ToastTone, message: string) => {
    const id = nextId.current++
    setToasts((t) => [...t, { id, tone, message }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'error' ? 7000 : 4000)
  }, [])

  const confirm = useCallback((opts: ConfirmOptions) =>
    new Promise<boolean>((resolve) => setDialog({ ...opts, resolve })), [])

  const close = useCallback((ok: boolean) => {
    setDialog((d) => { d?.resolve(ok); return null })
  }, [])

  useEffect(() => {
    if (!dialog) return
    confirmBtn.current?.focus()
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') close(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dialog, close])

  const api: FeedbackApi = {
    toast: {
      success: (m) => push('success', m),
      error:   (m) => push('error', m),
      info:    (m) => push('info', m),
    },
    confirm,
  }

  return (
    <FeedbackContext.Provider value={api}>
      {children}

      {/* Toasts */}
      <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 w-80" aria-live="polite" role="status">
        {toasts.map((t) => {
          const s = TONE[t.tone]
          return (
            <div
              key={t.id}
              className="flex items-start gap-2 px-4 py-3 rounded-lg border text-sm shadow-lg"
              style={{ background: s.bg, borderColor: s.border, color: s.color }}
            >
              <Icon name={s.icon} size={16} />
              <span className="flex-1">{t.message}</span>
              <button
                onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}
                aria-label="Dismiss message"
                className="opacity-60 hover:opacity-100"
              >
                ✕
              </button>
            </div>
          )
        })}
      </div>

      {/* Confirmation dialog */}
      {dialog && (
        <div
          role="dialog" aria-modal="true" aria-labelledby="confirm-title"
          className="fixed inset-0 z-[70] flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,0.4)' }}
          onClick={(e) => { if (e.target === e.currentTarget) close(false) }}
        >
          <div className="bg-white rounded-2xl w-full max-w-md p-6 shadow-xl">
            <div className="flex items-start gap-3">
              <span
                className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
                style={{
                  background: dialog.tone === 'danger' ? '#fef2f2' : '#f0fdf4',
                  color:      dialog.tone === 'danger' ? '#dc2626' : '#2d6a4f',
                }}
              >
                <Icon name={dialog.tone === 'danger' ? 'alert' : 'alert-circle'} size={18} />
              </span>
              <div>
                <h2 id="confirm-title" className="text-base font-semibold text-gray-900">{dialog.title}</h2>
                {dialog.message && <p className="text-sm text-gray-600 mt-1">{dialog.message}</p>}
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-6">
              <button
                onClick={() => close(false)}
                className="px-4 py-2 rounded-lg text-sm font-medium border"
                style={{ borderColor: '#e5e7eb', color: '#374151' }}
              >
                {dialog.cancelLabel ?? 'Cancel'}
              </button>
              <button
                ref={confirmBtn}
                onClick={() => close(true)}
                className="px-4 py-2 rounded-lg text-sm font-medium text-white"
                style={{ background: dialog.tone === 'danger' ? '#dc2626' : '#2d6a4f' }}
              >
                {dialog.confirmLabel ?? 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </FeedbackContext.Provider>
  )
}

// Safe outside the provider too (falls back to the browser behaviour), so a
// component never breaks if it is rendered on a page without the provider.
export function useFeedback(): FeedbackApi {
  const ctx = useContext(FeedbackContext)
  if (ctx) return ctx
  return {
    toast: { success: () => {}, error: () => {}, info: () => {} },
    confirm: async (o) => window.confirm(o.message ? `${o.title}\n\n${o.message}` : o.title),
  }
}
