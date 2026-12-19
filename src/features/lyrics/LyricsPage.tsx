import { useState, useEffect, type CSSProperties } from 'react';
import { Link, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../lib/auth';
import { useVoiceParts, type VoicePartsApi } from '../../lib/voiceParts';
import type { VoicePartDef } from '../../types/db';
import { Page, Button, Spinner, ErrorMessage } from '../../components';
import { getLyrics, type LyricsSong } from './api';
import { renderMarkdown, voiceTagTokens } from './markdown';
import styles from './LyricsPage.module.css';

const HIGHLIGHT_KEY = 'lyrics-highlight-voice';

/** The choir's parts that the lyrics use, in the choir's order. */
function partsInLyrics(lyrics: string, voiceParts: VoicePartsApi): VoicePartDef[] {
  const used = new Set<string>();
  for (const tokens of voiceTagTokens(lyrics)) {
    voiceParts.resolveTag(tokens)?.codes.forEach((code) => used.add(code));
  }
  return voiceParts.parts.filter((p) => used.has(p.code));
}

export default function LyricsPage() {
  const { id } = useParams<{ id: string }>();
  const songId = id ?? '';
  const { t } = useTranslation('lyrics');

  const [song, setSong] = useState<LyricsSong | null>(null);
  const { profile, isEditor } = useAuth();
  const voiceParts = useVoiceParts();
  const myVoice = profile?.voice_part ?? null;
  const [highlightMine, setHighlightMine] = useState(() => localStorage.getItem(HIGHLIGHT_KEY) === 'on');
  const [loadError, setLoadError] = useState(false);
  const [fontSize, setFontSize] = useState(18);

  useEffect(() => {
    const saved = localStorage.getItem('lyrics-font-size');
    if (saved) {
      const size = parseInt(saved, 10);
      if (!isNaN(size) && size >= 14 && size <= 32) {
        setFontSize(size);
      }
    }
  }, []);

  useEffect(() => {
    getLyrics(songId)
      .then(setSong)
      .catch(() => setLoadError(true));
  }, [songId]);

  function updateFontSize(newSize: number) {
    const clamped = Math.max(14, Math.min(32, newSize));
    setFontSize(clamped);
    try {
      localStorage.setItem('lyrics-font-size', String(clamped));
    } catch {
      // ignore localStorage errors
    }
  }

  function toggleHighlight() {
    setHighlightMine(!highlightMine);
    try {
      localStorage.setItem(HIGHLIGHT_KEY, highlightMine ? 'off' : 'on');
    } catch {
      // the choice then lasts until the page is left
    }
  }

  if (loadError) {
    return (
      <Page title={t('title')} backTo={`/songs/${songId}`}>
        <ErrorMessage message={t('loadError')} />
      </Page>
    );
  }

  if (!song) {
    return (
      <Page title={t('title')} backTo={`/songs/${songId}`}>
        <Spinner />
      </Page>
    );
  }

  const legendParts = song.lyrics ? partsInLyrics(song.lyrics, voiceParts) : [];

  return (
    <Page
      title={song.title || t('title')}
      backTo={`/songs/${songId}`}
      width="narrow"
      actions={isEditor ? <Link to={`/songs/${songId}/lyrics/edit`}>{t('common:actions.edit')}</Link> : undefined}
    >
      <div className={styles.toolbar}>
        <Button variant="ghost" size="sm" onClick={() => updateFontSize(fontSize - 2)} aria-label={t('fontSmaller')}>
          A-
        </Button>
        <Button variant="ghost" size="sm" onClick={() => updateFontSize(fontSize + 2)} aria-label={t('fontLarger')}>
          A+
        </Button>
        {myVoice && song.lyrics?.includes(']{') && (
          <Button
            variant={highlightMine ? 'secondary' : 'ghost'}
            size="sm"
            aria-pressed={highlightMine}
            onClick={toggleHighlight}
          >
            {t('highlightMine')}
          </Button>
        )}
      </div>
      {legendParts.length > 0 && (
        <ul className={styles.legend} aria-label={t('legend')}>
          {legendParts.map((p) => (
            <li key={p.code} className={styles.legendItem}>
              <span
                className={styles.swatch}
                aria-hidden="true"
                style={{ '--swatch': `var(--voice-${voiceParts.color(p.code)})` } as CSSProperties}
              />
              {voiceParts.label(p.code)}
            </li>
          ))}
        </ul>
      )}
      {song.lyrics ? (
        <article className={`${styles.lyrics} ${styles[`size${fontSize}`]}`}>
          {renderMarkdown(song.lyrics, {
            resolve: voiceParts.resolveTag,
            highlight: highlightMine ? myVoice : null,
          })}
        </article>
      ) : (
        <p className={styles.hint}>{t('noLyrics')}</p>
      )}
    </Page>
  );
}
