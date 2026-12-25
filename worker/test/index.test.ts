// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Env } from '../src/env';
import { HttpError } from '../src/http';

vi.mock('../src/files', () => ({
  handleUpload: vi.fn(),
  handleLink: vi.fn(),
  handleDownload: vi.fn(),
  handleDelete: vi.fn(),
  handleReplace: vi.fn(),
}));

vi.mock('../src/avatars', () => ({
  handleAvatarUpload: vi.fn(),
  handleAvatarDelete: vi.fn(),
  handleGoogleAvatar: vi.fn(),
  handleAvatarLinks: vi.fn(async () => new Response('ok')),
  handleAvatarDownload: vi.fn(async () => new Response('ok')),
}));

vi.mock('../src/calendar', () => ({
  handleCalendarFeed: vi.fn(async () => new Response('calendar')),
  handleCalendarRevoke: vi.fn(async () => new Response('revoked')),
  handleCalendarRotate: vi.fn(async () => new Response('rotated')),
  handleCalendarStatus: vi.fn(async () => new Response('status')),
}));

import handler from '../src/index';
import * as files from '../src/files';
import * as avatars from '../src/avatars';
import * as calendar from '../src/calendar';

const mockEnv = {
  FILES: {} as R2Bucket,
  SUPABASE_URL: 'https://test.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'test-key',
  SUPABASE_SECRET_KEY: 'test-secret',
  APP_ORIGIN: 'https://app.example',
  LINK_SECRET: 'test-link-secret',
  HOOK_SECRET: 'test-hook-secret',
  VAPID_PUBLIC_KEY: 'test-vapid-pub',
  PUSH_SECRET: 'test-push-secret',
  VAPID_SUBJECT: 'mailto:test@example.org',
} as Env;

const mockCtx = {
  waitUntil: vi.fn(),
  passThroughOnException: vi.fn(),
} as unknown as ExecutionContext;

const createRequest = (path: string, method: string, headers: Record<string, string> = {}) =>
  new Request(`https://files.example${path}`, { method, headers });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(files.handleUpload).mockResolvedValue(new Response('ok', { status: 200 }));
  vi.mocked(files.handleLink).mockResolvedValue(new Response('ok', { status: 200 }));
  vi.mocked(files.handleDownload).mockResolvedValue(new Response('ok', { status: 200 }));
  vi.mocked(files.handleDelete).mockResolvedValue(new Response('ok', { status: 200 }));
  vi.mocked(files.handleReplace).mockResolvedValue(new Response('ok', { status: 200 }));
});

describe('Worker routing', () => {
  it('POST /files goes to handleUpload', async () => {
    const req = createRequest('/files', 'POST');
    await handler.fetch(req, mockEnv, mockCtx);
    expect(files.handleUpload).toHaveBeenCalledWith(req, mockEnv);
  });

  it('POST /files/abc-123/link goes to handleLink with id', async () => {
    const req = createRequest('/files/abc-123/link', 'POST');
    await handler.fetch(req, mockEnv, mockCtx);
    expect(files.handleLink).toHaveBeenCalledWith(req, mockEnv, 'abc-123');
  });

  it('GET /files/abc-123 goes to handleDownload with id', async () => {
    const req = createRequest('/files/abc-123', 'GET');
    await handler.fetch(req, mockEnv, mockCtx);
    expect(files.handleDownload).toHaveBeenCalledWith(req, mockEnv, 'abc-123');
  });

  it('DELETE /files/abc-123 goes to handleDelete with id', async () => {
    const req = createRequest('/files/abc-123', 'DELETE');
    await handler.fetch(req, mockEnv, mockCtx);
    expect(files.handleDelete).toHaveBeenCalledWith(req, mockEnv, 'abc-123');
  });

  it('POST /files/abc-123/replace goes to handleReplace with id', async () => {
    const req = createRequest('/files/abc-123/replace', 'POST');
    await handler.fetch(req, mockEnv, mockCtx);
    expect(files.handleReplace).toHaveBeenCalledWith(req, mockEnv, 'abc-123');
  });

  it('GET /unknown returns 404', async () => {
    const req = createRequest('/unknown', 'GET');
    const res = await handler.fetch(req, mockEnv, mockCtx);
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body).toEqual({ error: 'Not found' });
  });

  it('OPTIONS /files returns preflight with CORS headers', async () => {
    const req = createRequest('/files', 'OPTIONS');
    const res = await handler.fetch(req, mockEnv, mockCtx);
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://app.example');
  });

  it('HttpError gives correct status and JSON body', async () => {
    vi.mocked(files.handleUpload).mockImplementation(() => {
      throw new HttpError(403, 'Forbidden');
    });
    const req = createRequest('/files', 'POST');
    const res = await handler.fetch(req, mockEnv, mockCtx);
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body).toEqual({ error: 'Forbidden' });
  });

  it('Plain Error gives 500 without internal details', async () => {
    vi.mocked(files.handleUpload).mockImplementation(() => {
      throw new Error('Database connection failed');
    });
    const req = createRequest('/files', 'POST');
    const res = await handler.fetch(req, mockEnv, mockCtx);
    expect(res.status).toBe(500);
    const bodyText = await res.text();
    const body = JSON.parse(bodyText);
    expect(body).toEqual({ error: 'Internal error' });
    expect(bodyText).not.toContain('Database connection failed');
  });

  it('Every response has Access-Control-Allow-Origin header', async () => {
    const req = createRequest('/unknown', 'GET');
    const res = await handler.fetch(req, mockEnv, mockCtx);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://app.example');
  });

  it('Successful handler response has CORS headers', async () => {
    const req = createRequest('/files', 'POST');
    const res = await handler.fetch(req, mockEnv, mockCtx);
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://app.example');
  });

  it('routes authenticated calendar management and tokenized feed requests', async () => {
    const status = createRequest('/calendar-feed/status', 'GET');
    const rotate = createRequest('/calendar-feed', 'POST');
    const revoke = createRequest('/calendar-feed', 'DELETE');
    const feed = createRequest(`/calendar-feed/${'a'.repeat(64)}.ics`, 'GET');

    await handler.fetch(status, mockEnv, mockCtx);
    await handler.fetch(rotate, mockEnv, mockCtx);
    await handler.fetch(revoke, mockEnv, mockCtx);
    await handler.fetch(feed, mockEnv, mockCtx);

    expect(calendar.handleCalendarStatus).toHaveBeenCalledWith(status, mockEnv);
    expect(calendar.handleCalendarRotate).toHaveBeenCalledWith(rotate, mockEnv);
    expect(calendar.handleCalendarRevoke).toHaveBeenCalledWith(revoke, mockEnv);
    expect(calendar.handleCalendarFeed).toHaveBeenCalledWith('a'.repeat(64), mockEnv);
  });

  it('does not cache calendar route errors', async () => {
    const response = await handler.fetch(createRequest('/calendar-feed/not-a-token.ics', 'GET'), mockEnv, mockCtx);
    expect(response.status).toBe(404);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });
});

