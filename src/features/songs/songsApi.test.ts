import { describe, it, expect, vi, beforeEach } from 'vitest';
import { setSongsStatus } from './api';

// Mock the supabase client
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: vi.fn(),
  },
}));

import { supabase } from '../../lib/supabase';

describe('setSongsStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns early without making a call when ids array is empty', async () => {
    await setSongsStatus([], 'active');

    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('calls update with correct status and in clause', async () => {
    const mockUpdate = vi.fn().mockReturnValue({ error: null });
    const mockIn = vi.fn().mockReturnValue({ error: null });

    vi.mocked(supabase.from).mockReturnValue({
      update: mockUpdate,
    } as any);

    mockUpdate.mockReturnValue({ in: mockIn });

    await setSongsStatus(['id1', 'id2'], 'archive');

    expect(supabase.from).toHaveBeenCalledWith('songs');
    expect(mockUpdate).toHaveBeenCalledWith({ status: 'archive' });
    expect(mockIn).toHaveBeenCalledWith('id', ['id1', 'id2']);
  });

  it('throws "Failed to move songs" when supabase returns an error', async () => {
    const mockUpdate = vi.fn().mockReturnValue({ in: vi.fn().mockReturnValue({ error: new Error('DB error') }) });

    vi.mocked(supabase.from).mockReturnValue({
      update: mockUpdate,
    } as any);

    await expect(setSongsStatus(['id1'], 'active')).rejects.toThrow('Failed to move songs');
  });
});
