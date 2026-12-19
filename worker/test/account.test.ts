// @vitest-environment node

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import worker from '../src/index';
import { verifyUser } from '../src/auth';
import type { Env } from '../src/env';

vi.mock('../src/auth', () => ({
  verifyUser: vi.fn(),
}));

const verifyUserMock = vi.mocked(verifyUser);

const ADMIN = 'admin-token';
const MEMBER = 'member-token';
const PENDING_ID = '11111111-1111-4111-8111-111111111111';
const ACTIVE_ID = '22222222-2222-4222-8222-222222222222';

// Keys removed from R2: a deleted account's profile picture goes too
let removedFiles: string[] = [];

const env = {
  FILES: { delete: async (key: string) => void removedFiles.push(key) } as unknown as R2Bucket,
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'test-publishable-key',
  SUPABASE_SECRET_KEY: 'test-secret-key',
  APP_ORIGIN: 'https://example.com',
} as Env;

// Profiles as the database shows them: only admins see other members (RLS)
const profiles = [
  { id: PENDING_ID, status: 'pending' },
  { id: ACTIVE_ID, status: 'active' },
];

let deleted: string[] = [];

async function fakeSupabase(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  const token = new Headers(init?.headers).get('Authorization')?.replace('Bearer ', '');
  if (url.pathname === '/rest/v1/rpc/is_admin') {
    return Response.json(token === ADMIN);
  }
  if (url.pathname === '/rest/v1/profiles') {
    const id = url.searchParams.get('id')?.replace('eq.', '');
    const status = url.searchParams.get('status')?.replace('eq.', '');
    const visible = token === ADMIN ? profiles : [];
    return Response.json(visible.filter((p) => p.id === id && p.status === status).map(({ id }) => ({ id })));
  }
  const userMatch = /^\/auth\/v1\/admin\/users\/(.+)$/.exec(url.pathname);
  if (userMatch && init?.method === 'DELETE' && token === env.SUPABASE_SECRET_KEY) {
    deleted.push(userMatch[1]);
    return new Response(null, { status: 200 });
  }
  return new Response('unexpected request', { status: 500 });
}

function post(path: string): Promise<Response> {
  return worker.fetch(
    new Request(`https://worker.example${path}`, { method: 'POST' }),
    env,
    {} as ExecutionContext,
  );
}

beforeEach(() => {
  deleted = [];
  removedFiles = [];
  vi.stubGlobal('fetch', vi.fn(fakeSupabase));
});

afterEach(() => {
  vi.unstubAllGlobals();
  verifyUserMock.mockReset();
});

describe('POST /members/:id/delete', () => {
  it('lets an admin delete a pending member', async () => {
    verifyUserMock.mockResolvedValue({ userId: 'admin', token: ADMIN });
    const res = await post(`/members/${PENDING_ID}/delete`);
    expect(res.status).toBe(204);
    expect(deleted).toEqual([PENDING_ID]);
    expect(removedFiles).toEqual([`avatars/${PENDING_ID}`]);
  });

  it('refuses members who are not admins', async () => {
    verifyUserMock.mockResolvedValue({ userId: 'member', token: MEMBER });
    const res = await post(`/members/${PENDING_ID}/delete`);
    expect(res.status).toBe(403);
    expect(deleted).toEqual([]);
  });

  it('refuses to delete a member who is not pending', async () => {
    verifyUserMock.mockResolvedValue({ userId: 'admin', token: ADMIN });
    const res = await post(`/members/${ACTIVE_ID}/delete`);
    expect(res.status).toBe(404);
    expect(deleted).toEqual([]);
  });

  it('refuses callers without a valid token', async () => {
    const { HttpError } = await import('../src/http');
    verifyUserMock.mockRejectedValue(new HttpError(401, 'Missing bearer token'));
    const res = await post(`/members/${PENDING_ID}/delete`);
    expect(res.status).toBe(401);
    expect(deleted).toEqual([]);
  });

  it('only accepts a member id that is a UUID', async () => {
    verifyUserMock.mockResolvedValue({ userId: 'admin', token: ADMIN });
    const res = await post('/members/x%26status=eq.active/delete');
    expect(res.status).toBe(404);
    expect(deleted).toEqual([]);
  });
});

describe('POST /account/delete', () => {
  it('still deletes the caller’s own account', async () => {
    verifyUserMock.mockResolvedValue({ userId: ACTIVE_ID, token: MEMBER });
    const res = await post('/account/delete');
    expect(res.status).toBe(204);
    expect(deleted).toEqual([ACTIVE_ID]);
    expect(removedFiles).toEqual([`avatars/${ACTIVE_ID}`]);
  });

  it('does not pass on the auth server’s error text', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => new Response('internal detail', { status: 500 })));
    verifyUserMock.mockResolvedValue({ userId: ACTIVE_ID, token: MEMBER });
    const res = await post('/account/delete');
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain('internal detail');
    expect(log).toHaveBeenCalledWith('Account delete failed', 500, 'internal detail');
    log.mockRestore();
  });
});
