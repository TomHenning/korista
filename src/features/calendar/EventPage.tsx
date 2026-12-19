import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../lib/auth';
import { getEvent, type EventDetail } from './api';
import { buildIcs } from './ics';
import { formatDate, formatTime, formatWeekday } from '../../lib/format';
import {
  Button,
  Card,
  DateTile,
  EmptyState,
  ErrorMessage,
  List,
  ListItem,
  Page,
  Pill,
  Spinner,
} from '../../components';
import styles from './EventPage.module.css';
import AttendancePanel from './AttendancePanel';

export default function EventPage() {
  const { t } = useTranslation('calendar');
  const { isEditor } = useAuth();
  const { id } = useParams<{ id: string }>();
  const [event, setEvent] = useState<EventDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      if (!id) return;
      setLoading(true);
      setError(null);
      try {
        const data = await getEvent(id);
        if (cancelled) return;
        setEvent(data);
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
  }, [id, t]);

  const handleAddToCalendar = () => {
    if (!event) return;
    const icsContent = buildIcs({
      id: event.id,
      title: event.title,
      startsAt: event.starts_at,
      endsAt: event.ends_at,
      location: event.location,
      description: event.description,
    });
    const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hendelse-${event.id}.ics`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <Page title={t('title')} backTo="/calendar">
        <Spinner />
      </Page>
    );
  }

  if (error) {
    return (
      <Page title={t('title')} backTo="/calendar">
        <ErrorMessage message={error} />
      </Page>
    );
  }

  if (!event) {
    return (
      <Page title={t('title')} backTo="/calendar">
        <EmptyState text={t('notFound')} />
      </Page>
    );
  }

  const editorActions = isEditor ? (
    <Link to={`/calendar/${event.id}/edit`}>{t('edit')}</Link>
  ) : null;

  const time = event.ends_at
    ? `${formatTime(event.starts_at)} – ${formatTime(event.ends_at)}`
    : formatTime(event.starts_at);
  const kind = t('kind.' + event.kind);

  return (
    <Page title={event.title} backTo="/calendar" actions={editorActions}>
      <Card className={styles.summary}>
        <div className={styles.when}>
          <DateTile date={event.starts_at} highlight />
          <div className={styles.whenText}>
            <p className={styles.date}>
              {formatWeekday(event.starts_at)}, {formatDate(event.starts_at)}
            </p>
            <p className={styles.time}>{time}</p>
          </div>
          {kind !== event.title && <Pill tone="brand">{kind}</Pill>}
        </div>
        {event.location && (
          <p className={styles.place}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" />
              <circle cx="12" cy="10" r="2.5" />
            </svg>
            <span className={styles.visuallyHidden}>{t('location')}: </span>
            <a
              href={`https://maps.google.com/?q=${encodeURIComponent(event.location)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              {event.location}
            </a>
          </p>
        )}
        {event.description && <p className={styles.description}>{event.description}</p>}
        <div className={styles.toolbar}>
          <Button variant="ghost" size="sm" onClick={handleAddToCalendar}>
            {t('addToCalendar')}
          </Button>
        </div>
      </Card>

      {(event.setlist_id || event.practiceList) && (
        <div className={styles.setlist}>
          <List>
            {event.setlist_id && (
              <ListItem
                to={`/setlists/${event.setlist_id}`}
                title={event.setlist?.name ?? t('setlist')}
                subtitle={event.setlist ? t('setlist') : undefined}
              />
            )}
            {event.practiceList && (
              <ListItem
                to={`/practice-lists/${event.practiceList.id}`}
                title={event.practiceList.name}
                subtitle={t('practiceList')}
              />
            )}
          </List>
        </div>
      )}
      {!event.setlist_id && isEditor && event.kind !== 'rehearsal' && (
        <p className={styles.setlist}>
          <Link to={`/setlists/new?event=${event.id}`}>+ {t('createSetlist')}</Link>
        </p>
      )}

      {event.attendance_enabled && <AttendancePanel eventId={event.id} isEditor={isEditor} />}
    </Page>
  );
}
