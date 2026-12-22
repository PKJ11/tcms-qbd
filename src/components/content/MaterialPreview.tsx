'use client'

import { useState, useEffect } from 'react'
import { PdfCanvasViewer } from './PdfCanvasViewer'

interface Props {
  materialId:  string
  versionId:   string
  fullscreen?: boolean
}

type Preview =
  | { kind: 'pdf' | 'video' | 'external'; url: string }
  | { kind: 'html'; html: string }

export function MaterialPreview({ materialId, versionId, fullscreen = false }: Props) {
  const [preview, setPreview] = useState<Preview | null>(null)
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState<string | null>(null)
  const [locked,  setLocked]  = useState(false)

  // While this user has a test open on the material's topic (in any tab or
  // browser) the material is locked: check every few seconds and whenever the
  // window regains focus, and hide the content as soon as it is locked.
  useEffect(() => {
    let cancelled = false
    async function check() {
      try {
        const res = await fetch(`/api/assessments/material-lock?materialId=${materialId}`, { cache: 'no-store' })
        if (!res.ok) return
        const data = await res.json()
        if (!cancelled) setLocked(!!data.locked)
      } catch { /* offline — keep the current state */ }
    }
    check()
    const timer = setInterval(check, 5000)
    const onFocus = () => { check() }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      cancelled = true
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [materialId])

  useEffect(() => {
    if (locked) return
    let cancelled = false
    setLoading(true)
    setError(null)

    async function load() {
      const res  = await fetch(`/api/content/${materialId}/versions/${versionId}/preview`)
      const data = await res.json()
      if (cancelled) return
      if (res.status === 423) {
        setLocked(true)
      } else if (!res.ok) {
        setError(data.message ?? 'Could not load this material.')
      } else {
        setPreview(data)
      }
      setLoading(false)
    }
    load()
    return () => { cancelled = true }
  }, [materialId, versionId, locked])

  if (locked) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-2 text-sm text-center px-6 py-10" style={{ color: '#92400e' }}>
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
        </svg>
        <p className="font-semibold">Material locked during your test</p>
        <p className="text-gray-500">You have a test in progress for this training. The material unlocks once the test is submitted.</p>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full text-sm text-gray-400">
        Loading material...
      </div>
    )
  }

  if (error || !preview) {
    return (
      <div className="flex items-center justify-center h-full text-sm text-gray-400">
        {error ?? 'Could not load this material.'}
      </div>
    )
  }

  if (preview.kind === 'pdf') {
    return <PdfCanvasViewer url={preview.url} fullscreen={fullscreen} />
  }

  if (preview.kind === 'video') {
    return (
      <video
        controls
        controlsList="nodownload noremoteplayback"
        disablePictureInPicture
        onContextMenu={(e) => e.preventDefault()}
        src={preview.url}
        className="w-full h-full"
        style={{ maxHeight: fullscreen ? 'none' : '480px' }}
      />
    )
  }

  if (preview.kind === 'html') {
    return (
      <div
        className="overflow-auto select-none text-sm text-gray-800 [&_table]:border-collapse [&_td]:border [&_td]:border-gray-200 [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-gray-200 [&_th]:px-2 [&_th]:py-1 [&_th]:bg-gray-50 [&_p]:mb-2 [&_h1]:text-lg [&_h1]:font-semibold [&_h1]:mb-2 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:mb-2"
        style={{ maxHeight: fullscreen ? '90vh' : '65vh', WebkitUserSelect: 'none' }}
        onContextMenu={(e) => e.preventDefault()}
        onCopy={(e) => e.preventDefault()}
        dangerouslySetInnerHTML={{ __html: preview.html }}
      />
    )
  }

  // 'external' — shouldn't normally be reached inside the modal since
  // callers open these outside instead, but keep a safe fallback.
  return (
    <div className="flex flex-col items-center justify-center h-full gap-3 text-sm text-gray-500">
      <p>Preview isn&apos;t available for this file type.</p>
      <a
        href={preview.url}
        target="_blank"
        rel="noreferrer"
        className="px-4 py-2 rounded-lg text-sm font-medium text-white"
        style={{ background: '#2d6a4f' }}
      >
        Open file
      </a>
    </div>
  )
}
