import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useVoiceParts } from '../../lib/voiceParts';
import {
  getCurrentUserId,
  getEventAttendance,
  getOwnResponse,
  getResponseCounts,
  setOwnResponse,
  saveAttendancePresent,
  type AttendanceEntry,
  type AttendanceResponse,
  type VoiceCount,
} from './attendanceApi';
import { initialPresent } from './attendanceStats';
import {
  Button,
  Card,
  Choice,
  ErrorMessage,
  Field,
  List,
  ListItem,
  Pill,
  Section,
  Spinner,
  type PillTone,
} from '../../components';
import styles from './AttendancePanel.module.css';

const RESPONSE_TONE: Record<AttendanceResponse, PillTone> = { yes: 'positive', no: 'negative', maybe: 'warning' };

interface AttendancePanelProps {
  eventId: string;
  isEditor: boolean;
}

export default function AttendancePanel({ eventId, isEditor }: AttendancePanelProps) {
  const { t } = useTranslation('attendance');
  const voiceParts = useVoiceParts();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [me, setMe] = useState<string | null>(null);
  const [counts, setCounts] = useState<VoiceCount[]>([]);
  const [entries, setEntries] = useState<AttendanceEntry[]>([]);

  const [myResponse, setMyResponse] = useState<AttendanceResponse | null>(null);
  const [myComment, setMyComment] = useState<string>('');
  const [saved, setSaved] = useState(false);
  const [ownError, setOwnError] = useState<string | null>(null);

  const [editorMode, setEditorMode] = useState(false);
  const [draftPresent, setDraftPresent] = useState<Record<string, boolean>>({});
  const [editorError, setEditorError] = useState<string | null>(null);
  const [savingAttendance, setSavingAttendance] = useState(false);

  useEffect(() => {
    async function load() {
      try {
        const userId = await getCurrentUserId();
        setMe(userId);

        const [responseCounts, own, attendance] = await Promise.all([
          getResponseCounts(eventId),
          getOwnResponse(eventId, userId),
          isEditor ? getEventAttendance(eventId) : Promise.resolve([]),
        ]);

        setCounts(responseCounts);
        setEntries(attendance);
        setLoadError(null);

        if (own) {
          setMyResponse(own.response);
          setMyComment(own.comment ?? '');
        } else {
          setMyResponse(null);
          setMyComment('');
        }
      } catch {
        setLoadError(t('loadError'));
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [eventId, isEditor, t]);

  if (loading) {
    return <Spinner />;
  }

  if (loadError) {
    return <ErrorMessage message={loadError} />;
  }

  // A failed refresh only leaves the overview stale; the answer itself was saved
  const refreshCounts = () => getResponseCounts(eventId).then(setCounts, () => {});

  const handleResponseClick = async (response: AttendanceResponse) => {
    setSaved(false);
    setOwnError(null);
    const comment = myComment.trim() || null;
    try {
      await setOwnResponse(eventId, me!, response, comment);
      setMyResponse(response);
      setEntries((prev) =>
        prev.map((e) =>
          e.userId === me ? { ...e, response, comment } : e
        )
      );
    } catch {
      setOwnError(t('saveError'));
      return;
    }
    void refreshCounts();
  };

  const handleSaveComment = async () => {
    if (!myResponse) return;
    setSaved(false);
    setOwnError(null);
    const comment = myComment.trim() || null;
    try {
      await setOwnResponse(eventId, me!, myResponse, comment);
      setEntries((prev) =>
        prev.map((e) =>
          e.userId === me ? { ...e, response: myResponse, comment } : e
        )
      );
      setSaved(true);
    } catch {
      setOwnError(t('saveError'));
      return;
    }
    void refreshCounts();
  };

  const handleEditorModeToggle = () => {
    if (editorMode) {
      setEditorMode(false);
    } else {
      const draft: Record<string, boolean> = {};
      entries.forEach((e) => {
        draft[e.userId] = initialPresent(e);
      });
      setDraftPresent(draft);
      setEditorMode(true);
    }
  };

  const handleSaveAttendance = async () => {
    setEditorError(null);
    setSavingAttendance(true);
    try {
      await saveAttendancePresent(
        eventId,
        entries.map((e) => ({ userId: e.userId, present: draftPresent[e.userId] ?? false }))
      );
      setEntries((prev) =>
        prev.map((e) => ({
          ...e,
          present: draftPresent[e.userId] ?? false,
        }))
      );
      setEditorMode(false);
    } catch {
      setEditorError(t('saveError'));
    } finally {
      setSavingAttendance(false);
    }
  };

  const totalYes = counts.reduce((sum, c) => sum + c.yes, 0);
  const totalNo = counts.reduce((sum, c) => sum + c.no, 0);
  const totalMaybe = counts.reduce((sum, c) => sum + c.maybe, 0);
  const totalNone = counts.reduce((sum, c) => sum + c.none, 0);

  return (
    <>
      <Section title={t('yourResponse')}>
        <Card>
          <Choice<AttendanceResponse>
            label={t('yourResponse')}
            value={myResponse}
            onChange={(response) => void handleResponseClick(response)}
            options={[
              { value: 'yes', label: t('yes'), tone: 'positive' },
              { value: 'no', label: t('no'), tone: 'negative' },
              { value: 'maybe', label: t('maybe'), tone: 'neutral' },
            ]}
          />
          {myResponse && (
            <div className={styles.comment}>
              <Field
                as="textarea"
                label={t('comment')}
                rows={2}
                value={myComment}
                onChange={(e) => {
                  setMyComment(e.target.value);
                  setSaved(false);
                }}
              />
              <div className={styles.commentFooter}>
                <Button variant="secondary" size="sm" onClick={() => void handleSaveComment()}>
                  {saved ? t('saved') : t('save')}
                </Button>
              </div>
            </div>
          )}
          {ownError && <ErrorMessage message={ownError} />}
        </Card>
      </Section>

      <Section
        title={t('overview')}
        action={
          isEditor ? (
            <Button variant="ghost" size="sm" onClick={handleEditorModeToggle}>
              {editorMode ? t('exitEditorMode') : t('editorMode')}
            </Button>
          ) : undefined
        }
      >
        {editorMode ? (
          <Card>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSaveAttendance();
              }}
            >
              <ul className={styles.checkList}>
                {entries.map((entry) => (
                  <li key={entry.userId}>
                    <label className={styles.checkRow}>
                      <input
                        type="checkbox"
                        aria-label={t('presentLabel', { name: entry.fullName })}
                        checked={draftPresent[entry.userId] ?? false}
                        onChange={(e) =>
                          setDraftPresent((prev) => ({ ...prev, [entry.userId]: e.target.checked }))
                        }
                      />
                      <span className={styles.name}>
                        {entry.fullName}
                        {entry.comment && <span className={styles.entryComment}>{entry.comment}</span>}
                      </span>
                      {entry.response && (
                        <Pill tone={RESPONSE_TONE[entry.response]}>{t(entry.response)}</Pill>
                      )}
                    </label>
                  </li>
                ))}
              </ul>
              {editorError && <ErrorMessage message={editorError} />}
              <div className={styles.commentFooter}>
                <Button type="submit" busy={savingAttendance}>
                  {t('saveAttendance')}
                </Button>
              </div>
            </form>
          </Card>
        ) : (
          <>
            <div className={styles.counts}>
              <Pill tone="positive">{t('countYes', { count: totalYes })}</Pill>
              <Pill tone="negative">{t('countNo', { count: totalNo })}</Pill>
              <Pill tone="warning">{t('countMaybe', { count: totalMaybe })}</Pill>
              <Pill tone="neutral">{t('countNone', { count: totalNone })}</Pill>
            </div>
            <List label={t('overview')}>
              {counts.map((row) => (
                <ListItem
                  key={row.voicePart ?? 'none'}
                  title={row.voicePart ? voiceParts.label(row.voicePart) : t('others')}
                  subtitle={
                    [
                      row.no > 0 && t('countNo', { count: row.no }),
                      row.maybe > 0 && t('countMaybe', { count: row.maybe }),
                      row.none > 0 && t('countNone', { count: row.none }),
                    ]
                      .filter(Boolean)
                      .join(' · ') || undefined
                  }
                  end={<Pill tone="positive">{t('countYes', { count: row.yes })}</Pill>}
                />
              ))}
            </List>
          </>
        )}
      </Section>
    </>
  );
}
