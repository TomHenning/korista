import { supabase } from '../../lib/supabase';
import type { SetlistItemKind } from '../../types/db';

/** One row of a setlist as the pages show it. */
export type ProgramItem = {
  kind: SetlistItemKind;
  /** Set for songs. */
  songId: string | null;
  /** The song title for songs; the break, heading or contribution text otherwise (may be null for a break). */
  title: string | null;
  composer: string | null;
  note: string | null;
  hasScore: boolean;
};

export type SetlistEventRef = {
  id: string;
  title: string;
  startsAt: string;
};

export type PracticeListRef = { id: string; name: string };

export type SetlistSummary = {
  id: string;
  name: string;
  archived: boolean;
  songCount: number;
  events: SetlistEventRef[];
  practiceList: PracticeListRef | null;
};

export type SetlistDetail = {
  id: string;
  name: string;
  notes: string | null;
  archived: boolean;
  events: SetlistEventRef[];
  items: ProgramItem[];
  practiceList: PracticeListRef | null;
};

export type SongOption = {
  id: string;
  title: string;
  status: 'active' | 'upcoming' | 'archive';
};

/** What save_setlist takes for each item, in programme order. */
export type SaveItem =
  | { kind: 'song'; songId: string; note: string | null }
  | { kind: 'break'; title: string | null }
  | { kind: 'heading'; title: string }
  | { kind: 'external'; title: string; note: string | null };

type EventRow = { id: string; title: string; starts_at: string };

function toEvents(rows: EventRow[] | null | undefined): SetlistEventRef[] {
  return (rows ?? [])
    .map((e) => ({ id: e.id, title: e.title, startsAt: e.starts_at }))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

/** All setlists, newest first, with how many songs they hold and which events use them. */
export async function listSetlists(): Promise<SetlistSummary[]> {
  const { data, error } = await supabase
    .from('setlists')
    .select(
      'id, name, archived, created_at, setlist_items(kind), events(id, title, starts_at), practice_lists(id, name)'
    )
    .order('created_at', { ascending: false });

  if (error) throw new Error('Failed to load setlists');

  type Row = {
    id: string;
    name: string;
    archived: boolean;
    setlist_items: { kind: SetlistItemKind }[] | null;
    events: EventRow[] | null;
    practice_lists: PracticeListRef | null;
  };
  return ((data ?? []) as unknown as Row[]).map((row) => ({
    id: row.id,
    name: row.name,
    archived: row.archived,
    songCount: (row.setlist_items ?? []).filter((i) => i.kind === 'song').length,
    events: toEvents(row.events),
    practiceList: row.practice_lists,
  }));
}

export async function fetchSetlist(id: string): Promise<SetlistDetail> {
  const { data, error } = await supabase
    .from('setlists')
    .select(
      `id, name, notes, archived,
       events(id, title, starts_at), practice_lists(id, name),
       setlist_items(kind, title, note, position, song_id, songs(title, composer, song_files(kind)))`
    )
    .eq('id', id)
    .order('position', { referencedTable: 'setlist_items', ascending: true })
    .maybeSingle();

  if (error) throw new Error('Failed to load setlist');
  if (!data) throw new Error('Setlist not found');

  type ItemRow = {
    kind: SetlistItemKind;
    title: string | null;
    note: string | null;
    position: number;
    song_id: string | null;
    songs: { title: string; composer: string | null; song_files: { kind: string }[] | null } | null;
  };
  type Row = {
    id: string;
    name: string;
    notes: string | null;
    archived: boolean;
    events: EventRow[] | null;
    practice_lists: PracticeListRef | null;
    setlist_items: ItemRow[] | null;
  };
  const row = data as unknown as Row;

  const items = [...(row.setlist_items ?? [])]
    .sort((a, b) => a.position - b.position)
    .map(
      (item): ProgramItem => ({
        kind: item.kind,
        songId: item.song_id,
        title: item.kind === 'song' ? (item.songs?.title ?? null) : item.title,
        composer: item.songs?.composer ?? null,
        note: item.note,
        hasScore: (item.songs?.song_files ?? []).some((f) => f.kind === 'score'),
      })
    );

  return {
    id: row.id,
    name: row.name,
    notes: row.notes,
    archived: row.archived,
    events: toEvents(row.events),
    items,
    practiceList: row.practice_lists,
  };
}

export async function fetchSongOptions(): Promise<SongOption[]> {
  const { data, error } = await supabase
    .from('songs')
    .select('id, title, status')
    .order('title', { ascending: true });

  if (error) throw new Error('Failed to load song options');
  return (data ?? []) as SongOption[];
}

/** Creates an empty setlist and, when eventId is given, links the event to it. */
export async function createSetlist(name: string, notes: string | null, eventId: string | null): Promise<string> {
  const { data, error } = await supabase.from('setlists').insert({ name, notes }).select('id').single();
  if (error) throw new Error('Failed to create setlist');

  const setlistId = (data as { id: string }).id;
  if (eventId) {
    const { error: linkError } = await supabase.from('events').update({ setlist_id: setlistId }).eq('id', eventId);
    if (linkError) throw new Error('Failed to link setlist to event');
  }
  return setlistId;
}

/** Saves name, notes and every item in one transaction (save_setlist in the database). */
export async function saveSetlist(
  id: string,
  values: { name: string; notes: string | null },
  items: SaveItem[]
): Promise<void> {
  const payload = items.map((item) => {
    if (item.kind === 'song') return { kind: 'song', song_id: item.songId, note: item.note };
    if (item.kind === 'external') return { kind: 'external', title: item.title, note: item.note };
    return { kind: item.kind, title: item.title };
  });
  const { error } = await supabase.rpc('save_setlist', {
    p_id: id,
    p_name: values.name,
    p_notes: values.notes,
    p_items: payload,
  });
  if (error) throw new Error('Failed to save setlist');
}

export async function setSetlistArchived(id: string, archived: boolean): Promise<void> {
  const { error } = await supabase.from('setlists').update({ archived }).eq('id', id);
  if (error) throw new Error('Failed to update setlist');
}

/** Puts the setlist under a practice list (the concert's term), or under none. */
export async function setSetlistPracticeList(id: string, practiceListId: string | null): Promise<void> {
  const { error } = await supabase.from('setlists').update({ practice_list_id: practiceListId }).eq('id', id);
  if (error) throw new Error('Failed to update setlist');
}

/** Deletes the setlist and its items; events that used it keep existing without one. */
export async function deleteSetlist(id: string): Promise<void> {
  const { error } = await supabase.from('setlists').delete().eq('id', id);
  if (error) throw new Error('Failed to delete setlist');
}
