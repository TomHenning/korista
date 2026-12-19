import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { getSupabase } from './supabase';
import { DEFAULT_VOICE_PARTS, VOICE_COLORS, type VoiceColor, type VoicePartDef } from '../types/db';

/**
 * The choir's voice parts (table voice_parts), loaded once inside the app shell.
 * The last list seen is kept on the device so names show at once on the next visit.
 * Without a provider (tests, pages outside the shell) the default TTBB list is used.
 */
const CACHE_KEY = 'korista-voice-parts';

type VoicePartsState = {
  parts: VoicePartDef[];
  reload: () => Promise<void>;
};

const VoicePartsContext = createContext<VoicePartsState>({
  parts: DEFAULT_VOICE_PARTS,
  reload: async () => {},
});

function readCache(): VoicePartDef[] | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? (parsed as VoicePartDef[]) : null;
  } catch {
    return null;
  }
}

export async function fetchVoiceParts(): Promise<VoicePartDef[]> {
  const { data, error } = await getSupabase()
    .from('voice_parts')
    .select('code, name_nb, name_en, sort, color')
    .order('sort')
    .order('code');
  if (error) throw new Error(error.message);
  return (data ?? []) as VoicePartDef[];
}

export function VoicePartsProvider({ children }: { children: ReactNode }) {
  const [parts, setParts] = useState<VoicePartDef[]>(() => readCache() ?? DEFAULT_VOICE_PARTS);

  const reload = useCallback(async () => {
    try {
      const next = await fetchVoiceParts();
      setParts(next);
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(next));
      } catch {
        // cache is optional
      }
    } catch {
      // Offline or not migrated yet: keep what we have.
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const value = useMemo(() => ({ parts, reload }), [parts, reload]);
  return <VoicePartsContext.Provider value={value}>{children}</VoicePartsContext.Provider>;
}

/** The voice parts a tagged passage in the lyrics is for. */
export type VoiceTag = { codes: string[]; label: string; colors: VoiceColor[] };

export type VoicePartsApi = {
  /** The parts in the choir's order. */
  parts: VoicePartDef[];
  /** Name in the current language; the code itself for an unknown part. */
  label: (code: string) => string;
  /** Position for sorting: the choir's order, unknown parts last. */
  rank: (code: string | null | undefined) => number;
  /** The part's colour in the lyrics: the chosen one, else one picked from its position. */
  color: (code: string) => VoiceColor;
  /** Resolves the codes of a lyrics tag such as {T1+B}; null when none is a known part. */
  resolveTag: (tokens: string[]) => VoiceTag | null;
  reload: () => Promise<void>;
};

export function useVoiceParts(): VoicePartsApi {
  const { parts, reload } = useContext(VoicePartsContext);
  const { i18n } = useTranslation();
  const english = i18n.language?.startsWith('en') ?? false;

  return useMemo(() => {
    const byCode = new Map(parts.map((p, i) => [p.code, { p, i }]));
    const label = (code: string) => {
      const hit = byCode.get(code)?.p;
      return hit ? (english ? hit.name_en : hit.name_nb) : code;
    };
    const color = (code: string) => {
      const hit = byCode.get(code);
      return hit?.p.color ?? VOICE_COLORS[(hit?.i ?? parts.length) % VOICE_COLORS.length];
    };
    // A token is a part's code, or a shorthand for the numbered parts it starts: T means T1 and T2
    const expand = (token: string) =>
      byCode.has(token) ? [token] : parts.map((p) => p.code).filter((c) => new RegExp(`^${token}\\d+$`).test(c));
    const listFormat = new Intl.ListFormat(english ? 'en' : 'nb', { type: 'conjunction' });

    return {
      parts,
      label,
      rank: (code) => (code && byCode.has(code) ? (byCode.get(code)?.i ?? 0) : parts.length),
      color,
      resolveTag: (tokens) => {
        const groups = tokens.map(expand).filter((codes) => codes.length > 0);
        if (groups.length === 0) return null;
        const codes = [...new Set(groups.flat())];
        return { codes, label: listFormat.format(codes.map(label)), colors: groups.map((g) => color(g[0])) };
      },
      reload,
    };
  }, [parts, english, reload]);
}
