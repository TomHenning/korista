import { render, screen, waitFor, act, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AudioList, sortAudioFiles } from './AudioList';
import { AudioPlayer } from './AudioPlayer';
import type { AudioTrackMeta } from './useAudio';
import { getFileLink } from '../../lib/files';
import type { SongFile } from '../../types/db';
import { CHOIR_NAME } from '../../config';

type User = ReturnType<typeof userEvent.setup>;

const { FILE_URL } = vi.hoisted(() => ({ FILE_URL: 'https://files.test/track.mp3' }));

vi.mock('../../lib/files', () => ({
  getFileLink: vi.fn(),
}));

// Fake HTMLAudioElement. jsdom does not implement media playback, so the hook's
// singleton element is replaced by this object (created lazily on first use).
interface FakeAudio {
  src: string;
  preload: string;
  playbackRate: number;
  currentTime: number;
  duration: number;
  play: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
  addEventListener: (type: string, handler: () => void) => void;
  fire: (type: string) => void;
}

function createFakeAudio(): FakeAudio {
  const listeners: Record<string, Array<() => void>> = {};
  return {
    src: '',
    preload: '',
    playbackRate: 1,
    currentTime: 0,
    duration: 120,
    play: vi.fn(() => Promise.resolve()),
    pause: vi.fn(),
    addEventListener(type, handler) {
      (listeners[type] ??= []).push(handler);
    },
    fire(type) {
      (listeners[type] ?? []).forEach((h) => h());
    },
  };
}

let lastAudio: FakeAudio | null = null;

globalThis.Audio = function FakeAudioConstructor() {
  lastAudio = createFakeAudio();
  return lastAudio;
} as unknown as typeof Audio;

function current(): FakeAudio {
  if (!lastAudio) throw new Error('Audio element not created yet');
  return lastAudio;
}

// Simulates a media event; state updates are wrapped in act
function emit(type: string, patch: { currentTime?: number; duration?: number } = {}): void {
  const el = current();
  act(() => {
    Object.assign(el, patch);
    el.fire(type);
  });
}

interface MediaInit {
  title: string;
  artist: string;
  album: string;
}

const metadataInits: MediaInit[] = [];

class FakeMediaMetadata {
  constructor(init: MediaInit) {
    metadataInits.push(init);
  }
}

let setActionHandler = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getFileLink).mockResolvedValue(FILE_URL);
  metadataInits.length = 0;
  setActionHandler = vi.fn();
  Object.defineProperty(navigator, 'mediaSession', {
    value: { metadata: null, setActionHandler },
    configurable: true,
    writable: true,
  });
  vi.stubGlobal('MediaMetadata', FakeMediaMetadata);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (navigator as unknown as { mediaSession?: unknown }).mediaSession;
});

const TRACK_META: AudioTrackMeta = { title: 'Test Track.mp3', voicePart: 'T1' };

function makeFile(id: string, voicePart: SongFile['voice_part']): SongFile {
  return {
    id,
    created_at: '2024-01-01',
    song_id: 's1',
    kind: 'audio',
    voice_part: voicePart,
    r2_key: `k-${id}`,
    filename: `${id}.mp3`,
    mime: 'audio/mpeg',
    size_bytes: 1000000,
    uploaded_by: 'u1',
  };
}

const mockFiles: SongFile[] = [
  { ...makeFile('1', 'T1'), filename: 'T1 track.mp3' },
  { ...makeFile('2', null), filename: 'Alle track.mp3' },
  { ...makeFile('3', 'B1'), filename: 'B1 track.mp3' },
  { ...makeFile('4', 'T2'), filename: 'T2 track.mp3' },
];

// Renders a player and clicks play; does not wait for the load to finish
async function startPlayback(user: User, fileId: string, meta: AudioTrackMeta = TRACK_META) {
  render(<AudioPlayer fileId={fileId} meta={meta} />);
  await user.click(screen.getByRole('button', { name: 'Spill' }));
}

// Like startPlayback, then waits until the fake element has the signed URL
async function loadTrack(user: User, fileId: string) {
  await startPlayback(user, fileId);
  await waitFor(() => expect(lastAudio?.src).toBe(FILE_URL));
}

