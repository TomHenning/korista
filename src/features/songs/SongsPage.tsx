import { useCallback, useEffect, useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { useAuth } from '../../lib/auth';
import { listSongs, setSongsStatus, type SongStatus, type SongListItem } from './api';
import {
  Button,
  Page,
  Tabs,
  Field,
  List,
  ListItem,
  Spinner,
  EmptyState,
  ErrorMessage,
  Card,
  Pill,
  ChipNav,
} from '../../components';
import { addSongsToPracticeList, listActivePracticeLists, type ActivePracticeList } from '../practiceLists/api';
import PracticeListSongs from '../practiceLists/PracticeListSongs';
import styles from './SongsPage.module.css';

const collator = new Intl.Collator('nb');
const STATUSES: SongStatus[] = ['active', 'upcoming', 'archive'];

export default function SongsPage() {
  const { t } = useTranslation('songs');
  const { t: ts } = useTranslation('setlists');
  const { t: tp } = useTranslation('practiceLists');
  const { isEditor } = useAuth();
  const [searchParams] = useSearchParams();
  const listParam = searchParams.get('list');
  // null while loading, so the page does not show all songs before it knows the current list.
  const [lists, setLists] = useState<ActivePracticeList[] | null>(null);

  // Active practice lists become chips next to «Alle sanger». Without them the page works as before.
  useEffect(() => {
    let cancelled = false;
    listActivePracticeLists()
      .then((data) => {
        if (!cancelled) setLists(data);
      })
      .catch(() => {
        if (!cancelled) setLists([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const [activeTab, setActiveTab] = useState<SongStatus>('active');
  const [songs, setSongs] = useState<SongListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  // Editors can pick several songs and move them to another tab at once
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [moving, setMoving] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [moved, setMoved] = useState('');
  // The practice list «Legg til i øveliste» adds to; empty means the current one (or the newest).
  const [targetList, setTargetList] = useState('');
  const [adding, setAdding] = useState(false);

  const loadSongs = useCallback(async (status: SongStatus, isCancelled: () => boolean = () => false) => {
    setLoading(true);
    setError(null);
    try {
      const data = await listSongs(status);
      if (!isCancelled()) setSongs(data);
    } catch (err) {
      if (!isCancelled()) setError((err as Error).message);
    } finally {
      if (!isCancelled()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadSongs(activeTab, () => cancelled);
    return () => {
      cancelled = true;
    };
  }, [activeTab, loadSongs]);

  const filteredSongs = useMemo(() => {
    return songs.filter((song) => {
      const term = searchTerm.toLowerCase();
      const title = (song.title || '').toLowerCase();
      const composer = (song.composer || '').toLowerCase();
      const arranger = (song.arranger || '').toLowerCase();
      return title.includes(term) || composer.includes(term) || arranger.includes(term);
    });
  }, [songs, searchTerm]);

  const sortedSongs = useMemo(() => {
    return [...filteredSongs].sort((a, b) => collator.compare(a.title, b.title));
  }, [filteredSongs]);

  const handleRetry = () => {
    void loadSongs(activeTab);
  };

  function stopSelecting() {
    setSelecting(false);
    setSelected([]);
  }

  function changeTab(tab: SongStatus) {
    stopSelecting();
    setMoveError(null);
    setMoved('');
    setActiveTab(tab);
  }

  function toggle(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]));
  }

  async function moveSelected(status: SongStatus) {
    setMoving(true);
    setMoveError(null);
    setMoved('');
    try {
      await setSongsStatus(selected, status);
      setMoved(t('select.moved', { count: selected.length }));
      stopSelecting();
      void loadSongs(activeTab);
    } catch {
      setMoveError(t('select.moveError'));
    } finally {
      setMoving(false);
    }
  }

  async function addSelectedToList(list: ActivePracticeList) {
    setAdding(true);
    setMoveError(null);
    setMoved('');
    try {
      const count = await addSongsToPracticeList(list.id, selected);
      setMoved(count === 0 ? t('select.alreadyInList', { name: list.name }) : t('select.added', { count, name: list.name }));
      stopSelecting();
    } catch {
      setMoveError(t('select.addError'));
    } finally {
      setAdding(false);
    }
  }

  // Without ?list the page opens the current practice list, if there is one; ?list=all shows every song.
  const current = lists?.find((l) => l.isCurrent);
  const listId = listParam === 'all' ? null : (listParam ?? current?.id ?? null);
  const chipLists = [...(lists ?? [])].sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent));
  const target = chipLists.find((l) => l.id === targetList) ?? chipLists[0];

  const chips =
    chipLists.length > 0 || listId ? (
      <ChipNav
        label={tp('chipsLabel')}
        activeId={listId ?? 'all'}
        items={[
          { id: 'all', label: tp('allSongs'), to: '/songs?list=all' },
          ...chipLists.map((l) => ({ id: l.id, label: l.name, to: `/songs?list=${l.id}` })),
        ]}
      />
    ) : null;

  const actions = (
    <>
      <Link to="/practice-lists">{tp('listTitle')}</Link>
      <Link to="/setlists">{ts('listTitle')}</Link>
      {isEditor && <Link to="/songs/new">{t('newSong')}</Link>}
    </>
  );

  if (listId) {
    return (
      <Page title={t('title')} actions={actions}>
        {chips}
        <PracticeListSongs id={listId} />
      </Page>
    );
  }

  if (loading || (!listParam && !lists)) {
    return (
      <Page title={t('title')} actions={actions}>
        {chips}
        <Spinner />
      </Page>
    );
  }

  if (error) {
    return (
      <Page title={t('title')} actions={actions}>
        {chips}
        <ErrorMessage message={error} onRetry={handleRetry} />
      </Page>
    );
  }

  const toolbar = (
    <div className={styles.toolbar}>
      {chips}
      <Tabs
        tabs={[
          { id: 'active', label: t('tabs.active') },
          { id: 'upcoming', label: t('tabs.upcoming') },
          { id: 'archive', label: t('tabs.archive') },
        ]}
        value={activeTab}
        onChange={(id) => changeTab(id as SongStatus)}
      />
      <Field
        type="search"
        label={t('searchLabel')}
        value={searchTerm}
        onChange={(e) => setSearchTerm(e.target.value)}
      />
      {isEditor && !selecting && sortedSongs.length > 0 && (
        <div>
          <Button variant="secondary" size="sm" onClick={() => setSelecting(true)}>
            {t('select.start')}
          </Button>
        </div>
      )}
      {moveError && <ErrorMessage message={moveError} />}
      {moved && <p role="status">{moved}</p>}
    </div>
  );

  const selectBar = selecting && (
    <div className={styles.selectBar}>
      <span role="status">{t('select.count', { count: selected.length })}</span>
      <Button variant="ghost" size="sm" onClick={() => setSelected(sortedSongs.map((s) => s.id))}>
        {t('select.selectAll')}
      </Button>
      {STATUSES.filter((s) => s !== activeTab).map((status) => (
        <Button
          key={status}
          variant="secondary"
          size="sm"
          disabled={selected.length === 0}
          busy={moving}
          onClick={() => void moveSelected(status)}
        >
          {t(`select.moveTo.${status}`)}
        </Button>
      ))}
      {target && (
        <span className={styles.listPick}>
          <select
            aria-label={t('select.listLabel')}
            className={styles.listSelect}
            value={target.id}
            onChange={(e) => setTargetList(e.target.value)}
          >
            {chipLists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          <Button
            variant="secondary"
            size="sm"
            disabled={selected.length === 0}
            busy={adding}
            onClick={() => void addSelectedToList(target)}
          >
            {t('select.addToList')}
          </Button>
        </span>
      )}
      <Button variant="ghost" size="sm" onClick={stopSelecting}>
        {t('select.done')}
      </Button>
    </div>
  );

  if (sortedSongs.length === 0) {
    return (
      <Page title={t('title')} actions={actions}>
        {toolbar}
        <Card>
          <EmptyState text={searchTerm ? t('noResults') : t('emptyList')} />
        </Card>
      </Page>
    );
  }

  return (
    <Page title={t('title')} actions={actions}>
      {toolbar}
      {selectBar}
      <List>
        {sortedSongs.map((song) => {
          const meta = [song.composer, song.arranger].filter(Boolean).join(' · ');
          const icons = (
            <div className={styles.icons}>
              {song.fileKinds.includes('score') && (
                <span role="img" aria-label={t('hasScores')} data-testid="song-icon">
                  <Pill tone="neutral">{t('hasScores')}</Pill>
                </span>
              )}
              {song.fileKinds.includes('audio') && (
                <span role="img" aria-label={t('hasAudio')} data-testid="song-icon">
                  <Pill tone="neutral">{t('hasAudio')}</Pill>
                </span>
              )}
              {(song.lyrics || song.fileKinds.includes('lyrics')) && (
                <span role="img" aria-label={t('hasLyrics')} data-testid="song-icon">
                  <Pill tone="neutral">{t('hasLyrics')}</Pill>
                </span>
              )}
            </div>
          );

          if (selecting) {
            const id = `select-${song.id}`;
            return (
              <ListItem
                key={song.id}
                start={<input type="checkbox" id={id} checked={selected.includes(song.id)} onChange={() => toggle(song.id)} />}
                title={<label htmlFor={id}>{song.title}</label>}
                subtitle={meta}
                end={icons}
              />
            );
          }

          return (
            <ListItem
              key={song.id}
              to={`/songs/${song.id}`}
              title={song.title}
              subtitle={meta}
              end={icons}
            />
          );
        })}
      </List>
    </Page>
  );
}
