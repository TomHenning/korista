import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fetchCurrentPracticeList } from './api';

const mockFrom = vi.hoisted(() => vi.fn());

vi.mock('../../lib/supabase', () => ({
  supabase: { from: mockFrom },
}));

type Result = { data?: unknown; error?: Error | null };

/** A chainable query fake: every builder method returns the chain; awaiting it gives the result. */
function builder(result: Result) {
  const chain: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'maybeSingle']) {
    chain[method] = vi.fn(() => chain);
  }
  chain.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return chain;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('fetchCurrentPracticeList', () => {
  it('asks for the current list and sorts its songs by position', async () => {
    const q = builder({
      data: {
        id: 'pl-1',
        name: 'Høst 2027',
        practice_list_songs: [
          { position: 2, songs: { id: 's-2', title: 'Song 2' } },
          { position: 0, songs: { id: 's-1', title: 'Song 1' } },
          { position: 1, songs: { id: 's-3', title: 'Song 3' } },
        ],
      },
      error: null,
    });
    mockFrom.mockReturnValueOnce(q);

    expect(await fetchCurrentPracticeList()).toEqual({
      id: 'pl-1',
      name: 'Høst 2027',
      songs: [
        { id: 's-1', title: 'Song 1' },
        { id: 's-3', title: 'Song 3' },
        { id: 's-2', title: 'Song 2' },
      ],
    });
    expect(mockFrom).toHaveBeenCalledWith('practice_lists');
    expect(q.eq).toHaveBeenCalledWith('is_current', true);
  });

  it('skips rows without a song', async () => {
    mockFrom.mockReturnValueOnce(
      builder({
        data: {
          id: 'pl-1',
          name: 'Høst 2027',
          practice_list_songs: [
            { position: 0, songs: { id: 's-1', title: 'Song 1' } },
            { position: 1, songs: null },
          ],
        },
        error: null,
      })
    );
    expect((await fetchCurrentPracticeList())?.songs).toEqual([{ id: 's-1', title: 'Song 1' }]);
  });

  it('returns null without a current list', async () => {
    mockFrom.mockReturnValueOnce(builder({ data: null, error: null }));
    expect(await fetchCurrentPracticeList()).toBeNull();
  });

  it('rejects on error', async () => {
    mockFrom.mockReturnValueOnce(builder({ data: null, error: new Error('boom') }));
    await expect(fetchCurrentPracticeList()).rejects.toThrow('Failed to load practice list');
  });
});
