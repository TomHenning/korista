import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../lib/auth';
import { formatDate } from '../../lib/format';
import { Card, EmptyState, ErrorMessage, List, ListItem, Page, Pill, Spinner, Tabs } from '../../components';
import { listSetlists, type SetlistSummary } from './api';

type View = 'active' | 'archived';

/** Every setlist: current ones first, old ones under Arkiv. */
export default function SetlistsPage() {
  const { t } = useTranslation('setlists');
  const { isEditor } = useAuth();
  const [view, setView] = useState<View>('active');
  const [setlists, setSetlists] = useState<SetlistSummary[] | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(() => {
    setError(false);
    listSetlists()
      .then(setSetlists)
      .catch(() => setError(true));
  }, []);

  useEffect(load, [load]);

  const actions = isEditor ? <Link to="/setlists/new">{t('newSetlist')}</Link> : undefined;

  if (error) {
    return (
      <Page title={t('listTitle')} backTo="/songs" actions={actions}>
        <ErrorMessage message={t('listLoadError')} onRetry={load} />
      </Page>
    );
  }

  if (!setlists) {
    return (
      <Page title={t('listTitle')} backTo="/songs" actions={actions}>
        <Spinner />
      </Page>
    );
  }

  const shown = setlists.filter((s) => s.archived === (view === 'archived'));
  const counts = {
    active: setlists.filter((s) => !s.archived).length,
    archived: setlists.filter((s) => s.archived).length,
  };

  return (
    <Page title={t('listTitle')} backTo="/songs" actions={actions}>
      <Tabs
        label={t('listTitle')}
        tabs={[
          { id: 'active', label: `${t('tabs.active')} (${counts.active})` },
          { id: 'archived', label: `${t('tabs.archived')} (${counts.archived})` },
        ]}
        value={view}
        onChange={(id) => setView(id as View)}
      />
      {shown.length === 0 ? (
        <Card>
          <EmptyState text={view === 'active' ? t('emptyActive') : t('emptyArchived')} />
        </Card>
      ) : (
        <List>
          {shown.map((s) => {
            const next = s.events[s.events.length - 1];
            const subtitleParts = [
              t('songCount', { count: s.songCount }),
              s.practiceList?.name,
              next && `${next.title}, ${formatDate(next.startsAt)}`,
            ].filter(Boolean);
            return (
              <ListItem
                key={s.id}
                to={`/setlists/${s.id}`}
                title={s.name}
                subtitle={subtitleParts.join(' · ')}
                end={s.events.length > 1 ? (
                  <Pill tone="neutral">{t('eventCount', { count: s.events.length })}</Pill>
                ) : undefined}
              />
            );
          })}
        </List>
      )}
    </Page>
  );
}
