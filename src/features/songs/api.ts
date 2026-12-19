import { supabase } from '../../lib/supabase';
import type { Song, SongFile } from '../../types/db';

export type SongStatus = 'active' | 'upcoming' | 'archive';

export type SongListItem = Song & { fileKinds: SongFile['kind'][] };

export type SongDetail = {
  song: Song;
  files: SongFile[];
};

export async function listSongs(status: SongStatus): Promise<SongListItem[]> {
  const { data, error } = await supabase
    .from('songs')
    .select('*, song_files(kind)')
    .eq('status', status)
    .order('title', { ascending: true });

  if (error) {
    throw new Error('Failed to load songs');
  }

  if (!data) {
    return [];
  }

  return data.map((row) => {
    const { song_files, ...song } = row as unknown as {
      song_files: { kind: SongFile['kind'] }[];
    } & Song;
    const fileKinds = song_files.map((f) => f.kind);
    return { ...song, fileKinds };
  });
}

/** Moves several songs to one status tab in a single update. */
export async function setSongsStatus(ids: string[], status: SongStatus): Promise<void> {
  if (ids.length === 0) {
    return;
  }

  const { error } = await supabase.from('songs').update({ status }).in('id', ids);

  if (error) {
    throw new Error('Failed to move songs');
  }
}

export async function getSong(id: string): Promise<SongDetail | null> {
  const { data, error } = await supabase
    .from('songs')
    .select('*, song_files(*)')
    .eq('id', id)
    .maybeSingle();

  if (error) {
    throw new Error('Failed to load song');
  }

  if (!data) {
    return null;
  }

  const { song_files, ...song } = data as unknown as {
    song_files: SongFile[];
  } & Song;

  return {
    song,
    files: song_files,
  };
}
