import { Document, Page } from '@react-pdf/renderer'
import { letterheadStyles as s } from './styles'
import { Letterhead } from './Letterhead'
import { PdfFooter } from './PdfFooter'
import { PdfTable, type PdfTableColumn } from './PdfTable'
import { formatDate } from '@/lib/utils'
import type { QualificationStatusRow } from '../types'

const FORMAT_NO = 'URS-RPT-004'

const ANALYST_COLUMNS: PdfTableColumn[] = [
  { key: 'name',       header: 'Person',          width: '22%' },
  { key: 'department', header: 'Department',      width: '15%' },
  { key: 'technique',  header: 'Technique',       width: '19%' },
  { key: 'status',     header: 'Status',          width: '10%' },
  { key: 'outcome',    header: 'Outcome',         width: '10%' },
  { key: 'approved',   header: 'Approved date',   width: '12%' },
  { key: 'cert',       header: 'Certificate no.', width: '12%' },
]

const REVIEWER_COLUMNS: PdfTableColumn[] = [
  { key: 'name',       header: 'Person',          width: '22%' },
  { key: 'department', header: 'Department',      width: '14%' },
  { key: 'status',     header: 'Status',          width: '10%' },
  { key: 'outcome',    header: 'Outcome',         width: '10%' },
  { key: 'reviewedBy', header: 'Reviewed by',     width: '16%' },
  { key: 'approved',   header: 'Approved date',   width: '12%' },
  { key: 'cert',       header: 'Certificate no.', width: '16%' },
]

export function QualificationStatusPdf({
  rows, preparedByName, preparedDate, kind = 'ANALYST', archived = false,
}: {
  rows: QualificationStatusRow[]
  preparedByName: string
  preparedDate:   string
  kind?:          'ANALYST' | 'REVIEWER'
  archived?:      boolean
}) {
  const isReviewer = kind === 'REVIEWER'
  const tableRows = rows.map((r) => ({
    name:       `${r.person.name} (${r.person.employeeId})`,
    department: r.person.department ?? '—',
    technique:  r.technique,
    status:     r.status,
    outcome:    r.outcome ?? '—',
    approved:   formatDate(r.approvedAt),
    cert:       r.certNumber ?? '—',
    reviewedBy: r.reviewedBy ?? '—',
  }))

  return (
    <Document>
      <Page size="A4" style={s.page}>
        <Letterhead
          title={isReviewer ? 'REVIEWER QUALIFICATION STATUS REPORT' : 'ANALYST QUALIFICATION STATUS REPORT'}
          formatNo={FORMAT_NO}
          preparedByName={preparedByName}
          preparedDate={preparedDate}
          contextLine={
            [isReviewer ? 'Analytical Data Review' : null, archived ? 'ARCHIVED — deactivated users' : null]
              .filter(Boolean).join('  ·  ') || undefined
          }
        />
        <PdfTable columns={isReviewer ? REVIEWER_COLUMNS : ANALYST_COLUMNS} rows={tableRows} />
        <PdfFooter printedByName={preparedByName} formatNo={FORMAT_NO} />
      </Page>
    </Document>
  )
}
