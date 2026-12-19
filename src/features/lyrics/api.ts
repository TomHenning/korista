import { supabase } from '../../lib/supabase';

export type LyricsSong = {
  id: string;
  title: string;
  lyrics: string | null;
};

export async function getLyrics(songId: string): Promise<LyricsSong> {
  const { data, error } = await supabase
    .from('songs')
    .select('id, title, lyrics')
    .eq('id', songId)
    .maybeSingle();

  if (error) {
    throw new Error('Failed to load lyrics');
  }

  if (!data) {
    throw new Error('Song not found');
  }

  return data as unknown as LyricsSong;
}
