import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button, Card, Dialog, ErrorMessage, Field, Page, Pill, Section, Spinner } from '../../components';
import type { SetlistItemKind } from '../../types/db';
import {
  createSetlist,
  deleteSetlist,
  fetchSetlist,
  fetchSongOptions,
  saveSetlist,
  setSetlistArchived,
  setSetlistPracticeList,
  type SaveItem,
  type SongOption,
} from './api';
import { listActivePracticeLists, fetchPracticeListSongIds } from '../practiceLists/api';
import { filterSongOptions, moveItem, practiceListSuggestions } from './logic';
import styles from './SetlistEditPage.module.css';

type Draft = {
  /** Stable React key: items move, so the index will not do. */
  key: number;
  kind: SetlistItemKind;
  songId: string | null;
  /** Song title (read-only) or the break/heading text being edited. */
  title: string;
  note: string;
};

const PILL_TONE = { song: 'neutral', heading: 'brand', break: 'warning', external: 'neutral' } as const;

/** Headings and contributions are saved only with a text; a break's text is optional. */
function needsTitle(item: Draft): boolean {
  return item.kind === 'heading' || item.kind === 'external';
}

function toSaveItems(items: Draft[]): SaveItem[] {
  return items.map((item): SaveItem => {
    if (item.kind === 'song') return { kind: 'song', songId: item.songId!, note: item.note.trim() || null };
    if (item.kind === 'heading') return { kind: 'heading', title: item.title.trim() };
    if (item.kind === 'external') return { kind: 'external', title: item.title.trim(), note: item.note.trim() || null };
    return { kind: 'break', title: item.title.trim() || null };
  });
}

