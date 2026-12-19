import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import {
  Page,
  Section,
  Card,
  Field,
  Button,
  Dialog,
  ErrorMessage,
  EmptyState,
  List,
  ListItem,
} from '../../components';
import { deleteFile, replaceFile } from '../../lib/files';
import { fileTitle } from '../../lib/fileTitle';
import type { Song, SongFile, SongStatus } from '../../types/db';
import { deleteSong, getSongForEdit, listSongFiles, saveSong } from './editApi';
import { FileUpload } from './FileUpload';
import { untag } from './VoiceTagBar';
import styles from './SongEditPage.module.css';

type FormState = {
  title: string;
  composer: string;
  arranger: string;
  language: string;
  status: SongStatus;
  notes: string;
};

const EMPTY_FORM: FormState = {
  title: '',
  composer: '',
  arranger: '',
  language: '',
  status: 'upcoming',
  notes: '',
};

function toForm(song: Song): FormState {
  return {
    title: song.title,
    composer: song.composer ?? '',
    arranger: song.arranger ?? '',
    language: song.language ?? '',
    status: song.status,
    notes: song.notes ?? '',
  };
}

/** The first line of the lyrics with words in it, without its voice tags and markdown. */
function firstLine(lyrics: string | null): string | null {
  const line = lyrics?.split('\n').find((l) => l.trim() !== '');
  return line ? untag(line).replace(/^#+\s*|\*/g, '').trim() : null;
}

function orNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

export default function SongEditPage() {
  const { t } = useTranslation('songEdit');
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const isEdit = Boolean(id);

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [files, setFiles] = useState<SongFile[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [titleError, setTitleError] = useState<string | undefined>(undefined);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  // Shown as a preview here; the lyrics have their own page (LyricsEditPage)
  const [lyrics, setLyrics] = useState<string | null>(null);
  const [fileDeleteId, setFileDeleteId] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [fileStatus, setFileStatus] = useState('');
  const replaceInput = useRef<HTMLInputElement>(null);
  const [replaceTarget, setReplaceTarget] = useState<SongFile | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    Promise.all([getSongForEdit(id), listSongFiles(id)])
      .then(([song, songFiles]) => {
        if (cancelled) return;
        setForm(toForm(song));
        setLyrics(song.lyrics);
        setFiles(songFiles);
      })
      .catch(() => {
        if (!cancelled) setLoadError(t('loadError'));
      });
    return () => {
      cancelled = true;
    };
  }, [id, t]);

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = async () => {
    if (!form.title.trim()) {
      setTitleError(t('titleRequired'));
      return;
    }
    setTitleError(undefined);
    setSaveError(null);
    setSaving(true);
    try {
      const saved = await saveSong({
        id: isEdit ? id : undefined,
        title: form.title.trim(),
        composer: orNull(form.composer),
        arranger: orNull(form.arranger),
        language: orNull(form.language),
        status: form.status,
        notes: orNull(form.notes),
      });
      // A new song opens in the editor, where files can now be uploaded.
      if (isEdit) navigate(`/songs/${saved.id}`);
      else navigate(`/songs/${saved.id}/edit`, { replace: true });
    } catch {
      setSaveError(t('saveError'));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSong = async () => {
    if (!id) return;
    try {
      await deleteSong(id);
      navigate('/songs');
    } catch {
      setDeleteDialogOpen(false);
      setDeleteError(t('deleteError'));
    }
  };

  const handleDeleteFile = async (fileId: string) => {
    setFileError(null);
    try {
      await deleteFile(fileId);
      setFiles((prev) => prev.filter((file) => file.id !== fileId));
    } catch {
      setFileError(t('fileDeleteError'));
    }
  };

  const chooseReplacement = (file: SongFile) => {
    setReplaceTarget(file);
    setFileError(null);
    setFileStatus('');
    replaceInput.current?.click();
  };

  const handleReplaceFile = async (chosen: File | undefined) => {
    if (replaceInput.current) replaceInput.current.value = '';
    if (!replaceTarget || !chosen) return;
    try {
      const updated = await replaceFile(replaceTarget.id, chosen);
      setFiles((prev) => prev.map((file) => (file.id === updated.id ? updated : file)));
      setFileStatus(t('fileReplaced', { name: fileTitle(updated.filename) }));
    } catch {
      setFileError(t('fileReplaceError'));
    }
  };

  return (
    <Page width="narrow" title={isEdit ? t('title') : t('newTitle')} backTo="/songs">
      {loadError && <ErrorMessage message={loadError} />}
      {saveError && <ErrorMessage message={saveError} />}
      {deleteError && <ErrorMessage message={deleteError} />}

      <form onSubmit={(e) => e.preventDefault()} noValidate>
        <Section title={t('sections.basics')}>
          <Card>
            <Field
              id="song-title"
              label={t('fieldTitle')}
              value={form.title}
              onChange={(e) => update('title', e.target.value)}
              error={titleError}
            />
            <Field
              id="song-composer"
              label={t('fieldComposer')}
              value={form.composer}
              onChange={(e) => update('composer', e.target.value)}
            />
            <Field
              id="song-arranger"
              label={t('fieldArranger')}
              value={form.arranger}
              onChange={(e) => update('arranger', e.target.value)}
            />
            <Field
              id="song-language"
              label={t('fieldLanguage')}
              value={form.language}
              onChange={(e) => update('language', e.target.value)}
            />
            <Field
              id="song-status"
              label={t('fieldStatus')}
              as="select"
              value={form.status}
              onChange={(e) => update('status', e.target.value as SongStatus)}
            >
              <option value="active">{t('statusActive')}</option>
              <option value="upcoming">{t('statusUpcoming')}</option>
              <option value="archive">{t('statusArchive')}</option>
            </Field>
          </Card>
        </Section>

        <Section title={t('sections.text')}>
          <Card>
            <Field
              id="song-notes"
              label={t('fieldRemarks')}
              as="textarea"
              value={form.notes}
              onChange={(e) => update('notes', e.target.value)}
            />
            <div className={styles.actions}>
              <Button variant="primary" busy={saving} onClick={() => void handleSave()}>
                {t('save')}
              </Button>
            </div>
          </Card>
        </Section>

        {isEdit && (
          <Section title={t('fieldLyrics')}>
            <List>
              <ListItem
                to={`/songs/${id}/lyrics/edit`}
                title={t('lyricsEdit')}
                subtitle={firstLine(lyrics) ?? t('lyricsEmpty')}
              />
            </List>
          </Section>
        )}

        {isEdit && (
          <Section title={t('filesTitle')}>
            <Card>
              {files.length === 0 ? (
                <EmptyState text={t('filesEmpty')} />
              ) : (
                <div className={styles.fileList}>
                  {files.map((file) => (
                    <div key={file.id} className={styles.fileRow}>
                      <span className={styles.fileName}>{fileTitle(file.filename)}</span>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => chooseReplacement(file)}
                        aria-label={t('replaceFileLabel', { name: fileTitle(file.filename) })}
                      >
                        {t('replaceFile')}
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setFileDeleteId(file.id)}>
                        {t('deleteFile')}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
              <input
                ref={replaceInput}
                type="file"
                hidden
                accept={replaceTarget?.mime}
                aria-label={t('replaceFile')}
                onChange={(e) => void handleReplaceFile(e.target.files?.[0])}
              />
              <p className={styles.hint} role="status">
                {fileStatus || (files.length > 0 ? t('replaceHint') : '')}
              </p>
              {fileError && <ErrorMessage message={fileError} />}
              <hr className={styles.divider} />
              <FileUpload
                songId={id!}
                onUploaded={(uploaded: SongFile) => setFiles((prev) => [...prev, uploaded])}
              />
            </Card>
          </Section>
        )}

        {!isEdit && (
          <Section title={t('filesTitle')}>
            <Card>
              <EmptyState text={t('filesAfterSave')} />
            </Card>
          </Section>
        )}

        {isEdit && (
          <Card className={styles.deleteArea}>
            <Button variant="danger" onClick={() => setDeleteDialogOpen(true)}>
              {t('delete')}
            </Button>
          </Card>
        )}
      </form>

      {isEdit && deleteDialogOpen && (
        <Dialog open={true} onClose={() => setDeleteDialogOpen(false)} title={t('deleteTitle')}>
          <p>{t('deleteText')}</p>
          <div className={styles.dialogActions}>
            <Button variant="secondary" onClick={() => setDeleteDialogOpen(false)}>
              {t('cancel')}
            </Button>
            <Button variant="danger" onClick={() => void handleDeleteSong()}>
              {t('confirmDelete')}
            </Button>
          </div>
        </Dialog>
      )}

      {fileDeleteId && (
        <Dialog open={true} onClose={() => setFileDeleteId(null)} title={t('deleteFileTitle')}>
          <p>{t('deleteFileText')}</p>
          <div className={styles.dialogActions}>
            <Button variant="secondary" onClick={() => setFileDeleteId(null)}>
              {t('cancel')}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                const fileId = fileDeleteId;
                setFileDeleteId(null);
                void handleDeleteFile(fileId);
              }}
            >
              {t('confirmDelete')}
            </Button>
          </div>
        </Dialog>
      )}
    </Page>
  );
}
