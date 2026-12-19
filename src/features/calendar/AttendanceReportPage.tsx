import { useEffect, useState, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useVoiceParts } from '../../lib/voiceParts';
import { useAuth } from '../../lib/auth';
import { Page, Card, DateField, Spinner, ErrorMessage, EmptyState, Button } from '../../components';
import styles from './AttendanceReportPage.module.css';
import { getAttendanceSummary, type SummaryRow } from './attendanceApi';
import { summarizeByVoice, defaultSemesterRange, presentPercent, MIN_GROUP_SIZE, type VoiceSummary } from './attendanceStats';
import { toCsv } from './csv';

/** Attendance per voice part for a period. Per-person figures stay in the database and are not shown. */
export default function AttendanceReportPage() {
  const { t } = useTranslation('attendance');
  const voiceParts = useVoiceParts();
  const { isEditor } = useAuth();

  const [from, setFrom] = useState<string>('');
  const [to, setTo] = useState<string>('');
  const [rows, setRows] = useState<SummaryRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const range = defaultSemesterRange(new Date());
    setFrom(range.from);
    setTo(range.to);
  }, []);

  const loadData = useCallback(async () => {
    if (!from || !to) return;
    setLoading(true);
    setError(null);
    try {
      setRows(await getAttendanceSummary(from, to));
    } catch {
      setError(t('loadError'));
    } finally {
      setLoading(false);
    }
  }, [from, to, t]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const summary = useMemo(
    () => summarizeByVoice(rows, voiceParts.parts.map((p) => p.code)),
    [rows, voiceParts.parts]
  );
  const eventCount = rows.reduce((n, r) => Math.max(n, r.events), 0);
  const label = (s: VoiceSummary) => (s.voicePart ? voiceParts.label(s.voicePart) : t('others'));
  const cells = (s: VoiceSummary) => [
    s.members,
    presentPercent(s.present, s.possible),
    presentPercent(s.respondedYes, s.possible),
  ];

  const handleExportCsv = () => {
    const header = [t('colVoice'), t('colMembers'), t('colPresentRate'), t('colYesRate')];
    const csvRows = [
      ...summary.parts.map((s) => [label(s), ...cells(s)]),
      [t('wholeChoir'), ...cells(summary.total)],
    ];
    const blob = new Blob([toCsv(header, csvRows)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `attendance-${from}-${to}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (!isEditor) {
    return (
      <Page width="wide" title={t('reportTitle')} backTo="/calendar">
        <EmptyState text={t('noAccess', { ns: 'common' })} />
      </Page>
    );
  }

  const hasData = !loading && !error && rows.length > 0;

  return (
    <Page width="wide" title={t('reportTitle')} backTo="/calendar">
      <div className={styles.toolbar}>
        <div className={styles.range}>
          <DateField label={t('reportFrom')} value={from} onChange={setFrom} />
          <DateField label={t('reportTo')} value={to} onChange={setTo} />
        </div>
        {hasData && (
          <Button variant="secondary" size="sm" onClick={handleExportCsv}>
            {t('exportCsv')}
          </Button>
        )}
      </div>

      {loading && <Spinner />}

      {error && <ErrorMessage message={error} />}

      {!loading && !error && rows.length === 0 && (
        <Card>
          <EmptyState text={t('noRows')} />
        </Card>
      )}

      {hasData && (
        <>
          <p className={styles.note}>
            {t('eventsInRange', { count: eventCount })} {t('anonymousNote')}
            {summary.parts.some((s) => s.voicePart === null) && ` ${t('othersNote', { min: MIN_GROUP_SIZE })}`}
          </p>
          <Card padded={false} className={styles.tableCard}>
            <table className={styles.table}>
              <caption className={styles.caption}>{t('reportCaption')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('colVoice')}</th>
                  <th scope="col" className={styles.numeric}>{t('colMembers')}</th>
                  <th scope="col" className={styles.numeric}>{t('colPresentRate')}</th>
                  <th scope="col" className={styles.numeric}>{t('colYesRate')}</th>
                </tr>
              </thead>
              <tbody>
                {summary.parts.map((s) => (
                  <tr key={s.voicePart ?? 'none'}>
                    <th scope="row" className={styles.name}>{label(s)}</th>
                    <td className={styles.numeric}>{s.members}</td>
                    <td className={styles.numeric}>{presentPercent(s.present, s.possible)}%</td>
                    <td className={styles.numeric}>{presentPercent(s.respondedYes, s.possible)}%</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className={styles.total}>
                  <th scope="row" className={styles.name}>{t('wholeChoir')}</th>
                  <td className={styles.numeric}>{summary.total.members}</td>
                  <td className={styles.numeric}>{presentPercent(summary.total.present, summary.total.possible)}%</td>
                  <td className={styles.numeric}>{presentPercent(summary.total.respondedYes, summary.total.possible)}%</td>
                </tr>
              </tfoot>
            </table>
          </Card>
        </>
      )}
    </Page>
  );
}
