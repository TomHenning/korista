import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Card, EmptyState, ErrorMessage, Spinner } from '../../components';
import { fetchPracticeList, type PracticeListDetail } from './api';
import SongList from './SongList';
import styles from './PracticeListSongs.module.css';

/** The songs of one practice list, for the repertoire page. */
export default function PracticeListSongs({ id }: { id: string }) {
  const { t } = useTranslation('practiceLists');
  const [list, setList] = useState<PracticeListDetail | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(() => {
    setError(false);
    setList(null);
    fetchPracticeList(id)
      .then(setList)
      .catch(() => setError(true));
  }, [id]);

  useEffect(load, [load]);

  if (error) return <ErrorMessage message={t('loadError')} onRetry={load} />;
  if (!list) return <Spinner />;

  return (
    <div className={styles.wrap}>
      <p className={styles.meta}>
        <span>{t('songCount', { count: list.songs.length })}</span>
        <Link to={`/practice-lists/${list.id}`}>{t('openList')}</Link>
      </p>
      {list.songs.length === 0 ? (
        <Card>
          <EmptyState text={t('noSongs')} />
        </Card>
      ) : (
        <SongList songs={list.songs} label={list.name} />
      )}
    </div>
  );
}
