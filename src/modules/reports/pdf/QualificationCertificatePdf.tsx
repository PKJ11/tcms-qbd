import { Document, Page, View, Text } from '@react-pdf/renderer'
import { letterheadStyles as s } from './styles'
import { Letterhead } from './Letterhead'
import { PdfFooter } from './PdfFooter'
import { formatDate, formatDateTime } from '@/lib/utils'
import { QUALIFICATION_CERTIFICATE_FORMAT_NO } from './qualificationFormats'
import { qualificationSubject } from '@/modules/qualification/kinds'

// Printable certificate of a scientist qualification — issued only after the
// final sign-off (analyst: QC sign-off + QA final approval; reviewer: QA
// reviewer sign-off).
export interface QualificationCertificateData {
  type?:       string   // 'ANALYST' | 'REVIEWER'
  performedOn: Date | null
  approvedAt:  Date | null
  person:      { name: string; employeeId: string; department: { name: string } | null }
  technique:   { name: string; code: string; type: string } | null
  signatories: {
    stepOrder:    number
    requiredRole: string
    status:       string
    signedAt:     Date | null
    signedBy:     { name: string } | null
  }[]
  certificate: { certNumber: string; issuedAt: Date }
}

// e.g. TECHNIQUE -> Technique, INSTRUMENT_METHOD -> Instrument method
function titleCase(v: string): string {
  const t = v.replace(/_/g, ' ').toLowerCase()
  return t.charAt(0).toUpperCase() + t.slice(1)
}

const ROLE_LABEL: Record<string, string> = {
  QC_TRAINER: 'QC sign-off (Quality Control)',
  QA_TRAINER: 'QA final approval (Quality Assurance)',
}

export function QualificationCertificatePdf({
  qual, printedByName,
}: {
  qual:          QualificationCertificateData
  printedByName: string
}) {
  const signed = qual.signatories
    .filter((sig) => sig.status === 'SIGNED')
    .sort((a, b) => a.stepOrder - b.stepOrder)
  const isReviewer = qual.type === 'REVIEWER'
  const subject    = qualificationSubject(qual)

  return (
    <Document>
      <Page size="A4" style={s.page}>
        <Letterhead
          title="CERTIFICATE OF QUALIFICATION"
          preparedByName={printedByName}
          preparedDate={formatDate(new Date())}
          showControlledMeta={false}
        />

        <View style={{ marginTop: 28, alignItems: 'center' }}>
          <Text style={{ fontSize: 18, fontFamily: 'Helvetica-Bold', letterSpacing: 1 }}>
            CERTIFICATE OF QUALIFICATION
          </Text>
          <Text style={{ fontSize: 10, marginTop: 6, color: '#444' }}>
            Certificate No. {qual.certificate.certNumber}
          </Text>
        </View>

        <View style={{ marginTop: 28, paddingHorizontal: 24 }}>
          <Text style={{ fontSize: 11, lineHeight: 1.7, textAlign: 'center' }}>
            This is to certify that
          </Text>
          <Text style={{ fontSize: 15, fontFamily: 'Helvetica-Bold', textAlign: 'center', marginTop: 6 }}>
            {qual.person.name} ({qual.person.employeeId})
          </Text>
          <Text style={{ fontSize: 11, textAlign: 'center', marginTop: 2, color: '#444' }}>
            {qual.person.department?.name ?? ''}
          </Text>
          <Text style={{ fontSize: 11, lineHeight: 1.7, textAlign: 'center', marginTop: 12 }}>
            {isReviewer
              ? 'has demonstrated competency and is qualified as a Reviewer for'
              : 'has demonstrated competency and is qualified on the analytical technique'}
          </Text>
          <Text style={{ fontSize: 13, fontFamily: 'Helvetica-Bold', textAlign: 'center', marginTop: 6 }}>
            {subject.name} ({subject.code})
          </Text>
        </View>

        <View style={[s.kvGrid, { marginTop: 28 }]}>
          <View style={s.kvItem}>
            <Text style={s.kvLabel}>Certificate number</Text>
            <Text style={s.kvValue}>{qual.certificate.certNumber}</Text>
          </View>
          <View style={[s.kvItem, { borderRightWidth: 0 }]}>
            <Text style={s.kvLabel}>Date of issue</Text>
            <Text style={s.kvValue}>{formatDate(qual.certificate.issuedAt)}</Text>
          </View>
          <View style={[s.kvItem, { borderBottomWidth: 0 }]}>
            <Text style={s.kvLabel}>Date performed</Text>
            <Text style={s.kvValue}>{formatDate(qual.performedOn)}</Text>
          </View>
          <View style={[s.kvItem, { borderRightWidth: 0, borderBottomWidth: 0 }]}>
            <Text style={s.kvLabel}>{isReviewer ? 'Qualification type' : 'Technique type'}</Text>
            <Text style={s.kvValue}>
              {isReviewer ? 'Reviewer qualification' : titleCase(qual.technique?.type ?? '')}
            </Text>
          </View>
        </View>

        <Text style={[s.contextLine, { marginTop: 24 }]}>Electronic sign-off</Text>
        <View style={{ flexDirection: 'row', marginTop: 6 }}>
          {signed.map((sig, i) => (
            <View
              key={sig.stepOrder}
              style={{
                flex: 1, borderWidth: 0.75, borderColor: '#000', padding: 10,
                marginLeft: i === 0 ? 0 : 10,
              }}
            >
              <Text style={s.kvLabel}>
                {isReviewer
                  ? 'QA reviewer sign-off (Quality Assurance)'
                  : ROLE_LABEL[sig.requiredRole] ?? sig.requiredRole.replace(/_/g, ' ')}
              </Text>
              <Text style={[s.kvValue, { marginTop: 6 }]}>{sig.signedBy?.name ?? '—'}</Text>
              <Text style={{ fontSize: 9, color: '#444', marginTop: 2 }}>
                Signed electronically on {formatDateTime(sig.signedAt)}
              </Text>
            </View>
          ))}
        </View>

        <Text style={{ fontSize: 8, color: '#666', marginTop: 18 }}>
          {(isReviewer
                ? 'This certificate is generated by the TCMS application after the QA reviewer sign-off. The '
                : 'This certificate is generated by the TCMS application after QC sign-off and QA final approval. The ') +
              'electronic signatures above are recorded in the audit trail with date, time and justification.'}
        </Text>

        <PdfFooter printedByName={printedByName} formatNo={QUALIFICATION_CERTIFICATE_FORMAT_NO} />
      </Page>
    </Document>
  )
}
