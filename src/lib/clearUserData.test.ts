import { describe, it, expect, vi, afterEach } from 'vitest';
import { clearUserData, USER_CACHES } from './clearUserData';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('clearUserData', () => {
  it('deletes the api and files caches', async () => {
    const del = vi.fn(async () => true);
    vi.stubGlobal('caches', { delete: del });
    await clearUserData();
    expect(del.mock.calls.map((c) => (c as unknown[])[0]).sort()).toEqual([...USER_CACHES].sort());
  });

  it('works where the Cache API does not exist', async () => {
    vi.stubGlobal('caches', undefined);
    await expect(clearUserData()).resolves.toBeUndefined();
  });
});
