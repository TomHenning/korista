import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  ReactNode,
} from 'react';
import { unreadCounts, subscribeToAllMessages } from './api';

type UnreadState = {
  counts: Record<string, number>;
  total: number;
  refresh: () => void;
};

const UnreadContext = createContext<UnreadState>({ counts: {}, total: 0, refresh: () => {} });

function hasBadgeApi(n: Navigator): n is Navigator & { setAppBadge: (count: number) => Promise<void>; clearAppBadge: () => Promise<void> } {
  return 'setAppBadge' in n && 'clearAppBadge' in n;
}

export function UnreadProvider({ children }: { children: ReactNode }) {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [total, setTotal] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const newCounts = await unreadCounts();
      setCounts(newCounts);
      const newTotal = Object.values(newCounts).reduce((sum, v) => sum + v, 0);
      setTotal(newTotal);
    } catch {
      // Silently ignore errors
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    const unsubscribe = subscribeToAllMessages(refresh);
    return unsubscribe;
  }, [refresh]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        refresh();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [refresh]);

  useEffect(() => {
    if (total > 0 && hasBadgeApi(navigator)) {
      navigator.setAppBadge(total).catch(() => {});
    } else if (total === 0 && hasBadgeApi(navigator)) {
      navigator.clearAppBadge().catch(() => {});
    }
  }, [total]);

  const value = useMemo(() => ({ counts, total, refresh }), [counts, total, refresh]);

  return <UnreadContext.Provider value={value}>{children}</UnreadContext.Provider>;
}

export function useUnread(): UnreadState {
  return useContext(UnreadContext);
}
