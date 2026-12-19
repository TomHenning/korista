import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../lib/auth';
import { Card, EmptyState, ErrorMessage, List, ListItem, Page, Pill, Spinner, Tabs } from '../../components';
import { listPracticeLists, type PracticeListSummary } from './api';

type View = 'active' | 'archived';

/** Every practice list: current ones first, old ones under Arkiv. */
export default function PracticeListsPage() {
  const { t } = useTranslation('practiceLists');
  const { isEditor } = useAuth();
  const [view, setView] = useState<View>('active');
  const [lists, setLists] = useState<PracticeListSummary[] | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(() => {
    setError(false);
    listPracticeLists()
      .then(setLists)
      .catch(() => setError(true));
  }, []);

  useEffect(load, [load]);

  const actions = isEditor ? <Link to="/practice-lists/new">{t('newList')}</Link> : undefined;

  if (error) {
    return (
      <Page title={t('listTitle')} backTo="/songs" actions={actions}>
        <ErrorMessage message={t('listLoadError')} onRetry={load} />
      </Page>
    );
  }

  if (!lists) {
    return (
      <Page title={t('listTitle')} backTo="/songs" actions={actions}>
        <Spinner />
      </Page>
    );
  }

  const shown = lists.filter((l) => l.archived === (view === 'archived'));
  const counts = {
    active: lists.filter((l) => !l.archived).length,
    archived: lists.filter((l) => l.archived).length,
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
          {shown.map((l) => (
            <ListItem
              key={l.id}
              to={`/practice-lists/${l.id}`}
              title={l.name}
              subtitle={[
                t('songCount', { count: l.songCount }),
                l.setlists.length > 0 && l.setlists.map((s) => s.name).join(', '),
              ]
                .filter(Boolean)
                .join(' · ')}
              end={l.isCurrent ? <Pill tone="brand">{t('currentPill')}</Pill> : undefined}
            />
          ))}
        </List>
      )}
    </Page>
  );
}
