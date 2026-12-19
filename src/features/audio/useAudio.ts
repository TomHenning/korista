import { useSyncExternalStore } from 'react';
import { getFileLink } from '../../lib/files';
import { CHOIR_NAME } from '../../config';

export interface AudioTrackMeta {
  title: string;
  voicePart: string | null;
}

export interface AudioState {
  fileId: string | null;
  playing: boolean;
  currentTime: number;
  duration: number;
  rate: number;
  loopA: number | null;
  loopB: number | null;
  error: boolean;
}

export const MIN_RATE = 0.5;
export const MAX_RATE = 1.5;
export const RATE_STEP = 0.1;

export function clampRate(r: number): number {
  const clamped = Math.max(MIN_RATE, Math.min(MAX_RATE, r));
  return Math.round(clamped * 10) / 10;
}

type Listener = () => void;

let audioElement: HTMLAudioElement | null = null;
let state: AudioState = {
  fileId: null,
  playing: false,
  currentTime: 0,
  duration: 0,
  rate: 1,
  loopA: null,
  loopB: null,
  error: false,
};
const listeners = new Set<Listener>();
let loadRequestId = 0;

function getElement(): HTMLAudioElement {
  if (!audioElement) {
    audioElement = new Audio();
    audioElement.preload = 'metadata';

    audioElement.addEventListener('timeupdate', () => {
      if (!audioElement) return;
      updateState({
        currentTime: audioElement.currentTime,
        duration: audioElement.duration || 0,
      });

      if (
        state.loopA !== null &&
        state.loopB !== null &&
        audioElement.currentTime >= state.loopB
      ) {
        audioElement.currentTime = state.loopA;
      }
    });

    audioElement.addEventListener('durationchange', () => {
      if (!audioElement) return;
      updateState({ duration: audioElement.duration || 0 });
    });

    audioElement.addEventListener('play', () => {
      updateState({ playing: true });
    });

    audioElement.addEventListener('pause', () => {
      updateState({ playing: false });
    });

    audioElement.addEventListener('ended', () => {
      updateState({ playing: false, currentTime: 0 });
    });

    audioElement.addEventListener('error', () => {
      updateState({ error: true, playing: false });
    });

    audioElement.addEventListener('loadedmetadata', () => {
      if (!audioElement) return;
      updateState({ duration: audioElement.duration || 0 });
    });
  }
  return audioElement;
}

function updateState(partial: Partial<AudioState>): void {
  state = { ...state, ...partial };
  listeners.forEach((l) => l());
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): AudioState {
  return state;
}

function setupMediaSession(meta: AudioTrackMeta): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  if (typeof MediaMetadata === 'undefined') return;

  try {
    const voicePartLabel = meta.voicePart ?? 'Alle';
    navigator.mediaSession.metadata = new MediaMetadata({
      title: meta.title,
      artist: CHOIR_NAME,
      album: voicePartLabel,
    });

    navigator.mediaSession.setActionHandler('play', () => {
      getElement().play().catch(() => updateState({ error: true }));
    });
    navigator.mediaSession.setActionHandler('pause', () => {
      getElement().pause();
    });
    navigator.mediaSession.setActionHandler('seekbackward', () => {
      const el = getElement();
      el.currentTime = Math.max(0, el.currentTime - 10);
    });
    navigator.mediaSession.setActionHandler('seekforward', () => {
      const el = getElement();
      el.currentTime = Math.min(el.duration || el.currentTime, el.currentTime + 10);
    });
  } catch {
    // Some browsers throw if media session is not supported in this context
  }
}

export function useAudio() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  async function load(fileId: string, meta: AudioTrackMeta): Promise<void> {
    const requestId = ++loadRequestId;
    updateState({ fileId, error: false, loopA: null, loopB: null });

    try {
      const url = await getFileLink(fileId);
      if (requestId !== loadRequestId) return;

      const el = getElement();
      el.src = url;
      el.playbackRate = state.rate;
      setupMediaSession(meta);
    } catch {
      if (requestId !== loadRequestId) return;
      updateState({ error: true });
    }
  }

  async function playFile(fileId: string, meta: AudioTrackMeta): Promise<void> {
    if (state.fileId === fileId) {
      play();
      return;
    }
    await load(fileId, meta);
    play();
  }

  function play(): void {
    const el = getElement();
    el.play().catch(() => updateState({ error: true }));
  }

  function pause(): void {
    getElement().pause();
  }

  function toggle(): void {
    if (state.playing) pause();
    else play();
  }

  function seek(seconds: number): void {
    const el = getElement();
    const clamped = Math.max(0, Math.min(state.duration || seconds, seconds));
    el.currentTime = clamped;
  }

  function skip(delta: number): void {
    seek(state.currentTime + delta);
  }

  function setRate(rate: number): void {
    const r = clampRate(rate);
    const el = getElement();
    el.playbackRate = r;
    updateState({ rate: r });
  }

  function setLoopA(): void {
    const current = state.currentTime;
    let newLoopB = state.loopB;
    if (newLoopB !== null && newLoopB <= current) {
      newLoopB = null;
    }
    updateState({ loopA: current, loopB: newLoopB });
  }

  function setLoopB(): void {
    const current = state.currentTime;
    if (state.loopA !== null && current > state.loopA) {
      updateState({ loopB: current });
    }
  }

  function clearLoop(): void {
    updateState({ loopA: null, loopB: null });
  }

  return {
    state: snapshot,
    load,
    playFile,
    play,
    pause,
    toggle,
    seek,
    skip,
    setRate,
    setLoopA,
    setLoopB,
    clearLoop,
  };
}
