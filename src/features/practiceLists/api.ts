import { supabase } from '../../lib/supabase';

export type PracticeListSummary = {
  id: string;
  name: string;
  archived: boolean;
  isCurrent: boolean;
  songCount: number;
  setlists: { id: string; name: string }[];
};

export type PracticeListSong = {
  id: string;
  title: string;
  composer: string | null;
  hasScore: boolean;
};

export type PracticeListDetail = {
  id: string;
  name: string;
  notes: string | null;
  archived: boolean;
  isCurrent: boolean;
  songs: PracticeListSong[];
  setlists: { id: string; name: string; archived: boolean }[];
};

export type ActivePracticeList = {
  id: string;
  name: string;
  isCurrent: boolean;
};

async function handleError(error: Error): Promise<never> {
  throw error;
}

type PracticeListSummaryRow = {
  id: string;
  name: string;
  archived: boolean;
  is_current: boolean;
  practice_list_songs: { song_id: string }[] | null;
  setlists: { id: string; name: string }[] | null;
};

export async function listPracticeLists(): Promise<PracticeListSummary[]> {
  const { data, error } = await supabase
    .from('practice_lists')
    .select('id, name, archived, is_current, created_at, practice_list_songs(song_id), setlists(id, name)')
    .order('created_at', { ascending: false });

  if (error) return handleError(new Error('Failed to load practice lists'));

  const rows = (data ?? []) as PracticeListSummaryRow[];
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    archived: row.archived,
    isCurrent: row.is_current,
    songCount: (row.practice_list_songs ?? []).length,
    setlists: row.setlists ?? [],
  }));
}

export async function listActivePracticeLists(): Promise<ActivePracticeList[]> {
  const { data, error } = await supabase
    .from('practice_lists')
    .select('id, name, is_current')
    .eq('archived', false)
    .order('created_at', { ascending: false });

  if (error) return handleError(new Error('Failed to load practice lists'));

  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    isCurrent: row.is_current,
  }));
}

type PracticeListSongRow = {
  position: number;
  song_id: string;
  songs: { title: string; composer: string | null; song_files: { kind: string }[] | null } | null;
};

type PracticeListDetailRow = {
  id: string;
  name: string;
  notes: string | null;
  archived: boolean;
  is_current: boolean;
  setlists: { id: string; name: string; archived: boolean }[] | null;
  practice_list_songs: PracticeListSongRow[] | null;
};

export async function fetchPracticeList(id: string): Promise<PracticeListDetail> {
  const { data, error } = await supabase
    .from('practice_lists')
    .select(
      'id, name, notes, archived, is_current, setlists(id, name, archived), practice_list_songs(position, song_id, songs(title, composer, song_files(kind)))'
    )
    .eq('id', id)
    .maybeSingle();

  if (error) return handleError(new Error('Failed to load practice list'));
  if (!data) return handleError(new Error('Practice list not found'));

  // The generated select type does not match the joined shape, so go through unknown
  const row = data as unknown as PracticeListDetailRow;

  const songs = [...(row.practice_list_songs ?? [])]
    .sort((a, b) => a.position - b.position)
    .map((item): PracticeListSong => ({
      id: item.song_id,
      title: item.songs?.title ?? '',
      composer: item.songs?.composer ?? null,
      hasScore: (item.songs?.song_files ?? []).some((f) => f.kind === 'score'),
    }));

  return {
    id: row.id,
    name: row.name,
    notes: row.notes,
    archived: row.archived,
    isCurrent: row.is_current,
    songs,
    setlists: row.setlists ?? [],
  };
}

export async function fetchPracticeListSongIds(id: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('practice_list_songs')
    .select('song_id')
    .eq('practice_list_id', id)
    .order('position', { ascending: true });

  if (error) return handleError(new Error('Failed to load practice list'));

  return (data ?? []).map((row) => (row as { song_id: string }).song_id);
}

/**
 * Adds songs to the end of a practice list, in the order given, skipping songs it already has.
 * Returns how many were added.
 */
export async function addSongsToPracticeList(id: string, songIds: string[]): Promise<number> {
  const { data, error } = await supabase
    .from('practice_list_songs')
    .select('song_id, position')
    .eq('practice_list_id', id);
  if (error) return handleError(new Error('Failed to add songs to practice list'));

  const rows = (data ?? []) as { song_id: string; position: number }[];
  const present = new Set(rows.map((r) => r.song_id));
  const added = [...new Set(songIds)].filter((songId) => !present.has(songId));
  if (added.length === 0) return 0;

  const last = Math.max(0, ...rows.map((r) => r.position));
  const { error: insertError } = await supabase
    .from('practice_list_songs')
    .insert(added.map((songId, i) => ({ practice_list_id: id, song_id: songId, position: last + i + 1 })));
  if (insertError) return handleError(new Error('Failed to add songs to practice list'));
  return added.length;
}

export async function createPracticeList(name: string, notes: string | null): Promise<string> {
  const { data, error } = await supabase.from('practice_lists').insert({ name, notes }).select('id').single();
  if (error) return handleError(new Error('Failed to create practice list'));
  return (data as { id: string }).id;
}

export async function savePracticeList(
  id: string,
  fields: { name: string; notes: string | null },
  songIds: string[]
): Promise<void> {
  const { error } = await supabase.rpc('save_practice_list', {
    p_id: id,
    p_name: fields.name,
    p_notes: fields.notes,
    p_song_ids: songIds,
  });
  if (error) return handleError(new Error('Failed to save practice list'));
}

export async function setPracticeListArchived(id: string, archived: boolean): Promise<void> {
  const { error } = await supabase
    .from('practice_lists')
    .update(archived ? { archived: true, is_current: false } : { archived: false })
    .eq('id', id);
  if (error) return handleError(new Error('Failed to update practice list'));
}

export async function setCurrentPracticeList(id: string, current: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_current_practice_list', { p_id: id, p_current: current });
  if (error) return handleError(new Error('Failed to update practice list'));
}

export async function deletePracticeList(id: string): Promise<void> {
  const { error } = await supabase.from('practice_lists').delete().eq('id', id);
  if (error) return handleError(new Error('Failed to delete practice list'));
}
