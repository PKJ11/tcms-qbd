'use client'

import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { JustificationModal } from '@/components/JustificationModal'

// Every export asks for a justification first; the server records it in the
// Audit Trail (see src/lib/export-audit.ts). The justification travels in a
// request header, never in the URL. Call from any export button:
//
//   exportWithJustification(url, { title: 'Export Training Index — Excel' })
//
// `open: 'tab'` opens the file in a new tab (e.g. a certificate to print)
// instead of downloading it.

const HEADER = 'x-export-justification'

function fileNameFrom(res: Response, fallback: string): string {
  const cd = res.headers.get('content-disposition') ?? ''
  const m  = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd)
  return m ? decodeURIComponent(m[1]) : fallback
}

async function fetchExport(url: string, justification: string): Promise<{ blob: Blob; fileName: string }> {
  const res = await fetch(url, { headers: { [HEADER]: encodeURIComponent(justification) } })
  if (!res.ok) {
    const json = await res.json().catch(() => ({}))
    throw new Error(json.message ?? 'The export could not be generated. Please try again.')
  }
  return { blob: await res.blob(), fileName: fileNameFrom(res, 'export') }
}

function ExportDialog({
  url, title, open, onDone,
}: {
  url:    string
  title:  string
  open:   'download' | 'tab'
  onDone: () => void
}) {
  const [loading, setLoading] = useState(false)
  const [error,   setError]   = useState<string | null>(null)

  async function handleConfirm(justification: string) {
    // Open the tab inside the click so pop-up blockers allow it
    const tab = open === 'tab' ? window.open('', '_blank') : null
    setLoading(true)
    setError(null)
    try {
      const { blob, fileName } = await fetchExport(url, justification)
      const objectUrl = URL.createObjectURL(blob)
      if (tab) {
        tab.location.href = objectUrl
      } else {
        const a = document.createElement('a')
        a.href = objectUrl
        a.download = fileName
        document.body.appendChild(a)
        a.click()
        a.remove()
      }
      setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000)
      onDone()
    } catch (e) {
      tab?.close()
      setError(e instanceof Error ? e.message : 'Export failed')
      setLoading(false)
    }
  }

  return (
    <JustificationModal
      isOpen
      title={title}
      description="Exports are recorded in the Audit Trail. Enter the reason for this export."
      onConfirm={handleConfirm}
      onCancel={onDone}
      loading={loading}
      error={error}
    />
  )
}

export function exportWithJustification(
  url:  string,
  opts: { title: string; open?: 'download' | 'tab' }
): void {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  const close = () => {
    root.unmount()
    host.remove()
  }
  root.render(<ExportDialog url={url} title={opts.title} open={opts.open ?? 'download'} onDone={close} />)
}