describe('sortAudioFiles', () => {
  it('puts own voice part first, then Alle, then the rest in original order', () => {
    const files = [
      makeFile('b1', 'B1'),
      makeFile('a', null),
      makeFile('t1', 'T1'),
      makeFile('t2', 'T2'),
      makeFile('c', null),
    ];
    const result = sortAudioFiles(files, 'T1');
    expect(result.map((f) => f.id)).toEqual(['t1', 'a', 'c', 'b1', 't2']);
  });

  it('puts Alle files first when the user has no voice part', () => {
    const files = [
      makeFile('b1', 'B1'),
      makeFile('a', null),
      makeFile('t1', 'T1'),
      makeFile('t2', 'T2'),
      makeFile('c', null),
    ];
    const result = sortAudioFiles(files, null);
    expect(result.map((f) => f.id)).toEqual(['a', 'c', 'b1', 't1', 't2']);
  });

  it('does not mutate the input array', () => {
    const files = [makeFile('b1', 'B1'), makeFile('a', null), makeFile('t1', 'T1')];
    const before = files.map((f) => f.id);
    sortAudioFiles(files, 'T1');
    expect(files.map((f) => f.id)).toEqual(before);
  });
});

describe('AudioList', () => {
  it('renders nothing when there are no files', () => {
    const { container } = render(<AudioList files={[]} myVoicePart="T1" />);
    expect(container.firstChild).toBeNull();
  });

  it('renders the files with their voice part labels', () => {
    render(<AudioList files={mockFiles} myVoicePart="T1" />);
    expect(screen.getByText('T1 track')).toBeInTheDocument();
    expect(screen.getByText('Alle track')).toBeInTheDocument();
    expect(screen.getByText('1. tenor')).toBeInTheDocument();
    expect(screen.getByText('Alle')).toBeInTheDocument();
  });

  it('shows the own voice part first, with Alle as the second row', () => {
    render(<AudioList files={mockFiles} myVoicePart="T2" />);
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('T2 track');
    expect(items[0]).toHaveTextContent('2. tenor');
    expect(items[1]).toHaveTextContent('Alle track');
    expect(items[1]).toHaveTextContent('Alle');
  });

  it('selects the first file by default', () => {
    render(<AudioList files={mockFiles} myVoicePart="T1" />);
    expect(screen.getByRole('button', { name: /T1 track/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('loads the clicked file and starts playback', async () => {
    const user = userEvent.setup();
    render(<AudioList files={mockFiles} myVoicePart="T2" />);
    await user.click(screen.getByRole('button', { name: /Alle track/ }));
    await waitFor(() => expect(getFileLink).toHaveBeenCalledWith('2'));
    await waitFor(() => expect(current().play).toHaveBeenCalled());
  });
});

describe('AudioPlayer controls', () => {
  it('renders play, -10 s and +10 s buttons', () => {
    render(<AudioPlayer fileId="controls-file" meta={TRACK_META} />);
    expect(screen.getByRole('button', { name: 'Spill' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '−10 s' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+10 s' })).toBeInTheDocument();
  });

  it('shows the Pause button while playing', async () => {
    const user = userEvent.setup();
    await loadTrack(user, 'play-file');
    emit('play');
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
  });

  it('pauses when Pause is pressed, and plays on from there', async () => {
    const user = userEvent.setup();
    await loadTrack(user, 'pause-file');
    emit('play');
    const plays = current().play.mock.calls.length;

    await user.click(screen.getByRole('button', { name: 'Pause' }));
    expect(current().pause).toHaveBeenCalledTimes(1);
    expect(current().play).toHaveBeenCalledTimes(plays);

    emit('pause');
    await user.click(screen.getByRole('button', { name: 'Spill' }));
    expect(current().play).toHaveBeenCalledTimes(plays + 1);
  });

  it('shows current time and duration', async () => {
    const user = userEvent.setup();
    await loadTrack(user, 'time-file');
    emit('timeupdate', { currentTime: 0, duration: 120 });
    expect(screen.getByText('0:00 / 2:00')).toBeInTheDocument();
  });

  it('offers speeds from 0.5x to 1.5x', () => {
    render(<AudioPlayer fileId="speed-options-file" meta={TRACK_META} />);
    expect(screen.getByRole('combobox', { name: 'Hastighet' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: '0.5x' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: '1.5x' })).toBeInTheDocument();
  });

  it('sets the element playbackRate when the speed changes', async () => {
    const user = userEvent.setup();
    await loadTrack(user, 'rate-file');
    const speed = screen.getByRole('combobox', { name: 'Hastighet' });
    await user.selectOptions(speed, '1.5');
    expect(current().playbackRate).toBe(1.5);
    await user.selectOptions(speed, '0.5');
    expect(current().playbackRate).toBe(0.5);
  });

  it('renders loop buttons', () => {
    render(<AudioPlayer fileId="loop-buttons-file" meta={TRACK_META} />);
    expect(screen.getByRole('button', { name: 'Sett A' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sett B' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nullstill løkke' })).toBeInTheDocument();
  });

  it('shows the loop range once A and B are set', async () => {
    const user = userEvent.setup();
    await loadTrack(user, 'status-file');
    emit('timeupdate', { currentTime: 10 });
    await user.click(screen.getByRole('button', { name: 'Sett A' }));
    emit('timeupdate', { currentTime: 20 });
    await user.click(screen.getByRole('button', { name: 'Sett B' }));
    expect(screen.getByText('Løkke 0:10–0:20')).toBeInTheDocument();
  });

  it('guides the user through A and B, marks the range on the slider and clears it', async () => {
    const user = userEvent.setup();
    await loadTrack(user, 'guide-file');
    emit('timeupdate', { currentTime: 0, duration: 100 });
    const slider = screen.getByRole('slider', { name: 'Posisjon' });

    expect(screen.getByText('Spill av, og trykk A og B for å gjenta et utdrag')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sett B' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Nullstill løkke' })).toBeDisabled();

    emit('timeupdate', { currentTime: 10 });
    await user.click(screen.getByRole('button', { name: 'Sett A' }));
    expect(screen.getByText('Løkke fra 0:10, trykk B ved slutten')).toBeInTheDocument();
    expect(slider.style.getPropertyValue('--loop-start')).toBe('10%');

    emit('timeupdate', { currentTime: 25 });
    await user.click(screen.getByRole('button', { name: 'Sett B' }));
    expect(slider.style.getPropertyValue('--loop-end')).toBe('25%');

    await user.click(screen.getByRole('button', { name: 'Nullstill løkke' }));
    expect(screen.getByText('Spill av, og trykk A og B for å gjenta et utdrag')).toBeInTheDocument();
    expect(slider.style.getPropertyValue('--loop-start')).toBe('');
  });

  it('shows an alert when the audio element reports an error', async () => {
    const user = userEvent.setup();
    await loadTrack(user, 'error-file');
    emit('error');
    expect(screen.getByRole('alert')).toHaveTextContent('Kunne ikke laste lydfilen');
  });
});

describe('AudioPlayer A-B loop', () => {
  it('jumps back to A when playback passes B', async () => {
    const user = userEvent.setup();
    await loadTrack(user, 'loop-file');
    emit('timeupdate', { currentTime: 10 });
    await user.click(screen.getByRole('button', { name: 'Sett A' }));
    emit('timeupdate', { currentTime: 20 });
    await user.click(screen.getByRole('button', { name: 'Sett B' }));
    emit('timeupdate', { currentTime: 21 });
    expect(current().currentTime).toBe(10);
  });

  it('does not jump while playback is between A and B', async () => {
    const user = userEvent.setup();
    await loadTrack(user, 'noloop-file');
    emit('timeupdate', { currentTime: 10 });
    await user.click(screen.getByRole('button', { name: 'Sett A' }));
    emit('timeupdate', { currentTime: 20 });
    await user.click(screen.getByRole('button', { name: 'Sett B' }));
    emit('timeupdate', { currentTime: 15 });
    expect(current().currentTime).toBe(15);
  });
});

describe('AudioPlayer Media Session', () => {
  it('sets metadata with the filename, artist and voice part code', async () => {
    const user = userEvent.setup();
    await startPlayback(user, 'meta-file', { title: 'My Song.mp3', voicePart: 'T1' });
    // useAudio puts the raw voice part code (not the translated label) into album
    await waitFor(() =>
      expect(metadataInits).toContainEqual({
        title: 'My Song.mp3',
        artist: CHOIR_NAME,
        album: 'T1',
      }),
    );
  });

  it('registers play, pause, seekbackward and seekforward handlers', async () => {
    const user = userEvent.setup();
    await startPlayback(user, 'handlers-file', { title: 'Test.mp3', voicePart: null });
    await waitFor(() => {
      expect(setActionHandler).toHaveBeenCalledWith('play', expect.any(Function));
      expect(setActionHandler).toHaveBeenCalledWith('pause', expect.any(Function));
      expect(setActionHandler).toHaveBeenCalledWith('seekbackward', expect.any(Function));
      expect(setActionHandler).toHaveBeenCalledWith('seekforward', expect.any(Function));
    });
  });

  it('uses Alle as album when the voice part is null', async () => {
    const user = userEvent.setup();
    await startPlayback(user, 'alle-file', { title: 'Test.mp3', voicePart: null });
    await waitFor(() =>
      expect(metadataInits).toContainEqual({
        title: 'Test.mp3',
        artist: CHOIR_NAME,
        album: 'Alle',
      }),
    );
  });
});
