import { getSupabase } from '../../lib/supabase';
import { deleteFile } from '../../lib/files';
import type { Song, SongFile, SongStatus } from '../../types/db';

// Fields the song editor sends. `id` is undefined when creating a song.
export type SongDraft = {
  id?: string;
  title: string;
  composer: string | null;
  arranger: string | null;
  language: string | null;
  status: SongStatus;
  notes: string | null;
};

export async function getSongForEdit(id: string): Promise<Song> {
  const { data, error } = await getSupabase().from('songs').select('*').eq('id', id).single();
  if (error) throw new Error(error.message);
  return data as Song;
}

export async function listSongFiles(songId: string): Promise<SongFile[]> {
  const { data, error } = await getSupabase()
    .from('song_files')
    .select('*')
    .eq('song_id', songId)
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as SongFile[];
}

export async function saveSong(draft: SongDraft): Promise<Song> {
  const { id, ...fields } = draft;
  const supabase = getSupabase();
  let result;
  if (id) {
    result = await supabase.from('songs').update(fields).eq('id', id).select().single();
  } else {
    result = await supabase.from('songs').insert(fields).select().single();
  }
  if (result.error) throw new Error(result.error.message);
  return result.data as Song;
}

/** The lyrics are edited on a page of their own (LyricsEditPage), apart from the song's other fields. */
export async function saveLyrics(id: string, lyrics: string | null): Promise<void> {
  const { error } = await getSupabase().from('songs').update({ lyrics }).eq('id', id);
  if (error) throw new Error(error.message);
}

// The database cascade removes the song_files rows but not the stored files in R2.
export async function deleteSong(id: string): Promise<void> {
  const files = await listSongFiles(id);
  for (const file of files) {
    await deleteFile(file.id);
  }
  const { error } = await getSupabase().from('songs').delete().eq('id', id);
  if (error) throw new Error(error.message);
}
