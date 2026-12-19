import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../lib/auth';
import { deleteEvents, listEvents, myResponses, updateEvents } from './api';
import { groupByMonth } from './grouping';
import { formatTime, formatWeekday } from '../../lib/format';
import {
  Button,
  Card,
  DateTile,
  Dialog,
  EmptyState,
  ErrorMessage,
  List,
  ListItem,
  Page,
  Pill,
  Section,
  Spinner,
  type PillTone,
} from '../../components';
import type { Event, EventKind, AttendanceResponse } from '../../types/db';
import styles from './CalendarPage.module.css';

const RESPONSE_TONE: Record<AttendanceResponse, PillTone> = {
  yes: 'positive',
  no: 'negative',
  maybe: 'warning',
};

export default function CalendarPage() {
  const { t, i18n } = useTranslation('calendar');
  const { isEditor } = useAuth();
  const [showPast, setShowPast] = useState(false);
  const [events, setEvents] = useState<Event[]>([]);
  const [responses, setResponses] = useState<Record<string, AttendanceResponse>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Raised after a change to several events, to load the list again
  const [reloads, setReloads] = useState(0);
  // Editors can pick several events and change or delete them at once
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [newKind, setNewKind] = useState<EventKind>('rehearsal');

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const from = new Date().toISOString();
        const data = await listEvents(from, showPast);
        if (cancelled) return;
        setEvents(data);
        const ids = data.map((e) => e.id);
        const resp = await myResponses(ids);
        if (cancelled) return;
        setResponses(resp);
      } catch {
        if (cancelled) return;
        setError(t('loadError'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [showPast, reloads, t]);

  function stopSelecting() {
    setSelecting(false);
    setSelected([]);
  }

  function toggle(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]));
  }

  /** Runs a change on the selected events, then reports it and loads the list again. */
  async function changeSelected(change: (ids: string[]) => Promise<void>, doneText: string) {
    setBusy(true);
    setActionError(null);
    setMessage('');
    try {
      await change(selected);
      setMessage(t(doneText, { count: selected.length }));
      stopSelecting();
      setReloads((n) => n + 1);
    } catch {
      setActionError(t('select.error'));
    } finally {
      setBusy(false);
      setConfirmDelete(false);
    }
  }

  if (loading) {
    return (
      <Page title={t('title')}>
        <Spinner />
      </Page>
    );
  }

  if (error) {
    return (
      <Page title={t('title')}>
        <ErrorMessage message={error} />
      </Page>
    );
  }

  const groups = groupByMonth(events, i18n.language);

  // One main action in the header keeps the title readable on phones;
  // the rest go in the toolbar under it.
  const editorActions = isEditor ? (
    <Link to="/calendar/new">{t('newEvent')}</Link>
  ) : null;

  const toolbar = (
    <div className={styles.toolbar}>
      <Button
        variant="ghost"
        size="sm"
        aria-pressed={showPast}
        onClick={() => {
          stopSelecting();
          setShowPast((v) => !v);
        }}
      >
        {showPast ? t('hidePast') : t('showPast')}
      </Button>
      {isEditor && !selecting && events.length > 0 && (
        <Button variant="ghost" size="sm" onClick={() => setSelecting(true)}>
          {t('select.start')}
        </Button>
      )}
      {isEditor && (
        <Link to="/calendar/report" className={styles.toolbarLink}>
          {t('report')}
        </Link>
      )}
    </div>
  );

  const nothing = selected.length === 0 || busy;
  const selectBar = selecting && (
    <div className={styles.selectBar}>
      <span role="status">{t('select.count', { count: selected.length })}</span>
      <Button variant="ghost" size="sm" onClick={() => setSelected(events.map((e) => e.id))}>
        {t('select.selectAll')}
      </Button>
      <span className={styles.kindPick}>
        <select
          aria-label={t('select.kindLabel')}
          className={styles.kindSelect}
          value={newKind}
          onChange={(e) => setNewKind(e.target.value as EventKind)}
        >
          <option value="rehearsal">{t('kind.rehearsal')}</option>
          <option value="concert">{t('kind.concert')}</option>
          <option value="other">{t('kind.other')}</option>
        </select>
        <Button
          variant="secondary"
          size="sm"
          disabled={nothing}
          onClick={() => void changeSelected((ids) => updateEvents(ids, { kind: newKind }), 'select.updated')}
        >
          {t('select.setKind')}
        </Button>
      </span>
      <Button
        variant="secondary"
        size="sm"
        disabled={nothing}
        onClick={() => void changeSelected((ids) => updateEvents(ids, { attendance_enabled: true }), 'select.updated')}
      >
        {t('select.attendanceOn')}
      </Button>
      <Button
        variant="secondary"
        size="sm"
        disabled={nothing}
        onClick={() => void changeSelected((ids) => updateEvents(ids, { attendance_enabled: false }), 'select.updated')}
      >
        {t('select.attendanceOff')}
      </Button>
      <Button variant="danger" size="sm" disabled={nothing} onClick={() => setConfirmDelete(true)}>
        {t('select.delete')}
      </Button>
      <Button variant="ghost" size="sm" onClick={stopSelecting}>
        {t('select.done')}
      </Button>
    </div>
  );

  const notices = (
    <>
      {actionError && <ErrorMessage message={actionError} />}
      {message && <p role="status">{message}</p>}
    </>
  );

  if (groups.length === 0) {
    return (
      <Page title={t('title')} actions={editorActions}>
        {toolbar}
        {notices}
        <Card>
          <EmptyState text={t('empty')} />
        </Card>
      </Page>
    );
  }

  const now = Date.now();
  const nextId = events.find((e) => new Date(e.starts_at).getTime() >= now)?.id;

  return (
    <Page title={t('title')} actions={editorActions}>
      {toolbar}
      {notices}
      {selectBar}
      {groups.map((group) => (
        <Section key={group.key} title={group.label}>
          <List label={group.label}>
            {group.events.map((event) => {
              const response = responses[event.id];
              const kind = t(`kind.${event.kind}`);
              const meta = [
                // Skip the kind label when the title already repeats it, e.g. title "Rehearsal" with kind "Rehearsal"
                event.title.trim().toLowerCase() === kind.toLowerCase() ? null : kind,
                `${formatWeekday(event.starts_at)} ${formatTime(event.starts_at)}`,
                event.location,
              ]
                .filter(Boolean)
                .join(' · ');
              const tile = <DateTile date={event.starts_at} highlight={event.id === nextId} />;
              const pill = (
                <Pill tone={response ? RESPONSE_TONE[response] : 'neutral'}>
                  {response ? t(`response.${response}`) : t('response.none')}
                </Pill>
              );
              if (selecting) {
                const id = `select-${event.id}`;
                return (
                  <ListItem
                    key={event.id}
                    title={<label htmlFor={id}>{event.title}</label>}
                    subtitle={meta}
                    start={
                      <span className={styles.pick}>
                        <input type="checkbox" id={id} checked={selected.includes(event.id)} onChange={() => toggle(event.id)} />
                        {tile}
                      </span>
                    }
                    end={pill}
                  />
                );
              }
              return (
                <ListItem
                  key={event.id}
                  to={`/calendar/${event.id}`}
                  title={event.title}
                  subtitle={meta}
                  start={tile}
                  end={pill}
                />
              );
            })}
          </List>
        </Section>
      ))}
      {confirmDelete && (
        <Dialog
          open
          onClose={() => setConfirmDelete(false)}
          title={t('select.deleteTitle', { count: selected.length })}
        >
          <p>{t('select.deleteText')}</p>
          <div className={styles.dialogActions}>
            <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
              {t('select.cancel')}
            </Button>
            <Button
              variant="danger"
              busy={busy}
              onClick={() => void changeSelected(deleteEvents, 'select.deleted')}
            >
              {t('select.delete')}
            </Button>
          </div>
        </Dialog>
      )}
    </Page>
  );
}
