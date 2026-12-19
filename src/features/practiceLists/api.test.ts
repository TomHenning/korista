import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  listPracticeLists,
  listActivePracticeLists,
  fetchPracticeList,
  fetchPracticeListSongIds,
  addSongsToPracticeList,
  createPracticeList,
  savePracticeList,
  setPracticeListArchived,
  setCurrentPracticeList,
  deletePracticeList,
} from './api';

// Mocks are hoisted so the vi.mock factory can use them
const { mockFrom, mockRpc } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
}));

vi.mock('../../lib/supabase', () => ({
  supabase: { from: mockFrom, rpc: mockRpc },
}));

type Result = { data?: unknown; error?: Error | null };

/**
 * A chainable query fake: every builder method returns the chain and records its calls.
 * Awaiting the chain resolves to the given result.
 */
function builder(result: Result) {
  const chain: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'order', 'maybeSingle', 'single', 'insert', 'update', 'delete']) {
    chain[method] = vi.fn(() => chain);
  }
  chain.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return chain;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('practiceLists API', () => {
  describe('listPracticeLists', () => {
    it('maps rows and counts songs', async () => {
      const row = {
        id: 'pl-1',
        name: 'Øveliste 1',
        archived: false,
        is_current: true,
        practice_list_songs: [{ song_id: 's-1' }, { song_id: 's-2' }],
        setlists: [{ id: 'sl-1', name: 'Program 1' }],
      };
      const q = builder({ data: [row], error: null });
      mockFrom.mockReturnValueOnce(q);

      const result = await listPracticeLists();

      expect(mockFrom).toHaveBeenCalledWith('practice_lists');
      expect(result).toEqual([
        {
          id: 'pl-1',
          name: 'Øveliste 1',
          archived: false,
          isCurrent: true,
          songCount: 2,
          setlists: [{ id: 'sl-1', name: 'Program 1' }],
        },
      ]);
    });

    it('rejects when supabase returns an error', async () => {
      mockFrom.mockReturnValueOnce(builder({ data: null, error: new Error('DB error') }));

      await expect(listPracticeLists()).rejects.toThrow('Failed to load practice lists');
    });
  });

  describe('listActivePracticeLists', () => {
    it('returns the lists with id, name and isCurrent', async () => {
      const q = builder({ data: [{ id: 'pl-1', name: 'Øveliste 1', is_current: true }], error: null });
      mockFrom.mockReturnValueOnce(q);

      const result = await listActivePracticeLists();

      expect(q.eq).toHaveBeenCalledWith('archived', false);
      expect(result).toEqual([{ id: 'pl-1', name: 'Øveliste 1', isCurrent: true }]);
    });

    it('rejects when supabase returns an error', async () => {
      mockFrom.mockReturnValueOnce(builder({ data: null, error: new Error('DB error') }));

      await expect(listActivePracticeLists()).rejects.toThrow('Failed to load practice lists');
    });
  });

  describe('fetchPracticeList', () => {
    it('sorts songs by position and sets hasScore', async () => {
      const row = {
        id: 'pl-1',
        name: 'Øveliste 1',
        notes: 'Test notes',
        archived: false,
        is_current: true,
        setlists: [{ id: 'sl-1', name: 'Program 1', archived: false }],
        practice_list_songs: [
          {
            position: 2,
            song_id: 's-2',
            songs: { title: 'Song 2', composer: 'Composer 2', song_files: [{ kind: 'score' }] },
          },
          {
            position: 1,
            song_id: 's-1',
            songs: { title: 'Song 1', composer: 'Composer 1', song_files: [{ kind: 'score' }] },
          },
          {
            position: 3,
            song_id: 's-3',
            songs: { title: 'Song 3', composer: null, song_files: [{ kind: 'audio' }] },
          },
        ],
      };
      mockFrom.mockReturnValueOnce(builder({ data: row, error: null }));

      const result = await fetchPracticeList('pl-1');

      expect(result.isCurrent).toBe(true);
      expect(result.archived).toBe(false);
      expect(result.songs).toEqual([
        { id: 's-1', title: 'Song 1', composer: 'Composer 1', hasScore: true },
        { id: 's-2', title: 'Song 2', composer: 'Composer 2', hasScore: true },
        { id: 's-3', title: 'Song 3', composer: null, hasScore: false },
      ]);
    });

    it('rejects with "Practice list not found" when data is null', async () => {
      mockFrom.mockReturnValueOnce(builder({ data: null, error: null }));

      await expect(fetchPracticeList('nonexistent')).rejects.toThrow('Practice list not found');
    });

    it('rejects when supabase returns an error', async () => {
      mockFrom.mockReturnValueOnce(builder({ data: null, error: new Error('DB error') }));

      await expect(fetchPracticeList('pl-1')).rejects.toThrow('Failed to load practice list');
    });
  });

  describe('fetchPracticeListSongIds', () => {
    it('returns song ids in position order', async () => {
      const q = builder({ data: [{ song_id: 's-3' }, { song_id: 's-1' }], error: null });
      mockFrom.mockReturnValueOnce(q);

      const result = await fetchPracticeListSongIds('pl-1');

      expect(q.eq).toHaveBeenCalledWith('practice_list_id', 'pl-1');
      expect(q.order).toHaveBeenCalledWith('position', { ascending: true });
      expect(result).toEqual(['s-3', 's-1']);
    });

    it('rejects when supabase returns an error', async () => {
      mockFrom.mockReturnValueOnce(builder({ data: null, error: new Error('DB error') }));

      await expect(fetchPracticeListSongIds('pl-1')).rejects.toThrow('Failed to load practice list');
    });
  });

  describe('addSongsToPracticeList', () => {
    it('adds new songs after the last one, in the given order, and skips songs already there', async () => {
      const read = builder({ data: [{ song_id: 's-1', position: 1 }, { song_id: 's-2', position: 4 }], error: null });
      const write = builder({ error: null });
      mockFrom.mockReturnValueOnce(read).mockReturnValueOnce(write);

      const added = await addSongsToPracticeList('pl-1', ['s-9', 's-2', 's-7', 's-9']);

      expect(read.eq).toHaveBeenCalledWith('practice_list_id', 'pl-1');
      expect(write.insert).toHaveBeenCalledWith([
        { practice_list_id: 'pl-1', song_id: 's-9', position: 5 },
        { practice_list_id: 'pl-1', song_id: 's-7', position: 6 },
      ]);
      expect(added).toBe(2);
    });

    it('starts at position 1 in an empty list', async () => {
      const write = builder({ error: null });
      mockFrom.mockReturnValueOnce(builder({ data: [], error: null })).mockReturnValueOnce(write);

      await addSongsToPracticeList('pl-1', ['s-1']);

      expect(write.insert).toHaveBeenCalledWith([{ practice_list_id: 'pl-1', song_id: 's-1', position: 1 }]);
    });

    it('writes nothing when every song is already in the list', async () => {
      mockFrom.mockReturnValueOnce(builder({ data: [{ song_id: 's-1', position: 1 }], error: null }));

      await expect(addSongsToPracticeList('pl-1', ['s-1'])).resolves.toBe(0);
      expect(mockFrom).toHaveBeenCalledTimes(1);
    });

    it('rejects when reading or writing fails', async () => {
      mockFrom.mockReturnValueOnce(builder({ data: null, error: new Error('DB error') }));
      await expect(addSongsToPracticeList('pl-1', ['s-1'])).rejects.toThrow('Failed to add songs to practice list');

      mockFrom
        .mockReturnValueOnce(builder({ data: [], error: null }))
        .mockReturnValueOnce(builder({ error: new Error('DB error') }));
      await expect(addSongsToPracticeList('pl-1', ['s-1'])).rejects.toThrow('Failed to add songs to practice list');
    });
  });

  describe('createPracticeList', () => {
    it('inserts the list and returns the new id', async () => {
      const q = builder({ data: { id: 'new-pl' }, error: null });
      mockFrom.mockReturnValueOnce(q);

      const result = await createPracticeList('New List', 'Notes');

      expect(q.insert).toHaveBeenCalledWith({ name: 'New List', notes: 'Notes' });
      expect(result).toBe('new-pl');
    });

    it('rejects when supabase returns an error', async () => {
      mockFrom.mockReturnValueOnce(builder({ data: null, error: new Error('DB error') }));

      await expect(createPracticeList('New List', null)).rejects.toThrow('Failed to create practice list');
    });
  });

  describe('savePracticeList', () => {
    it('calls rpc save_practice_list with the given values', async () => {
      mockRpc.mockResolvedValueOnce({ error: null });

      await savePracticeList('pl-1', { name: 'Updated', notes: 'New notes' }, ['s-1', 's-2']);

      expect(mockRpc).toHaveBeenCalledWith('save_practice_list', {
        p_id: 'pl-1',
        p_name: 'Updated',
        p_notes: 'New notes',
        p_song_ids: ['s-1', 's-2'],
      });
    });

    it('rejects when the rpc returns an error', async () => {
      mockRpc.mockResolvedValueOnce({ error: new Error('RPC error') });

      await expect(savePracticeList('pl-1', { name: 'Updated', notes: null }, [])).rejects.toThrow(
        'Failed to save practice list'
      );
    });
  });

  describe('setPracticeListArchived', () => {
    it('archives and clears is_current when archived is true', async () => {
      const q = builder({ error: null });
      mockFrom.mockReturnValueOnce(q);

      await setPracticeListArchived('pl-1', true);

      expect(q.update).toHaveBeenCalledWith({ archived: true, is_current: false });
      expect(q.eq).toHaveBeenCalledWith('id', 'pl-1');
    });

    it('unarchives with only the archived flag when archived is false', async () => {
      const q = builder({ error: null });
      mockFrom.mockReturnValueOnce(q);

      await setPracticeListArchived('pl-1', false);

      expect(q.update).toHaveBeenCalledWith({ archived: false });
    });

    it('rejects when supabase returns an error', async () => {
      mockFrom.mockReturnValueOnce(builder({ error: new Error('DB error') }));

      await expect(setPracticeListArchived('pl-1', true)).rejects.toThrow('Failed to update practice list');
    });
  });

  describe('setCurrentPracticeList', () => {
    it('calls rpc set_current_practice_list with the given values', async () => {
      mockRpc.mockResolvedValueOnce({ error: null });

      await setCurrentPracticeList('pl-1', true);

      expect(mockRpc).toHaveBeenCalledWith('set_current_practice_list', { p_id: 'pl-1', p_current: true });
    });

    it('rejects when the rpc returns an error', async () => {
      mockRpc.mockResolvedValueOnce({ error: new Error('RPC error') });

      await expect(setCurrentPracticeList('pl-1', true)).rejects.toThrow('Failed to update practice list');
    });
  });

  describe('deletePracticeList', () => {
    it('deletes the list by id', async () => {
      const q = builder({ error: null });
      mockFrom.mockReturnValueOnce(q);

      await deletePracticeList('pl-1');

      expect(q.delete).toHaveBeenCalled();
      expect(q.eq).toHaveBeenCalledWith('id', 'pl-1');
    });

    it('rejects when supabase returns an error', async () => {
      mockFrom.mockReturnValueOnce(builder({ error: new Error('DB error') }));

      await expect(deletePracticeList('pl-1')).rejects.toThrow('Failed to delete practice list');
    });
  });
});