describe('Worker in the demo', () => {
  const demoEnv = { ...mockEnv, DEMO: 'true' } as Env;

  it.each([
    ['/files', 'POST'],
    ['/files/abc-123/replace', 'POST'],
    ['/files/abc-123', 'DELETE'],
    ['/account/delete', 'POST'],
    ['/members/00000000-0000-4000-8000-000000000001/delete', 'POST'],
    ['/avatar', 'POST'],
    ['/avatar', 'DELETE'],
    ['/avatar/google', 'POST'],
    ['/calendar-feed/status', 'GET'],
    ['/calendar-feed', 'POST'],
    [`/calendar-feed/${'a'.repeat(64)}.ics`, 'GET'],
  ])('refuses %s %s', async (path, method) => {
    const res = await handler.fetch(createRequest(path, method), demoEnv, mockCtx);
    expect(res.status).toBe(403);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://app.example');
    expect(avatars.handleAvatarUpload).not.toHaveBeenCalled();
    expect(avatars.handleAvatarDelete).not.toHaveBeenCalled();
    expect(avatars.handleGoogleAvatar).not.toHaveBeenCalled();
    expect(files.handleUpload).not.toHaveBeenCalled();
    expect(files.handleReplace).not.toHaveBeenCalled();
    expect(files.handleDelete).not.toHaveBeenCalled();
    expect(calendar.handleCalendarStatus).not.toHaveBeenCalled();
    expect(calendar.handleCalendarRotate).not.toHaveBeenCalled();
    expect(calendar.handleCalendarFeed).not.toHaveBeenCalled();
  });

  it('still signs download links and serves files', async () => {
    const link = createRequest('/files/abc-123/link', 'POST');
    await handler.fetch(link, demoEnv, mockCtx);
    expect(files.handleLink).toHaveBeenCalledWith(link, demoEnv, 'abc-123');

    const download = createRequest('/files/abc-123', 'GET');
    await handler.fetch(download, demoEnv, mockCtx);
    expect(files.handleDownload).toHaveBeenCalledWith(download, demoEnv, 'abc-123');
  });

  it('still signs and serves profile pictures', async () => {
    const id = '00000000-0000-4000-8000-000000000001';
    const links = createRequest('/avatars/links', 'POST');
    await handler.fetch(links, demoEnv, mockCtx);
    expect(avatars.handleAvatarLinks).toHaveBeenCalledWith(links, demoEnv);

    const picture = createRequest(`/avatars/${id}`, 'GET');
    await handler.fetch(picture, demoEnv, mockCtx);
    expect(avatars.handleAvatarDownload).toHaveBeenCalledWith(picture, demoEnv, id);
  });
});
