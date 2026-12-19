import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button, Card, Dialog, ErrorMessage, Field, Page, Section, Spinner } from '../../components';
import {
  createPracticeList,
  deletePracticeList,
  fetchPracticeList,
  savePracticeList,
  setCurrentPracticeList,
  setPracticeListArchived,
} from './api';
import { fetchSongOptions, type SongOption } from '../setlists/api';
import { filterSongOptions, moveItem } from '../setlists/logic';
import styles from './PracticeListEditPage.module.css';

/** A song on the list being edited; a song is on a list at most once, so its id is the key. */
type DraftSong = { id: string; title: string };

export default function PracticeListEditPage() {
  const { t } = useTranslation('practiceLists');
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const isEdit = Boolean(id);

  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [archived, setArchived] = useState(false);
  const [wasArchived, setWasArchived] = useState(false);
  const [current, setCurrent] = useState(false);
  const [wasCurrent, setWasCurrent] = useState(false);
  const [songs, setSongs] = useState<DraftSong[]>([]);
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
  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [detail, options] = await Promise.all([
          isEdit && id ? fetchPracticeList(id) : Promise.resolve(null),
          fetchSongOptions(),
        ]);
        if (cancelled) return;
        if (detail) {
          setName(detail.name);
          setNotes(detail.notes ?? '');
          setArchived(detail.archived);
          setWasArchived(detail.archived);
          setCurrent(detail.isCurrent);
          setWasCurrent(detail.isCurrent);
          setSongs(detail.songs.map((song) => ({ id: song.id, title: song.title })));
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
  }, [id, isEdit]);

  const chosen = new Set(songs.map((song) => song.id));
  const matches = filterSongOptions(
    songOptions.filter((option) => !chosen.has(option.id)),
    query
  );
  const nameError = showErrors && !name.trim() ? t('nameRequired') : undefined;

  function addSong(option: SongOption) {
    setSongs((prev) => [...prev, { id: option.id, title: option.title }]);
    setQuery('');
  }

  function removeSong(songId: string) {
    setSongs((prev) => prev.filter((s) => s.id !== songId));
  }

  function moveSong(index: number, delta: number) {
    setSongs((prev) => moveItem(prev, index, index + delta));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setShowErrors(true);
    if (!name.trim()) return;

    const values = { name: name.trim(), notes: notes.trim() || null };
    setSaving(true);
    setSaveError(null);
    try {
      let practiceListId = id ?? createdId;
      if (!practiceListId) {
        practiceListId = await createPracticeList(values.name, values.notes);
        setCreatedId(practiceListId);
      }
      const songIds = songs.map((s) => s.id);
      await savePracticeList(practiceListId, values, songIds);
      if (isEdit && archived !== wasArchived) await setPracticeListArchived(practiceListId, archived);
      if (!archived && current !== wasCurrent) await setCurrentPracticeList(practiceListId, current);
      navigate(`/practice-lists/${practiceListId}`, { replace: true });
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
      await deletePracticeList(id);
      navigate('/practice-lists', { replace: true });
    } catch {
      setSaveError(t('deleteError'));
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  }

  const title = isEdit ? t('editTitle') : t('newList');
  const backTo = id ? `/practice-lists/${id}` : '/practice-lists';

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

  return (
    <Page title={title} backTo={backTo} width="narrow">
      <form onSubmit={handleSubmit} noValidate className={styles.form}>
        <Section title={t('sectionAbout')}>
          <Card padded>
            <div className={styles.stack}>
              <Field
                label={t('name')}
                value={name}
                onChange={(e) => setName(e.target.value)}
                error={nameError}
                maxLength={200}
              />
              <Field
                label={t('notes')}
                as="textarea"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
              <label className={styles.checkRow}>
                <input
                  type="checkbox"
                  checked={current && !archived}
                  disabled={archived}
                  onChange={(e) => setCurrent(e.target.checked)}
                />
                {t('current')}
              </label>
              {isEdit && (
                <label className={styles.checkRow}>
                  <input
                    type="checkbox"
                    checked={archived}
                    onChange={(e) => setArchived(e.target.checked)}
                  />
                  {t('archive')}
                </label>
              )}
            </div>
          </Card>
        </Section>

        <Section title={t('songsHeading')}>
          {songs.length === 0 ? (
            <Card padded>
              <p className={styles.empty}>{t('noSongs')}</p>
            </Card>
          ) : (
            <ol className={styles.list}>
              {songs.map((song, idx) => (
                <li key={song.id} className={styles.row}>
                  <div className={styles.rowHead}>
                    <span className={styles.position}>{idx + 1}</span>
                    <span className={styles.title}>{song.title}</span>
                  </div>
                  <div className={styles.rowActions}>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={idx === 0}
                      aria-label={t('moveUpLabel', { title: song.title })}
                      onClick={() => moveSong(idx, -1)}
                    >
                      ↑ {t('moveUp')}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={idx === songs.length - 1}
                      aria-label={t('moveDownLabel', { title: song.title })}
                      onClick={() => moveSong(idx, 1)}
                    >
                      ↓ {t('moveDown')}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={t('removeLabel', { title: song.title })}
                      onClick={() => removeSong(song.id)}
                    >
                      {t('remove')}
                    </Button>
                  </div>
                </li>
              ))}
            </ol>
          )}

          <Card padded>
            <div className={styles.stack}>
              <Field
                type="search"
                label={t('searchSongs')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query.trim() && matches.length === 0 && <p className={styles.empty}>{t('pickerEmpty')}</p>}
              {matches.length > 0 && (
                <ul className={styles.options}>
                  {matches.map((option) => (
                    <li key={option.id}>
                      <button type="button" className={styles.option} onClick={() => addSong(option)}>
                        <span className={styles.optionTitle}>{option.title}</span>
                        <span className={styles.optionAdd} aria-hidden="true">
                          +
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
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

      <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)} title={t('delete')}>
        <p>{t('deleteConfirm')}</p>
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
