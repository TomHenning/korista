// Tests mock the Supabase client; the network is never called.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AnnotationData, Group, Profile } from '../../types/db';
import { getSupabase } from '../../lib/supabase';
import { listForFile, saveLayer, myGroups } from './annotationsApi';

vi.mock('../../lib/supabase', () => ({
  getSupabase: vi.fn(),
}));

const from = vi.fn();
const rpc = vi.fn();
const getUser = vi.fn();
const client = { from, rpc, auth: { getUser } };

type Result = { data: unknown; error: { message: string } | null };

/**
 * A chainable query fake: every builder method returns the chain,
 * and awaiting the chain resolves to the given result.
 * Typed as any on purpose: this is only a test double.
 */
function chain(result: Result): any {
  const obj: any = {
    select: vi.fn(() => obj),
    eq: vi.fn(() => obj),
    upsert: vi.fn(() => obj),
    single: vi.fn(() => obj),
    then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject),
  };
  return obj;
}

const profileBase: Profile = {
  id: 'user-1',
  full_name: 'Test User',
  email: 'test@example.com',
  phone: null,
  voice_part: 'T1',
  role: 'member',
  status: 'active',
  locale: 'nb',
  approval_requested_at: null,
  created_at: '2024-01-01',
  updated_at: '2024-01-01',
};

function group(partial: Partial<Group> & Pick<Group, 'id' | 'kind'>): Group {
  return {
    slug: partial.id,
    name_nb: partial.id,
    name_en: partial.id,
    voice_part: null,
    created_at: '2024-01-01',
    ...partial,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSupabase).mockReturnValue(client as unknown as SupabaseClient);
});

describe('listForFile', () => {
  it('queries score_annotations with select(*) and eq on file_id', async () => {
    const q = chain({ data: [], error: null });
    from.mockReturnValue(q);

    await listForFile('file-123');

    expect(from).toHaveBeenCalledWith('score_annotations');
    expect(q.select).toHaveBeenCalledWith('*');
    expect(q.eq).toHaveBeenCalledWith('file_id', 'file-123');
  });

  it('returns the rows on success', async () => {
    const rows = [
      { id: 'ann-1', file_id: 'file-123', page: 1, author_id: 'user-1', group_id: null, data: { shapes: [] } },
    ];
    from.mockReturnValue(chain({ data: rows, error: null }));

    const result = await listForFile('file-123');

    expect(result).toEqual(rows);
  });

  it('throws an Error when Supabase returns an error', async () => {
    from.mockReturnValue(chain({ data: null, error: { message: 'Database error' } }));

    await expect(listForFile('file-123')).rejects.toThrow('Database error');
  });
});

describe('saveLayer', () => {
  it('upserts into score_annotations with the author, group, page and conflict target', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
    const q = chain({ data: null, error: null });
    from.mockReturnValue(q);

    const testData: AnnotationData = {
      shapes: [{ t: 'pen', c: '#d00', w: 0.004, p: [[0, 0]] }],
    };
    await saveLayer('file-123', 1, null, testData);

    expect(from).toHaveBeenCalledWith('score_annotations');
    expect(q.upsert).toHaveBeenCalledWith(
      {
        file_id: 'file-123',
        page: 1,
        author_id: 'user-1',
        group_id: null,
        data: testData,
        updated_at: expect.any(String),
      },
      { onConflict: 'file_id,page,author_id,group_id' }
    );
  });

  it('passes the group_id when a group is given', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
    const q = chain({ data: null, error: null });
    from.mockReturnValue(q);

    await saveLayer('file-123', 2, 'group-456', { shapes: [] });

    expect(q.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ group_id: 'group-456', page: 2 }),
      { onConflict: 'file_id,page,author_id,group_id' }
    );
  });

  it('throws "Not signed in" when there is no user', async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null });

    await expect(saveLayer('file-123', 1, null, { shapes: [] })).rejects.toThrow('Not signed in');
    expect(from).not.toHaveBeenCalled();
  });

  it('throws an Error when the upsert fails', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
    from.mockReturnValue(chain({ data: null, error: { message: 'Upsert failed' } }));

    await expect(saveLayer('file-123', 1, null, { shapes: [] })).rejects.toThrow('Upsert failed');
  });
});

describe('myGroups', () => {
  function setup(profile: Profile, groups: Group[]): void {
    getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
    from.mockImplementation((table: string) => {
      if (table === 'profiles') {
        return chain({ data: profile, error: null });
      }
      return chain({ data: groups, error: null });
    });
  }

  it('keeps "all" groups', async () => {
    setup(profileBase, [group({ id: 'g1', kind: 'all' })]);

    const result = await myGroups();

    expect(result.map((g) => g.id)).toEqual(['g1']);
  });

  it('keeps "admins" only for the admin role', async () => {
    const groups = [group({ id: 'g1', kind: 'all' }), group({ id: 'g2', kind: 'admins' })];

    setup({ ...profileBase, role: 'member' }, groups);
    expect((await myGroups()).map((g) => g.id)).toEqual(['g1']);

    setup({ ...profileBase, role: 'admin' }, groups);
    expect((await myGroups()).map((g) => g.id)).toEqual(['g1', 'g2']);
  });

  it('keeps "voice" groups only for the matching voice part', async () => {
    setup(profileBase, [
      group({ id: 'g1', kind: 'all' }),
      group({ id: 'g2', kind: 'voice', voice_part: 'T1' }),
      group({ id: 'g3', kind: 'voice', voice_part: 'T2' }),
    ]);

    const result = await myGroups();

    expect(result.map((g) => g.id)).toEqual(['g1', 'g2']);
  });

  it('keeps custom groups only when rpc in_group returns true, calling rpc with { g: id }', async () => {
    setup(profileBase, [
      group({ id: 'g1', kind: 'all' }),
      group({ id: 'g2', kind: 'custom' }),
      group({ id: 'g3', kind: 'custom' }),
    ]);
    rpc.mockImplementation((_fn: string, args: { g: string }) =>
      Promise.resolve({ data: args.g === 'g2', error: null })
    );

    const result = await myGroups();

    expect(result.map((g) => g.id)).toEqual(['g1', 'g2']);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenCalledWith('in_group', { g: 'g2' });
    expect(rpc).toHaveBeenCalledWith('in_group', { g: 'g3' });
  });

  it('throws an Error when the profile read fails', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
    from.mockReturnValue(chain({ data: null, error: { message: 'Profile not found' } }));

    await expect(myGroups()).rejects.toThrow('Profile not found');
  });

  it('throws an Error when the groups read fails', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
    from.mockImplementation((table: string) => {
      if (table === 'profiles') {
        return chain({ data: profileBase, error: null });
      }
      return chain({ data: null, error: { message: 'Groups error' } });
    });

    await expect(myGroups()).rejects.toThrow('Groups error');
  });
});
