import { useCallback, useEffect, useRef, useState } from 'react';

type Sentinel = { release: () => Promise<void>; addEventListener: (type: 'release', fn: () => void) => void };
type WakeLockApi = { request: (type: 'screen') => Promise<Sentinel> };

function api(): WakeLockApi | null {
  return (navigator as Navigator & { wakeLock?: WakeLockApi }).wakeLock ?? null;
}

/**
 * Keeps the screen on while `on` is true, for reading a programme on stage. The browser
 * drops the lock when the tab is hidden, so it is asked for again when the tab returns.
 */
export function useWakeLock() {
  const supported = api() !== null;
  const [on, setOn] = useState(false);
  const sentinel = useRef<Sentinel | null>(null);

  const acquire = useCallback(async () => {
    const wl = api();
    if (!wl) return;
    try {
      const s = await wl.request('screen');
      sentinel.current = s;
      s.addEventListener('release', () => {
        if (sentinel.current === s) sentinel.current = null;
      });
    } catch {
      // Refused (battery saver, no user gesture): leave the switch on and try again on return.
    }
  }, []);

  useEffect(() => {
    if (!on) return;
    void acquire();
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !sentinel.current) void acquire();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      void sentinel.current?.release();
      sentinel.current = null;
    };
  }, [on, acquire]);

  return { supported, on, setOn };
}
