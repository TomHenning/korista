import { useSyncExternalStore } from 'react';

/** Colour theme: follow the device (default), or always light or dark. Stored per device. */
export type ThemePref = 'system' | 'light' | 'dark';

const KEY = 'korista-theme';
const listeners = new Set<() => void>();

function read(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

let current: ThemePref = typeof localStorage === 'undefined' ? 'system' : read();

/** Puts the choice on <html data-theme>, which src/styles/global.css reads. */
export function applyTheme(pref: ThemePref = current, root: HTMLElement = document.documentElement): void {
  if (pref === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', pref);
}

export function getThemePref(): ThemePref {
  return current;
}

export function setThemePref(pref: ThemePref): void {
  current = pref;
  try {
    if (pref === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, pref);
  } catch {
    // Private mode: the choice lasts until the page is closed.
  }
  applyTheme(pref);
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useThemePref(): ThemePref {
  return useSyncExternalStore(subscribe, getThemePref, () => 'system');
}

/** Media query that is true when the dark variant should show, for <picture><source media>. */
export function darkMediaQuery(pref: ThemePref): string {
  if (pref === 'dark') return 'all';
  if (pref === 'light') return 'not all';
  return '(prefers-color-scheme: dark)';
}
