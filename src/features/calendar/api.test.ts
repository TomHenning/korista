import { describe, it, expect, beforeEach, vi } from 'vitest';
import { deleteEvents, getEvent, updateEvents } from './api';

// Mocks are hoisted so the vi.mock factory can use them
const mockFrom = vi.hoisted(() => vi.fn());

vi.mock('../../lib/supabase', () => ({
  supabase: { from: mockFrom },
}));

type Result = { data?: unknown; error?: Error | null };

/**
 * A chainable query fake: every builder method returns the chain and records its calls.
 * Awaiting the chain resolves to the given result.
 */
function builder(result: Result) {
  const chain: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'in', 'order', 'maybeSingle', 'single', 'insert', 'update', 'delete']) {
    chain[method] = vi.fn(() => chain);
  }
  chain.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return chain;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('calendar API', () => {
  describe('getEvent', () => {
    it('selects the practice list and returns it', async () => {
      const row = {
        id: 'e1',
        title: 'Øvelse',
        kind: 'rehearsal',
        starts_at: '2025-01-01T18:00:00+01:00',
        ends_at: null,
        location: null,
        description: null,
        attendance_enabled: true,
        setlist_id: null,
        practice_list_id: 'p1',
        created_at: '2025-01-01T00:00:00Z',
        setlist: null,
        practiceList: { id: 'p1', name: 'Vårprogram' },
      };
      const q = builder({ data: row, error: null });
      mockFrom.mockReturnValueOnce(q);

      const result = await getEvent('e1');

      expect(q.select).toHaveBeenCalledWith('*, setlist:setlists(name), practiceList:practice_lists(id, name)');
      expect(q.eq).toHaveBeenCalledWith('id', 'e1');
      expect(result?.practiceList).toEqual({ id: 'p1', name: 'Vårprogram' });
    });
  });

  describe('updateEvents and deleteEvents', () => {
    it('change all the given events in one call', async () => {
      const update = builder({ error: null });
      const remove = builder({ error: null });
      mockFrom.mockReturnValueOnce(update).mockReturnValueOnce(remove);

      await updateEvents(['e1', 'e2'], { kind: 'concert' });
      await deleteEvents(['e1', 'e2']);

      expect(update.update).toHaveBeenCalledWith({ kind: 'concert' });
      expect(update.in).toHaveBeenCalledWith('id', ['e1', 'e2']);
      expect(remove.delete).toHaveBeenCalled();
      expect(remove.in).toHaveBeenCalledWith('id', ['e1', 'e2']);
    });

    it('throw when the database refuses', async () => {
      mockFrom.mockReturnValueOnce(builder({ error: new Error('denied') }));
      mockFrom.mockReturnValueOnce(builder({ error: new Error('denied') }));
      await expect(updateEvents(['e1'], { attendance_enabled: false })).rejects.toThrow('Failed to update events');
      await expect(deleteEvents(['e1'])).rejects.toThrow('Failed to delete events');
    });

    it('do nothing for no events', async () => {
      await updateEvents([], { kind: 'other' });
      await deleteEvents([]);
      expect(mockFrom).not.toHaveBeenCalled();
    });
  });
});
