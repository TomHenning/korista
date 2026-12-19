// @vitest-environment node
import { describe, expect, test, vi, beforeEach, afterEach } from 'vitest';
import { jwtVerify } from 'jose';
import type { Env } from '../src/env';
import { corsHeaders, error, json, preflight, HttpError } from '../src/http';
import { verifyLink, signLink, linkQuery } from '../src/links';
import { verifyUser } from '../src/auth';
import { userRest, serviceRest } from '../src/supabase';

vi.mock('jose', () => ({
  createRemoteJWKSet: vi.fn(() => ({})),
  jwtVerify: vi.fn(),
}));

const mockEnv = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'pub',
  SUPABASE_SECRET_KEY: 'sec',
  APP_ORIGIN: 'https://app.example',
  LINK_SECRET: 'test-secret',
  HOOK_SECRET: 'h',
  VAPID_PUBLIC_KEY: 'v',
  PUSH_SECRET: 'test-push-secret',
  VAPID_SUBJECT: 'mailto:a@b.c',
} as unknown as Env;

const NOW = 1_700_000_000_000;
const HOUR_MS = 3600 * 1000;

describe('links.ts', () => {
  test('verifyLink accepts a fresh link', async () => {
    const { exp, sig } = await signLink(mockEnv, 'file-1', NOW);
    expect(await verifyLink(mockEnv, 'file-1', exp, sig, NOW)).toBe(true);
  });

  test('verifyLink rejects an expired link', async () => {
    const { exp, sig } = await signLink(mockEnv, 'file-1', NOW);
    expect(await verifyLink(mockEnv, 'file-1', exp, sig, NOW + 13 * HOUR_MS)).toBe(false);
  });

  test('verifyLink rejects a tampered fileId', async () => {
    const { exp, sig } = await signLink(mockEnv, 'file-1', NOW);
    expect(await verifyLink(mockEnv, 'file-2', exp, sig, NOW)).toBe(false);
  });

  test('verifyLink rejects a tampered sig', async () => {
    const { exp, sig } = await signLink(mockEnv, 'file-1', NOW);
    const first = sig[0] === '0' ? '1' : '0';
    const tampered = first + sig.slice(1);
    expect(await verifyLink(mockEnv, 'file-1', exp, tampered, NOW)).toBe(false);
  });

  test('linkQuery returns exp and sig parameters', () => {
    expect(linkQuery('file-1', 1234, 'abcdef')).toBe('exp=1234&sig=abcdef');
  });
});

describe('http.ts', () => {
  test('corsHeaders exposes the app origin', () => {
    expect(corsHeaders(mockEnv)['Access-Control-Allow-Origin']).toBe('https://app.example');
  });

  test('json sets CORS and content type and serialises the body', async () => {
    const res = json(mockEnv, { a: 1 });
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://app.example');
    expect(res.headers.get('Content-Type')).toBe('application/json');
    expect(await res.json()).toEqual({ a: 1 });
  });

  test('error returns status, message and CORS header', async () => {
    const res = error(mockEnv, 404, 'nope');
    expect(res.status).toBe(404);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://app.example');
    expect(await res.json()).toEqual({ error: 'nope' });
  });

  test('preflight returns 204 with CORS header', () => {
    const res = preflight(mockEnv);
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://app.example');
  });
});

describe('auth.ts', () => {
  beforeEach(() => {
    vi.mocked(jwtVerify).mockReset();
  });

  test('rejects with 401 when the Authorization header is missing', async () => {
    const req = new Request('https://files.example/files', { headers: {} });
    await expect(verifyUser(req, mockEnv)).rejects.toMatchObject({ status: 401 });
  });

  test('rejects with 401 when the header is not a Bearer token', async () => {
    const req = new Request('https://files.example/files', {
      headers: { Authorization: 'Basic abc' },
    });
    await expect(verifyUser(req, mockEnv)).rejects.toMatchObject({ status: 401 });
  });

  test('rejects with 401 when jwtVerify fails', async () => {
    vi.mocked(jwtVerify).mockRejectedValue(new Error('bad signature'));
    const req = new Request('https://files.example/files', {
      headers: { Authorization: 'Bearer abc' },
    });
    await expect(verifyUser(req, mockEnv)).rejects.toMatchObject({ status: 401 });
  });

  test('returns userId and token on success', async () => {
    vi.mocked(jwtVerify).mockResolvedValue({ payload: { sub: 'u1' } } as never);
    const req = new Request('https://files.example/files', {
      headers: { Authorization: 'Bearer abc' },
    });
    expect(await verifyUser(req, mockEnv)).toEqual({ userId: 'u1', token: 'abc' });
  });
});

describe('supabase.ts', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function headersOf(callIndex = 0): Headers {
    const init = fetchMock.mock.calls[callIndex][1] as RequestInit;
    return new Headers(init.headers);
  }

  test('userRest rpc calls the function with publishable key and user token', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(42), { status: 200 }));
    const result = await userRest(mockEnv, 'tok').rpc<number>('is_editor', {});
    expect(result).toBe(42);
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url.endsWith('/rest/v1/rpc/is_editor')).toBe(true);
    expect(headersOf().get('apikey')).toBe('pub');
    expect(headersOf().get('Authorization')).toBe('Bearer tok');
  });

  test('serviceRest select uses the secret key for both headers', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify([]), { status: 200 }));
    await serviceRest(mockEnv).select('profiles', 'id=eq.1');
    expect(headersOf().get('apikey')).toBe('sec');
    expect(headersOf().get('Authorization')).toBe('Bearer sec');
  });

  test('userRest insert returns the first row and asks for representation', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify([{ id: '1' }]), { status: 201 }));
    const row = await userRest(mockEnv, 'tok').insert<{ id: string }>('songs', { title: 'T' });
    expect(row).toEqual({ id: '1' });
    expect(headersOf().get('Prefer')).toBe('return=representation');
  });

  test('a 403 from PostgREST becomes HttpError 403 with its message', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ message: 'denied' }), { status: 403 }));
    await expect(userRest(mockEnv, 'tok').select('songs', 'id=eq.1')).rejects.toThrow(
      new HttpError(403, 'denied'),
    );
  });

  test('a 5xx gives a generic message and logs the details', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ message: 'relation "song_files" does not exist' }), { status: 500 }),
    );
    await expect(userRest(mockEnv, 'tok').select('songs', 'id=eq.1')).rejects.toThrow(
      new HttpError(500, 'Database error'),
    );
    expect(log).toHaveBeenCalledWith('Supabase request failed', 500, 'relation "song_files" does not exist');
  });

  test('a 400 keeps its status', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ message: 'bad' }), { status: 400 }));
    await expect(userRest(mockEnv, 'tok').select('songs', 'id=eq.1')).rejects.toThrow(
      new HttpError(400, 'bad'),
    );
  });
});
