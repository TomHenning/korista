import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { getSong } from './api';
import { getFileLink } from '../../lib/files';
import { fileTitle } from '../../lib/fileTitle';
import { useAuth } from '../../lib/auth';
import {
  Page,
  Section,
  Card,
  List,
  ListItem,
  Button,
  Spinner,
  EmptyState,
  ErrorMessage,
} from '../../components';
import { AudioList } from '../audio/AudioList';
import type { SongFile } from '../../types/db';
import styles from './SongPage.module.css';

const collator = new Intl.Collator('nb');

export default function SongPage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useTranslation('songs');
  const { isEditor, profile } = useAuth();

  const [songData, setSongData] = useState<Awaited<ReturnType<typeof getSong>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;

    let cancelled = false;
    setLoading(true);
    setError(null);

    getSong(id)
      .then((data) => {
        if (!cancelled) {
          setSongData(data);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err.message);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  const handleRetry = () => {
    if (!id) return;
    setError(null);
    setLoading(true);
    getSong(id)
      .then((data) => {
        setSongData(data);
        setLoading(false);
      })
      .catch((err) => {
        setError(err.message);
        setLoading(false);
      });
  };

  if (loading) {
    return (
      <Page title={t('title')}>
        <Spinner />
      </Page>
    );
  }

  if (error) {
    return (
      <Page title={t('title')}>
        <ErrorMessage message={error} onRetry={handleRetry} />
      </Page>
    );
  }

  if (!songData) {
    return (
      <Page title={t('title')}>
        <Card>
          <EmptyState text={t('notFound')} />
        </Card>
      </Page>
    );
  }

  const { song, files } = songData;
  // Scores and lyrics files side by side, by name; PDFs of both open in the score viewer.
  const sheets = files
    .filter((f) => f.kind === 'score' || f.kind === 'lyrics')
    .sort((a, b) => collator.compare(fileTitle(a.filename), fileTitle(b.filename)));
  const audio = files.filter((f) => f.kind === 'audio');
  const hasLyricsText = Boolean(song.lyrics && song.lyrics.trim() !== '');
  const other = files.filter((f) => f.kind === 'other');

  const handleDownload = async (file: SongFile) => {
    try {
      const url = await getFileLink(file.id);
      window.open(url, '_blank', 'noopener');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    }
  };

  const voicePart = profile?.voice_part ?? null;

  const metaParts = [song.composer, song.arranger, song.language].filter(Boolean);

  return (
    <Page
      title={song.title}
      backTo="/songs"
      actions={isEditor ? <Link to={`/songs/${song.id}/edit`}>{t('edit')}</Link> : undefined}
    >
      {metaParts.length > 0 && <p className={styles.meta}>{metaParts.join(' · ')}</p>}

      <Section title={t('sections.sheets')}>
        {!hasLyricsText && sheets.length === 0 ? (
          <Card>
            <EmptyState text={t('noSheets')} />
          </Card>
        ) : (
          <List>
            {hasLyricsText && (
              <ListItem to={`/songs/${song.id}/lyrics`} title={t('openLyrics')} subtitle={t('fileKind.text')} />
            )}
            {sheets.map((file) => {
              const subtitle = t(file.kind === 'score' ? 'fileKind.score' : 'fileKind.lyrics');
              return file.mime === 'application/pdf' ? (
                <ListItem
                  key={file.id}
                  to={`/songs/${song.id}/scores/${file.id}`}
                  title={fileTitle(file.filename)}
                  subtitle={subtitle}
                />
              ) : (
                <ListItem
                  key={file.id}
                  title={fileTitle(file.filename)}
                  subtitle={subtitle}
                  end={
                    <Button variant="ghost" size="sm" onClick={() => handleDownload(file)}>
                      {t('open')}
                    </Button>
                  }
                />
              );
            })}
          </List>
        )}
      </Section>

      <Section title={t('sections.audio')}>
        <div data-audio-section>
          {audio.length === 0 ? (
            <Card>
              <EmptyState text={t('noAudio')} />
            </Card>
          ) : (
            <AudioList files={audio} myVoicePart={voicePart} />
          )}
        </div>
      </Section>

      <Section title={t('sections.other')}>
        {other.length === 0 ? (
          <Card>
            <EmptyState text={t('noOther')} />
          </Card>
        ) : (
          <List>
            {other.map((file) => (
              <ListItem
                key={file.id}
                title={fileTitle(file.filename)}
                end={
                  <Button variant="ghost" size="sm" onClick={() => handleDownload(file)}>
                    {t('download')}
                  </Button>
                }
              />
            ))}
          </List>
        )}
      </Section>

      {song.notes && (
        <Section title={t('remarks')}>
          <Card>
            <p className={styles.remarksText}>{song.notes}</p>
          </Card>
        </Section>
      )}
    </Page>
  );
}