export default function SetlistEditPage() {
  const { t } = useTranslation('setlists');
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const isEdit = Boolean(id);
  const eventId = searchParams.get('event');

  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [archived, setArchived] = useState(false);
  const [wasArchived, setWasArchived] = useState(false);
  const [practiceLists, setPracticeLists] = useState<{ id: string; name: string }[]>([]);
  // '' is no practice list; savedPracticeListId is what the database has.
  const [practiceListId, setPracticeListId] = useState('');
  const [savedPracticeListId, setSavedPracticeListId] = useState('');
  const [listSongIds, setListSongIds] = useState<string[]>([]);
  const [items, setItems] = useState<Draft[]>([]);
  const [songOptions, setSongOptions] = useState<SongOption[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const nextKey = useRef(0);

  function draft(kind: SetlistItemKind, songId: string | null, title: string, note = ''): Draft {
    nextKey.current += 1;
    return { key: nextKey.current, kind, songId, title, note };
  }

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [detail, options, lists] = await Promise.all([
          isEdit && id ? fetchSetlist(id) : Promise.resolve(null),
          fetchSongOptions(),
          // The editor still works without practice lists.
          listActivePracticeLists().catch(() => []),
        ]);
        if (cancelled) return;
        // A new setlist starts in the current practice list.
        const linked = detail ? detail.practiceList : lists.find((list) => list.isCurrent);
        // An archived list is not among the active ones, but stays selectable when it is linked.
        setPracticeLists(linked && !lists.some((list) => list.id === linked.id) ? [linked, ...lists] : lists);
        setPracticeListId(linked?.id ?? '');
        setSavedPracticeListId(detail?.practiceList?.id ?? '');
        if (detail) {
          setName(detail.name);
          setNotes(detail.notes ?? '');
          setArchived(detail.archived);
          setWasArchived(detail.archived);
          setItems(
            detail.items.map((item) =>
              draft(item.kind, item.songId, item.title ?? (item.kind === 'song' ? t('unknownSong') : ''), item.note ?? '')
            )
          );
        }
        setSongOptions(options);
      } catch {
        if (!cancelled) setLoadError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
    // Loads once per setlist; draft only reads a ref and t does not change here.
  }, [id, isEdit]);

  useEffect(() => {
    let cancelled = false;
    setListSongIds([]);
    if (practiceListId) {
      fetchPracticeListSongIds(practiceListId)
        .then((ids) => {
          if (!cancelled) setListSongIds(ids);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [practiceListId]);

  const listSongSet = new Set(listSongIds);
  const matches = query.trim()
    ? filterSongOptions(songOptions, query, listSongSet)
    : practiceListSuggestions(songOptions, listSongIds, new Set(items.map((item) => item.songId ?? '')));
  const nameError = showErrors && !name.trim() ? t('nameRequired') : undefined;

  function update(key: number, patch: Partial<Draft>) {
    setItems((prev) => prev.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }

  function addSong(option: SongOption) {
    setItems((prev) => [...prev, draft('song', option.id, option.title)]);
    setQuery('');
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setShowErrors(true);
    if (!name.trim() || items.some((i) => needsTitle(i) && !i.title.trim())) return;

    const values = { name: name.trim(), notes: notes.trim() || null };
    setSaving(true);
    setSaveError(null);
    try {
      // Create once; a retry after a failed save reuses the setlist already made.
      let setlistId = id ?? createdId;
      if (!setlistId) {
        setlistId = await createSetlist(values.name, values.notes, eventId);
        setCreatedId(setlistId);
      }
      await saveSetlist(setlistId, values, toSaveItems(items));
      if (isEdit && archived !== wasArchived) await setSetlistArchived(setlistId, archived);
      if (practiceListId !== savedPracticeListId) await setSetlistPracticeList(setlistId, practiceListId || null);
      // Archiving has already unmarked it.
      navigate(`/setlists/${setlistId}`, { replace: true });
    } catch {
      setSaveError(t('saveError'));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!id) return;
    setDeleting(true);
    try {
      await deleteSetlist(id);
      navigate('/setlists', { replace: true });
    } catch {
      setSaveError(t('deleteError'));
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  }

  const title = isEdit ? t('editTitle') : t('newSetlist');
  const backTo = id ? `/setlists/${id}` : '/setlists';

  if (loading) {
    return (
      <Page title={title} backTo={backTo} width="narrow">
        <Spinner />
      </Page>
    );
  }

  if (loadError) {
    return (
      <Page title={title} backTo={backTo} width="narrow">
        <ErrorMessage message={t('loadError')} />
      </Page>
    );
  }

  let songNumber = 0;

  return (
    <Page title={title} backTo={backTo} width="narrow">
      <form onSubmit={handleSubmit} noValidate className={styles.form}>
        <Section title={t('sectionAbout')}>
          <Card padded>
            <div className={styles.stack}>
              <Field label={t('name')} value={name} onChange={(e) => setName(e.target.value)} error={nameError} maxLength={200} />
              <Field label={t('notes')} as="textarea" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
              <Field as="select" label={t('practiceList')} value={practiceListId} onChange={(e) => setPracticeListId(e.target.value)}>
                <option value="">{t('noPracticeList')}</option>
                {practiceLists.map((list) => (
                  <option key={list.id} value={list.id}>
                    {list.name}
                  </option>
                ))}
              </Field>
              {isEdit && (
                <label className={styles.checkRow}>
                  <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
                  {t('archive')}
                </label>
              )}
            </div>
          </Card>
        </Section>

        <Section title={t('programHeading')}>
          {items.length === 0 ? (
            <Card padded>
              <p className={styles.empty}>{t('noSongs')}</p>
            </Card>
          ) : (
            <ol className={styles.list}>
              {items.map((item, idx) => {
                const number = item.kind === 'song' ? ++songNumber : null;
                const label = item.kind === 'song' ? item.title : t(`kind.${item.kind}`);
                return (
                  <li key={item.key} className={[styles.row, item.kind !== 'song' && styles.rowMuted].filter(Boolean).join(' ')}>
                    <div className={styles.rowHead}>
                      {number !== null ? (
                        <span className={styles.position}>{number}</span>
                      ) : (
                        <Pill tone={PILL_TONE[item.kind]}>{label}</Pill>
                      )}
                      {item.kind === 'song' && <span className={styles.title}>{item.title}</span>}
                    </div>
                    {item.kind === 'song' ? (
                      <Field
                        label={t('itemNote')}
                        value={item.note}
                        maxLength={500}
                        onChange={(e) => update(item.key, { note: e.target.value })}
                      />
                    ) : item.kind === 'external' ? (
                      <>
                        <Field
                          label={t('externalTitle')}
                          value={item.title}
                          maxLength={200}
                          error={showErrors && !item.title.trim() ? t('externalRequired') : undefined}
                          onChange={(e) => update(item.key, { title: e.target.value })}
                        />
                        <Field
                          label={t('itemNote')}
                          value={item.note}
                          maxLength={500}
                          onChange={(e) => update(item.key, { note: e.target.value })}
                        />
                      </>
                    ) : (
                      <Field
                        label={item.kind === 'heading' ? t('headingTitle') : t('breakTitle')}
                        value={item.title}
                        maxLength={200}
                        error={showErrors && item.kind === 'heading' && !item.title.trim() ? t('headingRequired') : undefined}
                        onChange={(e) => update(item.key, { title: e.target.value })}
                      />
                    )}
                    <div className={styles.rowActions}>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={idx === 0}
                        aria-label={t('moveUpLabel', { title: label })}
                        onClick={() => setItems((prev) => moveItem(prev, idx, idx - 1))}
                      >
                        ↑ {t('moveUp')}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={idx === items.length - 1}
                        aria-label={t('moveDownLabel', { title: label })}
                        onClick={() => setItems((prev) => moveItem(prev, idx, idx + 1))}
                      >
                        ↓ {t('moveDown')}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={t('removeLabel', { title: label })}
                        onClick={() => setItems((prev) => prev.filter((i) => i.key !== item.key))}
                      >
                        {t('remove')}
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          <Card padded>
            <div className={styles.stack}>
              <Field type="search" label={t('searchSongs')} value={query} onChange={(e) => setQuery(e.target.value)} />
              {query.trim() && matches.length === 0 && <p className={styles.empty}>{t('pickerEmpty')}</p>}
              {matches.length > 0 && (
                <ul className={styles.options}>
                  {matches.map((option) => (
                    <li key={option.id}>
                      <button type="button" className={styles.option} onClick={() => addSong(option)}>
                        <span className={styles.optionTitle}>{option.title}</span>
                        {listSongSet.has(option.id) && <Pill tone="brand">{t('fromPracticeList')}</Pill>}
                        {option.status !== 'active' && (
                          <Pill tone="neutral">{t(`songStatus.${option.status}`)}</Pill>
                        )}
                        <span className={styles.optionAdd} aria-hidden="true">
                          +
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className={styles.addRow}>
                <Button type="button" variant="secondary" size="sm" onClick={() => setItems((p) => [...p, draft('break', null, '')])}>
                  + {t('addBreak')}
                </Button>
                <Button type="button" variant="secondary" size="sm" onClick={() => setItems((p) => [...p, draft('heading', null, '')])}>
                  + {t('addHeading')}
                </Button>
                <Button type="button" variant="secondary" size="sm" onClick={() => setItems((p) => [...p, draft('external', null, '')])}>
                  + {t('addExternal')}
                </Button>
              </div>
            </div>
          </Card>
        </Section>

        {saveError && <ErrorMessage message={saveError} />}

        <div className={styles.footer}>
          {isEdit && (
            <Button type="button" variant="danger" onClick={() => setConfirmDelete(true)}>
              {t('delete')}
            </Button>
          )}
          <div className={styles.footerEnd}>
            <Button type="button" variant="secondary" onClick={() => navigate(backTo)} disabled={saving}>
              {t('cancel')}
            </Button>
            <Button type="submit" busy={saving}>
              {t('save')}
            </Button>
          </div>
        </div>
      </form>

      <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)} title={t('deleteTitle')}>
        <p>{t('deleteBody', { name })}</p>
        <div className={styles.dialogActions}>
          <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
            {t('cancel')}
          </Button>
          <Button variant="danger" busy={deleting} onClick={handleDelete}>
            {t('delete')}
          </Button>
        </div>
      </Dialog>
    </Page>
  );
}
