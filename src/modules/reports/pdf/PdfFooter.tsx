// Shared controlled-print footer for every report PDF. Rendered `fixed` so
// it repeats on every page:
//   • left  — Printed By : <user>, Printed On : <DD-Mon-YYYY HH:mm> (24-hour)
//   • right — Format No. <format number>  Ver. No. <version> (version optional)
import { View, Text } from '@react-pdf/renderer'
import { letterheadStyles as s } from './styles'
import { formatDateTime } from '@/lib/utils'

// Printed On uses the application-wide format: DD-Mon-YYYY HH:mm (24-hour)
const formatPrintedOn = (d: Date) => formatDateTime(d)

export function PdfFooter({
  printedByName,
  formatNo,
  versionNo,
  showPageNumber = false,
}: {
  printedByName: string
  formatNo:      string
  versionNo?:    string
  // For PDFs whose header has no "Page X of Y" (forms modelled on paper sheets)
  showPageNumber?: boolean
}) {
  const printedOn  = formatPrintedOn(new Date())
  const rightText  = versionNo
    ? `Format No. ${formatNo} Ver. No. ${versionNo}`
    : `Format No. ${formatNo}`

  return (
    <View style={s.footer} fixed>
      <Text style={[s.footerText, { flex: 1 }]}>
        Printed By : {printedByName}, Printed On : {printedOn}
      </Text>
      {showPageNumber && (
        <Text
          style={[s.footerText, { flex: 1, textAlign: 'center' }]}
          render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`}
        />
      )}
      <Text style={[s.footerText, { flex: 1, textAlign: 'right' }]}>{rightText}</Text>
    </View>
  )
}
