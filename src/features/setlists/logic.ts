import type { SetlistItemKind } from '../../types/db';

export function moveItem<T>(items: T[], from: number, to: number): T[] {
  if (from < 0 || from >= items.length || to < 0 || to >= items.length || from === to) {
    return [...items];
  }
  const newItems = [...items];
  const [movedItem] = newItems.splice(from, 1);
  newItems.splice(to, 0, movedItem);
  return newItems;
}

type Numberable = { kind: SetlistItemKind; title: string | null };

export type ProgramPart<T> = {
  /** The heading that opens this part; null for items before the first heading. */
  heading: string | null;
  /** Songs carry their number in the whole programme; breaks have none. */
  rows: { item: T; number: number | null }[];
};

/** Splits a setlist at its headings and numbers the songs through the whole list. */
export function groupByHeading<T extends Numberable>(items: T[]): ProgramPart<T>[] {
  const parts: ProgramPart<T>[] = [];
  let current: ProgramPart<T> = { heading: null, rows: [] };
  let songs = 0;
  for (const item of items) {
    if (item.kind === 'heading') {
      if (current.heading !== null || current.rows.length > 0) parts.push(current);
      current = { heading: item.title ?? '', rows: [] };
    } else {
      current.rows.push({ item, number: item.kind === 'song' ? ++songs : null });
    }
  }
  if (current.heading !== null || current.rows.length > 0) parts.push(current);
  return parts;
}

export interface SongOptionLike {
  id: string;
  title: string;
  status: 'active' | 'upcoming' | 'archive';
}

const STATUS_ORDER: Record<string, number> = { active: 0, upcoming: 1, archive: 2 };

/**
 * Songs whose title contains the query: the practice list's songs (firstIds) first, then
 * current repertoire, upcoming and the archive. An empty query gives no matches: the
 * picker only lists what was searched for.
 */
export function filterSongOptions<T extends SongOptionLike>(
  options: T[],
  query: string,
  firstIds: ReadonlySet<string> = new Set(),
  limit = 8
): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const rank = (option: T) => (firstIds.has(option.id) ? -1 : (STATUS_ORDER[option.status] ?? 2));
  return options
    .filter((option) => option.title.toLowerCase().includes(q))
    .sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title, 'nb'))
    .slice(0, limit);
}

/** The practice list's songs, in its order, that the programme does not have yet. */
export function practiceListSuggestions<T extends { id: string }>(
  options: T[],
  listSongIds: string[],
  chosenIds: ReadonlySet<string>
): T[] {
  const byId = new Map(options.map((option) => [option.id, option]));
  return listSongIds.flatMap((id) => {
    const option = byId.get(id);
    return option && !chosenIds.has(id) ? [option] : [];
  });
}
