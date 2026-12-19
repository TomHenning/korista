import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../lib/auth';
import { formatDate, formatTime } from '../../lib/format';
import { Card, EmptyState, ErrorMessage, List, ListItem, Page, Pill, Section, Spinner } from '../../components';
import { fetchSetlist, type SetlistDetail } from './api';
import ProgramList from './ProgramList';
import styles from './SetlistPage.module.css';

export default function SetlistPage() {
  const { t } = useTranslation('setlists');
  const { id } = useParams<{ id: string }>();
  const { isEditor } = useAuth();
  const [setlist, setSetlist] = useState<SetlistDetail | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(() => {
    if (!id) return;
    setError(false);
    fetchSetlist(id)
      .then(setSetlist)
      .catch(() => setError(true));
  }, [id]);

  useEffect(load, [load]);

  if (error) {
    return (
      <Page title={t('title')} backTo="/setlists">
        <ErrorMessage message={t('loadError')} onRetry={load} />
      </Page>
    );
  }

  if (!setlist) {
    return (
      <Page title={t('title')} backTo="/setlists">
        <Spinner />
      </Page>
    );
  }

  const songCount = setlist.items.filter((i) => i.kind === 'song').length;

  return (
    <Page
      title={setlist.name}
      backTo="/setlists"
      actions={isEditor ? <Link to={`/setlists/${setlist.id}/edit`}>{t('edit')}</Link> : undefined}
    >
      <div className={styles.summaryCard}>
        <Card padded>
          <div className={styles.summary}>
            <p className={styles.meta}>
              {t('songCount', { count: songCount })}
              {setlist.archived && <Pill tone="neutral">{t('archivedPill')}</Pill>}
            </p>
            {setlist.practiceList && (
              <p className={styles.practiceList}>
                {t('practiceList')}:{' '}
                <Link to={`/practice-lists/${setlist.practiceList.id}`}>{setlist.practiceList.name}</Link>
              </p>
            )}
            {setlist.notes && <p className={styles.notes}>{setlist.notes}</p>}
            {songCount > 0 && (
              <Link className={styles.programLink} to={`/setlists/${setlist.id}/program`}>
                {t('programView')}
              </Link>
            )}
          </div>
        </Card>
      </div>

      {setlist.events.length > 0 && (
        <Section title={t('usedAt')}>
          <List>
            {setlist.events.map((e) => (
              <ListItem
                key={e.id}
                to={`/calendar/${e.id}`}
                title={e.title}
                subtitle={`${formatDate(e.startsAt)} ${formatTime(e.startsAt)}`}
              />
            ))}
          </List>
        </Section>
      )}

      <Section title={t('programHeading')}>
        {setlist.items.length === 0 ? (
          <Card>
            <EmptyState text={t('noSongs')} />
          </Card>
        ) : (
          <ProgramList items={setlist.items} />
        )}
      </Section>
    </Page>
  );
}
