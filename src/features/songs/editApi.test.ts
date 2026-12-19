// Tests mock the Supabase client and the files module; the network is never called.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabase } from '../../lib/supabase';
import { deleteFile } from '../../lib/files';
import { deleteSong } from './editApi';

vi.mock('../../lib/supabase', () => ({
  getSupabase: vi.fn(),
}));

vi.mock('../../lib/files', () => ({
  deleteFile: vi.fn(),
}));

// Order of side effects, so tests can check that files go before the song row
let log: string[] = [];
let files: { id: string }[] = [];

// Fake query builders for the two tables deleteSong touches
function fakeFrom(table: string) {
  if (table === 'song_files') {
    return {
      select: () => ({
        eq: () => ({ order: () => Promise.resolve({ data: files, error: null }) }),
      }),
    };
  }
  return {
    delete: () => ({
      eq: (_column: string, id: string) => {
        log.push(`song:${id}`);
        return Promise.resolve({ error: null });
      },
    }),
  };
}

const from = vi.fn(fakeFrom);
const client = { from };

beforeEach(() => {
  vi.clearAllMocks();
  log = [];
  files = [];
  vi.mocked(getSupabase).mockReturnValue(client as unknown as SupabaseClient);
  vi.mocked(deleteFile).mockImplementation(async (fileId: string) => {
    log.push(`file:${fileId}`);
  });
});

describe('deleteSong', () => {
  it('deletes each stored file in order, then the song row', async () => {
    files = [{ id: 'f1' }, { id: 'f2' }];

    await deleteSong('s1');

    expect(deleteFile).toHaveBeenNthCalledWith(1, 'f1');
    expect(deleteFile).toHaveBeenNthCalledWith(2, 'f2');
    expect(log).toEqual(['file:f1', 'file:f2', 'song:s1']);
  });

  it('rejects and leaves the song row when a file cannot be deleted', async () => {
    files = [{ id: 'f1' }, { id: 'f2' }];
    vi.mocked(deleteFile).mockRejectedValueOnce(new Error('boom'));

    await expect(deleteSong('s1')).rejects.toThrow('boom');

    expect(from).not.toHaveBeenCalledWith('songs');
    expect(log).not.toContain('song:s1');
  });

  it('deletes the song when it has no files', async () => {
    files = [];

    await deleteSong('s1');

    expect(deleteFile).not.toHaveBeenCalled();
    expect(log).toEqual(['song:s1']);
  });
});
