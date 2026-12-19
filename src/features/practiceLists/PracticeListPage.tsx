import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../lib/auth';
import { Card, EmptyState, ErrorMessage, List, ListItem, Page, Pill, Section, Spinner } from '../../components';
import { fetchPracticeList, type PracticeListDetail } from './api';
import SongList from './SongList';
import styles from './PracticeListPage.module.css';

export default function PracticeListPage() {
  const { t } = useTranslation('practiceLists');
  const { id } = useParams<{ id: string }>();
  const { isEditor } = useAuth();
  const [list, setList] = useState<PracticeListDetail | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(() => {
    if (!id) return;
    setError(false);
    fetchPracticeList(id)
      .then(setList)
      .catch(() => setError(true));
  }, [id]);

  useEffect(load, [load]);

  if (error) {
    return (
      <Page title={t('title')} backTo="/practice-lists">
        <ErrorMessage message={t('loadError')} onRetry={load} />
      </Page>
    );
  }

  if (!list) {
    return (
      <Page title={t('title')} backTo="/practice-lists">
        <Spinner />
      </Page>
    );
  }

  return (
    <Page
      title={list.name}
      backTo="/practice-lists"
      actions={isEditor ? <Link to={`/practice-lists/${list.id}/edit`}>{t('edit')}</Link> : undefined}
    >
      <div className={styles.summaryCard}>
        <Card padded>
          <div className={styles.summary}>
            <p className={styles.meta}>
              {list.isCurrent && <Pill tone="brand">{t('currentPill')}</Pill>}
              {list.archived && <Pill tone="neutral">{t('archivedPill')}</Pill>}
            </p>
            {list.notes && <p className={styles.notes}>{list.notes}</p>}
          </div>
        </Card>
      </div>

      <Section title={t('songsHeading')}>
        {list.songs.length === 0 ? (
          <Card>
            <EmptyState text={t('noSongs')} />
          </Card>
        ) : (
          <SongList songs={list.songs} />
        )}
      </Section>

      <Section title={t('concertsHeading')}>
        {list.setlists.length === 0 ? (
          <Card>
            <EmptyState text={t('noConcerts')} />
          </Card>
        ) : (
          <List>
            {[...list.setlists]
              .sort((a, b) => a.archived === b.archived ? 0 : a.archived ? 1 : -1)
              .map((setlist) => (
                <ListItem
                  key={setlist.id}
                  to={`/setlists/${setlist.id}`}
                  title={setlist.name}
                />
              ))}
          </List>
        )}
      </Section>
    </Page>
  );
}
