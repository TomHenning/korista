import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Icon } from '../../components';
import { useAudio, type AudioTrackMeta, MIN_RATE, MAX_RATE, RATE_STEP } from './useAudio';
import styles from './AudioPlayer.module.css';

function formatTime(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function buildRateOptions(): number[] {
  const options: number[] = [];
  const steps = Math.round((MAX_RATE - MIN_RATE) / RATE_STEP);
  for (let i = 0; i <= steps; i++) {
    const value = Math.round((MIN_RATE + i * RATE_STEP) * 10) / 10;
    options.push(value);
  }
  return options;
}

const ICONS = {
  play: <Icon><path d="M7 4v16l13-8Z" fill="currentColor" /></Icon>,
  pause: <Icon><path d="M8 4v16M16 4v16" strokeWidth="3" /></Icon>,
  back10: (
    <Icon>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" />
      <text x="12.5" y="15.5" fontSize="8" fontWeight="700" textAnchor="middle" fill="currentColor" stroke="none">10</text>
    </Icon>
  ),
  forward10: (
    <Icon>
      <path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" />
      <text x="11.5" y="15.5" fontSize="8" fontWeight="700" textAnchor="middle" fill="currentColor" stroke="none">10</text>
    </Icon>
  ),
  loop: <Icon><path d="m17 2 4 4-4 4" /><path d="M3 11v-1a4 4 0 0 1 4-4h14" /><path d="m7 22-4-4 4-4" /><path d="M21 13v1a4 4 0 0 1-4 4H3" /></Icon>,
  loopA: (
    <Icon>
      <path d="M8 4H4v16h4" />
      <text x="14.5" y="16.5" fontSize="12" fontWeight="700" textAnchor="middle" fill="currentColor" stroke="none">A</text>
    </Icon>
  ),
  loopB: (
    <Icon>
      <path d="M16 4h4v16h-4" />
      <text x="9.5" y="16.5" fontSize="12" fontWeight="700" textAnchor="middle" fill="currentColor" stroke="none">B</text>
    </Icon>
  ),
  clear: <Icon><path d="M18 6 6 18M6 6l12 12" /></Icon>,
};

// The A-B range as percentages of the track, drawn on the position slider. With only A set, a thin mark.
function loopRange(a: number | null, b: number | null, duration: number): CSSProperties {
  if (a === null || duration <= 0) return {};
  const start = (a / duration) * 100;
  const end = b === null ? start + 1 : (b / duration) * 100;
  return { '--loop-start': `${start}%`, '--loop-end': `${end}%` } as CSSProperties;
}

export function AudioPlayer({
  fileId,
  meta,
}: {
  fileId: string;
  meta: AudioTrackMeta;
}) {
  const { t } = useTranslation('audio');
  const { state, playFile, pause, seek, skip, setRate, setLoopA, setLoopB, clearLoop } = useAudio();

  const isActive = state.fileId === fileId;
  const currentTime = isActive ? state.currentTime : 0;
  const duration = isActive ? state.duration : 0;
  const playing = isActive && state.playing;
  const rate = isActive ? state.rate : 1;
  const loopA = isActive ? state.loopA : null;
  const loopB = isActive ? state.loopB : null;
  const error = isActive && state.error;

  return (
    <section aria-label={t('player')} className={styles.player}>
      <div className={styles.controlsRow}>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => skip(-10)}
          aria-label={t('back10')}
          className={styles.iconButton}
        >
          {ICONS.back10}
        </Button>
        <Button
          variant={playing ? 'secondary' : 'primary'}
          onClick={() => (playing ? pause() : playFile(fileId, meta))}
          aria-label={playing ? t('pause') : t('play')}
          className={styles.playButton}
        >
          {playing ? ICONS.pause : ICONS.play}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => skip(10)}
          aria-label={t('forward10')}
          className={styles.iconButton}
        >
          {ICONS.forward10}
        </Button>
      </div>

      <div className={styles.seekRow}>
        <label htmlFor={`audio-seek-${fileId}`} className={styles.visuallyHidden}>
          {t('position')}
        </label>
        <input
          id={`audio-seek-${fileId}`}
          type="range"
          min="0"
          max={duration || 0}
          step="0.1"
          value={currentTime}
          onChange={(e) => seek(Number(e.target.value))}
          className={styles.seekInput}
          style={loopRange(loopA, loopB, duration)}
          aria-label={t('position')}
        />
        <span className={styles.timeDisplay} aria-live="polite">
          {formatTime(currentTime)} / {formatTime(duration)}
        </span>
      </div>

      <div className={styles.speedRow}>
        <label htmlFor={`audio-speed-${fileId}`} className={styles.speedLabel}>
          {t('speed')}
        </label>
        <select
          id={`audio-speed-${fileId}`}
          value={rate}
          onChange={(e) => setRate(Number(e.target.value))}
          className={styles.speedSelect}
          aria-label={t('speed')}
        >
          {buildRateOptions().map((r) => (
            <option key={r} value={r}>
              {r.toFixed(1)}x
            </option>
          ))}
        </select>
      </div>

      <div role="group" aria-label={t('loop')} className={styles.loopRow}>
        <span className={styles.loopIcon}>{ICONS.loop}</span>
        <Button
          variant="secondary"
          size="sm"
          onClick={setLoopA}
          aria-label={t('setA')}
          className={`${styles.iconButton} ${loopA !== null ? styles.markerSet : ''}`}
        >
          {ICONS.loopA}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={setLoopB}
          disabled={loopA === null}
          aria-label={t('setB')}
          className={`${styles.iconButton} ${loopB !== null ? styles.markerSet : ''}`}
        >
          {ICONS.loopB}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={clearLoop}
          disabled={loopA === null}
          aria-label={t('clearLoop')}
          className={styles.iconButton}
        >
          {ICONS.clear}
        </Button>
        <span className={styles.loopStatus} aria-live="polite">
          {loopA === null
            ? t('loopHint')
            : loopB === null
              ? t('loopFrom', { a: formatTime(loopA) })
              : t('loopStatus', { a: formatTime(loopA), b: formatTime(loopB) })}
        </span>
      </div>

      {error && (
        <p role="alert" className={styles.error}>
          {t('loadError')}
        </p>
      )}
    </section>
  );
}
