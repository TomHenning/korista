import { useSyncExternalStore } from 'react';

export function isIos(): boolean {
  return /iPhone|iPad|iPod/.test(navigator.userAgent);
}

// iOS 16.4+ reports display-mode: standalone; older iOS only sets navigator.standalone.
export function isStandalone(): boolean {
  return (
    (typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches) ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export type BeforeInstallPromptEvent = Event & {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

let installEvent: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
let listenersInstalled = false;

function notify(): void {
  listeners.forEach((listener) => listener());
}

// The browser fires beforeinstallprompt once, early; keep it until a page can use it.
export function listenForInstallPrompt(): void {
  if (listenersInstalled) {
    return;
  }
  listenersInstalled = true;

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installEvent = event as BeforeInstallPromptEvent;
    notify();
  });

  window.addEventListener('appinstalled', () => {
    installEvent = null;
    notify();
  });
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

function getSnapshot(): BeforeInstallPromptEvent | null {
  return installEvent;
}

export function useInstallPrompt(): { canPrompt: boolean; prompt: () => Promise<void> } {
  const event = useSyncExternalStore(subscribe, getSnapshot);

  const prompt = async (): Promise<void> => {
    if (!installEvent) {
      return;
    }
    // The event can only be used once.
    const used = installEvent;
    installEvent = null;
    notify();
    await used.prompt();
    await used.userChoice;
  };

  return { canPrompt: event !== null, prompt };
}
