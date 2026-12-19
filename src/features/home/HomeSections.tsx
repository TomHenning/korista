import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Card, Choice, DateTile, EmptyState, ErrorMessage, List, ListItem, Pill, Section, Spinner } from '../../components';
import styles from './HomePage.module.css';
import { formatTime, formatWeekday } from '../../lib/format';
import type { AttendanceResponse } from '../../types/db';
import {
  fetchCurrentPracticeList,
  fetchOpenPolls,
  fetchPendingMemberCount,
  fetchUpcomingEvents,
  setMyResponse,
  type HomeEvent,
  type HomePoll,
  type HomePracticeList,
} from './api';

type AsyncState<T> = { data: T; loading: boolean; error: boolean };

/** Loads data once per deps change; ignores results after unmount or deps change. */
function useAsync<T>(load: () => Promise<T>, initial: T, deps: unknown[]): AsyncState<T> {
  const [state, setState] = useState<AsyncState<T>>({ data: initial, loading: true, error: false });

  useEffect(() => {
    let cancelled = false;
    setState((prev) => ({ ...prev, loading: true, error: false }));
    load().then(
      (data) => {
        if (!cancelled) setState({ data, loading: false, error: false });
      },
      () => {
        if (!cancelled) setState({ data: initial, loading: false, error: true });
      }
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return state;
}

interface UpcomingSectionProps {
  userId: string;
}

export function UpcomingSection({ userId }: UpcomingSectionProps) {
  const { t } = useTranslation('home');
  const { data: events, loading, error } = useAsync<HomeEvent[]>(
    () => fetchUpcomingEvents(userId),
    [],
    [userId]
  );
  const [localResponses, setLocalResponses] = useState<Record<string, AttendanceResponse>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);

  const respond = async (eventId: string, response: AttendanceResponse) => {
    setSavingId(eventId);
    setSavedId(null);
    setSaveFailed(false);
    try {
      await setMyResponse(eventId, response);
      setLocalResponses((prev) => ({ ...prev, [eventId]: response }));
      setSavedId(eventId);
    } catch {
      setSaveFailed(true);
    } finally {
      setSavingId(null);
    }
  };

  const body = loading ? (
    <Spinner />
  ) : error ? (
    <ErrorMessage message={t('upcoming.error')} />
  ) : events.length === 0 ? (
    <Card>
      <EmptyState compact text={t('upcoming.empty')} />
    </Card>
  ) : (
    <List label={t('upcoming.title')}>
      {events.map((event, index) => {
        const current = localResponses[event.id] ?? event.myResponse;
        return (
          <li key={event.id} className={styles.eventRow}>
            <DateTile date={event.starts_at} highlight={index === 0} />
            <Link to={`/calendar/${event.id}`} className={styles.eventBody}>
              <span className={styles.eventTitle}>{event.title}</span>
              <span className={styles.eventMeta}>
                {formatWeekday(event.starts_at)} {formatTime(event.starts_at)}
                {event.location ? ` · ${event.location}` : ''}
              </span>
            </Link>
            <Choice
              label={event.title}
              value={current}
              disabled={savingId === event.id}
              onChange={(response) => void respond(event.id, response)}
              options={[
                { value: 'yes', label: t('upcoming.kommer'), tone: 'positive' },
                { value: 'no', label: t('upcoming.kommerIkke'), tone: 'negative' },
              ]}
            />
          </li>
        );
      })}
    </List>
  );

  return (
    <Section title={t('upcoming.title')}>
      {body}
      {savedId && (
        <p role="status" className={styles.note}>
          {t('upcoming.saved')}
        </p>
      )}
      {saveFailed && <ErrorMessage message={t('upcoming.saveError')} />}
    </Section>
  );
}

export function PracticeListSection() {
  const { t } = useTranslation('home');
  const { data: list, loading, error } = useAsync<HomePracticeList | null>(fetchCurrentPracticeList, null, []);
  const title = list?.name ?? t('practiceList.title');

  return (
    <Section
      title={title}
      action={list ? <Link to={`/practice-lists/${list.id}`}>{t('practiceList.open')}</Link> : undefined}
    >
      {loading ? (
        <Spinner />
      ) : error ? (
        <ErrorMessage message={t('practiceList.error')} />
      ) : !list || list.songs.length === 0 ? (
        <Card>
          <EmptyState compact text={t(list ? 'practiceList.empty' : 'practiceList.none')} />
        </Card>
      ) : (
        <List label={title}>
          {list.songs.map((song) => (
            <ListItem key={song.id} to={`/songs/${song.id}`} title={song.title} />
          ))}
        </List>
      )}
    </Section>
  );
}

interface PollsSectionProps {
  userId: string;
}

export function PollsSection({ userId }: PollsSectionProps) {
  const { t } = useTranslation('home');
  const { data: polls, loading, error } = useAsync<HomePoll[]>(
    () => fetchOpenPolls(userId),
    [],
    [userId]
  );

  return (
    <Section title={t('polls.title')} action={<Link to="/polls">{t('polls.all')}</Link>}>
      {loading ? (
        <Spinner />
      ) : error ? (
        <ErrorMessage message={t('polls.error')} />
      ) : polls.length === 0 ? (
        <Card>
          <EmptyState compact text={t('polls.empty')} />
        </Card>
      ) : (
        <List label={t('polls.title')}>
          {polls.map((poll) => (
            <ListItem
              key={poll.id}
              to={`/polls/${poll.id}`}
              title={poll.question}
              end={<Pill tone="brand">{t('polls.open')}</Pill>}
            />
          ))}
        </List>
      )}
    </Section>
  );
}

export function PendingSection() {
  const { t } = useTranslation('home');
  const { data: count, loading, error } = useAsync<number>(fetchPendingMemberCount, 0, []);

  if (loading) return <Spinner />;
  if (error) return <ErrorMessage message={t('pending.error')} />;
  if (count === 0) return null;

  return (
    <Section title={t('pending.title')}>
      <Card className={styles.pending}>
        <span>{t('pending.text', { count })}</span>
        <Link to="/admin/members">{t('pending.link')}</Link>
      </Card>
    </Section>
  );
}
