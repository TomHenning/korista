import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import { Page, Field, Button, ErrorMessage, Spinner } from '../../components';
import { getSongForEdit, saveLyrics } from './editApi';
import { VoiceTagBar } from './VoiceTagBar';
import styles from './LyricsEditPage.module.css';

/** The lyrics on a page of their own, with room for long songs and the voice tags. */
export default function LyricsEditPage() {
  const { t } = useTranslation('songEdit');
  const { id = '' } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const textarea = useRef<HTMLTextAreaElement>(null);

  const [title, setTitle] = useState<string | null>(null);
  const [lyrics, setLyrics] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getSongForEdit(id)
      .then((song) => {
        if (cancelled) return;
        setTitle(song.title);
        setLyrics(song.lyrics ?? '');
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const handleSave = async () => {
    setSaveError(false);
    setSaving(true);
    try {
      await saveLyrics(id, lyrics.trim() === '' ? null : lyrics.trim());
      navigate(`/songs/${id}/lyrics`);
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  };

  const backTo = `/songs/${id}/lyrics`;

  if (loadError) {
    return (
      <Page title={t('lyricsTitle')} backTo={backTo}>
        <ErrorMessage message={t('loadError')} />
      </Page>
    );
  }

  if (title === null) {
    return (
      <Page title={t('lyricsTitle')} backTo={backTo}>
        <Spinner />
      </Page>
    );
  }

  return (
    <Page title={t('lyricsTitle')} backTo={backTo}>
      <p className={styles.song}>{title}</p>
      {saveError && <ErrorMessage message={t('saveError')} />}
      <VoiceTagBar textarea={textarea} value={lyrics} onChange={setLyrics} />
      <Field
        id="song-lyrics"
        label={t('fieldLyrics')}
        as="textarea"
        ref={textarea}
        className={styles.text}
        value={lyrics}
        onChange={(e) => setLyrics(e.target.value)}
      />
      <p id="song-lyrics-hint" className={styles.hint}>
        {t('lyricsHint')}
      </p>
      <div className={styles.actions}>
        <Button variant="ghost" onClick={() => navigate(backTo)}>
          {t('cancel')}
        </Button>
        <Button variant="primary" busy={saving} onClick={() => void handleSave()}>
          {t('save')}
        </Button>
      </div>
    </Page>
  );
}
