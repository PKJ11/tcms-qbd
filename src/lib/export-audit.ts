import { NextResponse } from 'next/server'
import { logAuditEvent } from '@/modules/audit-trail'

// Every export (Excel / PDF download, certificate print) needs a
// justification and is recorded in the Audit Trail. The justification comes
// in the `x-export-justification` header (URI-encoded) — sent by
// exportWithJustification() on the client — so it never appears in the URL.
// A request without it is refused, so typing the export link into the
// browser cannot bypass the step.

export const EXPORT_JUSTIFICATION_HEADER = 'x-export-justification'
const MIN_LENGTH = 10

export async function requireExportJustification(
  req:  Request,
  user: { id: string },
  info: {
    report:    string                 // e.g. "Training Index"
    format:    'EXCEL' | 'PDF'
    recordId?: string                 // e.g. person / qualification id
  }
): Promise<NextResponse | null> {
  let justification = ''
  try {
    justification = decodeURIComponent(req.headers.get(EXPORT_JUSTIFICATION_HEADER) ?? '').trim()
  } catch {
    justification = ''
  }
  if (justification.length < MIN_LENGTH) {
    return NextResponse.json(
      { message: `A justification of at least ${MIN_LENGTH} characters is required to export.` },
      { status: 400 }
    )
  }

  // Filters used for the export (everything except the format switch)
  const url = new URL(req.url)
  const filters: Record<string, string> = {}
  url.searchParams.forEach((v, k) => { if (k !== 'format') filters[k] = v })

  await logAuditEvent({
    userId:        user.id,
    action:        'GENERATE',
    module:        'REPORTS',
    recordId:      info.recordId ?? info.report,
    recordType:    'Export',
    beforeValue:   null,
    afterValue:    { report: info.report, format: info.format, path: url.pathname, filters },
    justification,
    ipAddress:     req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || undefined,
    userAgent:     req.headers.get('user-agent') ?? undefined,
  })
  return null
}
