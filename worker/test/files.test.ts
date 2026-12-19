// @vitest-environment node

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { handleUpload, handleLink, handleDownload, handleDelete, handleReplace } from '../src/files';
import { verifyUser } from '../src/auth';
import { signLink } from '../src/links';
import type { Env } from '../src/env';

vi.mock('../src/auth', () => ({
  verifyUser: vi.fn(),
}));

const verifyUserMock = vi.mocked(verifyUser);

const EDITOR_TOKEN = 'editor-token';
const VIEWER_TOKEN = 'viewer-token';
const CONTENT = new TextEncoder().encode('%PDF-1.4 test content');
const CONTENT_SIZE = CONTENT.byteLength;

interface StoredObject {
  bytes: Uint8Array;
  contentType: string;
  etag: string;
}

function streamOf(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

// In-memory R2 bucket
class FakeR2Bucket {
  readonly objects = new Map<string, StoredObject>();
  private counter = 0;

  async put(
    key: string,
    value: ReadableStream<Uint8Array> | Uint8Array,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<void> {
    const bytes =
      value instanceof Uint8Array
        ? value
        : new Uint8Array(await new Response(value).arrayBuffer());
    this.counter += 1;
    this.objects.set(key, {
      bytes,
      contentType: options?.httpMetadata?.contentType ?? 'application/octet-stream',
      etag: `"etag-${this.counter}"`,
    });
  }

  async get(key: string, options?: { range?: { offset: number; length: number } }) {
    const stored = this.objects.get(key);
    if (!stored) return null;
    const range = options?.range;
    const bytes = range
      ? stored.bytes.slice(range.offset, range.offset + range.length)
      : stored.bytes;
    return {
      body: streamOf(bytes),
      size: bytes.byteLength,
      httpEtag: stored.etag,
      httpMetadata: { contentType: stored.contentType },
    };
  }

  async delete(key: string): Promise<void> {
    this.objects.delete(key);
  }
}

let bucket: FakeR2Bucket;
let env: Env;

function createEnv(): Env {
  bucket = new FakeR2Bucket();
  return {
    FILES: bucket as unknown as R2Bucket,
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'test-publishable-key',
    SUPABASE_SECRET_KEY: 'test-secret-key',
    APP_ORIGIN: 'https://example.com',
    LINK_SECRET: 'test-link-secret',
    HOOK_SECRET: 'test-hook-secret',
    VAPID_PUBLIC_KEY: 'test-vapid-public',
    PUSH_SECRET: 'test-push-secret',
    VAPID_SUBJECT: 'test-subject',
  };
}

// In-memory song_files table and fetch log
interface SongFileRow {
  id: string;
  song_id: string;
  kind: string;
  voice_part: string | null;
  r2_key: string;
  filename: string;
  mime: string;
  size_bytes: number;
  uploaded_by: string;
}

let songFiles: SongFileRow[] = [];
let fetchLog: Array<{ method: string; path: string; authorization: string }> = [];
let failNextUpdate = false;

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

// Fake PostgREST: routes by pathname, query in searchParams, editor check by token
async function fakeSupabase(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input));
  const method = init?.method ?? 'GET';
  const headers = (init?.headers ?? {}) as Record<string, string>;
  const authorization = headers.Authorization ?? '';
  fetchLog.push({ method, path: url.pathname, authorization });

  if (url.pathname.endsWith('/rpc/is_editor')) {
    return reply(authorization === `Bearer ${EDITOR_TOKEN}`);
  }

  if (url.pathname.endsWith('/song_files')) {
    const idParam = url.searchParams.get('id');
    const id = idParam ? idParam.replace(/^eq\./, '') : null;

    if (method === 'GET') {
      const rows = id ? songFiles.filter((f) => f.id === id) : songFiles;
      return reply(rows);
    }

    if (method === 'POST') {
      const body = JSON.parse(String(init?.body)) as Omit<SongFileRow, 'id'>;
      const row: SongFileRow = { ...body, id: crypto.randomUUID() };
      songFiles.push(row);
      return reply([row], 201);
    }

    if (method === 'DELETE') {
      songFiles = songFiles.filter((f) => f.id !== id);
      return new Response(null, { status: 204 });
    }

    if (method === 'PATCH') {
      if (failNextUpdate) {
        failNextUpdate = false;
        return reply({ message: 'update failed' }, 500);
      }
      const patch = JSON.parse(String(init?.body)) as Partial<SongFileRow>;
      // Like the database grant: signed-in users may change only these columns of a file
      const userColumns = ['kind', 'voice_part', 'filename'];
      const isService = authorization === `Bearer ${env.SUPABASE_SECRET_KEY}`;
      if (!isService && Object.keys(patch).some((column) => !userColumns.includes(column))) {
        return reply({ code: '42501', message: 'permission denied for table song_files' }, 403);
      }
      const rows = songFiles.filter((f) => f.id === id);
      rows.forEach((f) => Object.assign(f, patch));
      return reply(rows);
    }
  }

  return reply([]);
}

function asEditor(): void {
  verifyUserMock.mockResolvedValue({ userId: 'editor1', token: EDITOR_TOKEN });
}

function asViewer(): void {
  verifyUserMock.mockResolvedValue({ userId: 'user1', token: VIEWER_TOKEN });
}

function uploadRequest(file: File, fields: Record<string, string> = {}): Request {
  const form = new FormData();
  form.append('song_id', fields.song_id ?? 'song1');
  form.append('kind', fields.kind ?? 'score');
  if (fields.voice_part) form.append('voice_part', fields.voice_part);
  form.append('file', file);
  return new Request('https://example.com/files', { method: 'POST', body: form });
}

function addFile(id: string): SongFileRow {
  const row: SongFileRow = {
    id,
    song_id: 'song1',
    kind: 'score',
    voice_part: null,
    r2_key: `songs/song1/${id}-key`,
    filename: 'test.pdf',
    mime: 'application/pdf',
    size_bytes: CONTENT_SIZE,
    uploaded_by: 'editor1',
  };
  songFiles.push(row);
  return row;
}

async function seedObject(row: SongFileRow): Promise<void> {
  await bucket.put(row.r2_key, CONTENT, { httpMetadata: { contentType: 'application/pdf' } });
}

async function signedQuery(id: string, nowMs = Date.now()): Promise<string> {
  const { exp, sig } = await signLink(env, id, nowMs);
  return `exp=${exp}&sig=${sig}`;
}

beforeEach(() => {
  env = createEnv();
  songFiles = [];
  fetchLog = [];
  failNextUpdate = false;
  verifyUserMock.mockReset();
  vi.stubGlobal('fetch', vi.fn(fakeSupabase));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('handleUpload', () => {
  it('rejects non-editor with 403', async () => {
    asViewer();
    const request = uploadRequest(new File(['test'], 'test.pdf', { type: 'application/pdf' }));

    await expect(handleUpload(request, env)).rejects.toMatchObject({ status: 403 });
    expect(bucket.objects.size).toBe(0);
    expect(songFiles).toHaveLength(0);
  });

  it('accepts editor upload and returns 201', async () => {
    asEditor();
    const request = uploadRequest(new File(['test content'], 'test.pdf', { type: 'application/pdf' }));

    const response = await handleUpload(request, env);
    expect(response.status).toBe(201);

    const body = (await response.json()) as SongFileRow;
    expect(body.song_id).toBe('song1');
    expect(body.kind).toBe('score');
    expect(body.filename).toBe('test.pdf');
    expect(body.mime).toBe('application/pdf');
    expect(body.uploaded_by).toBe('editor1');
    expect(songFiles).toHaveLength(1);
    expect(bucket.objects.has(body.r2_key)).toBe(true);
    expect(body.r2_key.startsWith('songs/song1/')).toBe(true);
  });

  it('accepts lyrics as a kind, and refuses an unknown kind with 400', async () => {
    asEditor();
    const lyrics = await handleUpload(
      uploadRequest(new File(['words'], 'tekst.pdf', { type: 'application/pdf' }), { kind: 'lyrics' }),
      env,
    );
    expect(((await lyrics.json()) as SongFileRow).kind).toBe('lyrics');

    const request = uploadRequest(new File(['x'], 'x.pdf', { type: 'application/pdf' }), { kind: 'poster' });
    await expect(handleUpload(request, env)).rejects.toMatchObject({ status: 400 });
  });

  it('rejects wrong MIME type with 415', async () => {
    asEditor();
    const request = uploadRequest(new File(['test'], 'test.exe', { type: 'application/x-msdownload' }));

    await expect(handleUpload(request, env)).rejects.toMatchObject({ status: 415 });
  });

  it('rejects file too large with 413', async () => {
    asEditor();
    const big = new Uint8Array(50 * 1024 * 1024 + 1);
    const request = uploadRequest(new File([big], 'large.pdf', { type: 'application/pdf' }));

    await expect(handleUpload(request, env)).rejects.toMatchObject({ status: 413 });
  });

  it('keeps the uploaded name for display and a safe name in the storage key', async () => {
    asEditor();
    const request = uploadRequest(new File(['test'], 'Vær så snill (1).pdf', { type: 'application/pdf' }));

    const response = await handleUpload(request, env);
    const body = (await response.json()) as SongFileRow;
    expect(body.filename).toBe('Vær så snill (1).pdf');
    expect(body.r2_key).toMatch(/^songs\/song1\/[0-9a-f-]+-V_r_s__snill__1_\.pdf$/);
  });

  it('drops folders and control characters from the display name', async () => {
    asEditor();
    const request = uploadRequest(new File(['test'], '../../etc/ny\u0007\tfil.pdf', { type: 'application/pdf' }));

    const response = await handleUpload(request, env);
    const body = (await response.json()) as SongFileRow;
    expect(body.filename).toBe('nyfil.pdf');
    expect(body.r2_key).toMatch(/^songs\/song1\/[0-9a-f-]+-ny__fil\.pdf$/);
  });

  it('refuses an oversized Content-Length with 413 before reading the body', async () => {
    asEditor();
    const form = new FormData();
    form.append('song_id', 'song1');
    form.append('kind', 'score');
    form.append('file', new File(['test'], 'test.pdf', { type: 'application/pdf' }));
    const request = new Request('https://example.com/files', {
      method: 'POST',
      body: form,
      headers: { 'Content-Length': String(50 * 1024 * 1024 + 64 * 1024 + 1) },
    });

    await expect(handleUpload(request, env)).rejects.toMatchObject({ status: 413 });
    expect(bucket.objects.size).toBe(0);
    expect(songFiles).toHaveLength(0);
    expect(fetchLog.some((c) => c.method === 'POST' && c.path.endsWith('/song_files'))).toBe(false);
  });

  it('accepts a request with Content-Length exactly at the limit', async () => {
    asEditor();
    const form = new FormData();
    form.append('song_id', 'song1');
    form.append('kind', 'score');
    form.append('file', new File(['test'], 'test.pdf', { type: 'application/pdf' }));
    const request = new Request('https://example.com/files', {
      method: 'POST',
      body: form,
      headers: { 'Content-Length': String(50 * 1024 * 1024 + 64 * 1024) },
    });

    const response = await handleUpload(request, env);
    expect(response.status).toBe(201);
  });
});

describe('handleLink', () => {
  it('returns 404 for non-existent file', async () => {
    asViewer();
    const request = new Request('https://example.com/files/nonexistent/link', { method: 'POST' });

    await expect(handleLink(request, env, 'nonexistent')).rejects.toMatchObject({ status: 404 });
  });

  it('returns a signed URL with exp and sig for an existing file', async () => {
    asViewer();
    addFile('file1');
    const request = new Request('https://example.com/files/file1/link', { method: 'POST' });

    const response = await handleLink(request, env, 'file1');
    expect(response.status).toBe(200);

    const body = (await response.json()) as { url: string };
    const url = new URL(body.url);
    expect(url.origin).toBe('https://example.com');
    expect(url.pathname).toBe('/files/file1');
    expect(url.searchParams.get('exp')).toMatch(/^\d+$/);
    expect(url.searchParams.get('sig')).toMatch(/^[a-f0-9]{64}$/);
    expect(url.searchParams.get('v')).toMatch(/^[a-f0-9]{12}$/);
  });

  it('gives a new version in the link after the file is replaced', async () => {
    const row = addFile('file1');
    await seedObject(row);
    const versionNow = async () => {
      asViewer();
      const res = await handleLink(new Request('https://example.com/files/file1/link', { method: 'POST' }), env, 'file1');
      return new URL(((await res.json()) as { url: string }).url).searchParams.get('v');
    };
    const before = await versionNow();

    asEditor();
    const form = new FormData();
    form.append('file', new File(['%PDF-1.4 v2'], 'v2.pdf', { type: 'application/pdf' }));
    await handleReplace(new Request('https://example.com/files/file1/replace', { method: 'POST', body: form }), env, 'file1');

    expect(await versionNow()).not.toBe(before);
  });
});

describe('handleDownload', () => {
  it('rejects expired link with 403', async () => {
    const row = addFile('file1');
    await seedObject(row);
    const thirteenHoursAgo = Date.now() - 13 * 60 * 60 * 1000;
    const query = await signedQuery('file1', thirteenHoursAgo);
    const request = new Request(`https://example.com/files/file1?${query}`);

    await expect(handleDownload(request, env, 'file1')).rejects.toMatchObject({ status: 403 });
  });

  it('rejects bad signature with 403', async () => {
    const row = addFile('file1');
    await seedObject(row);
    const query = await signedQuery('file1');
    const forged = query.replace(/sig=[a-f0-9]+/, `sig=${'0'.repeat(64)}`);
    const request = new Request(`https://example.com/files/file1?${forged}`);

    await expect(handleDownload(request, env, 'file1')).rejects.toMatchObject({ status: 403 });
  });

  it('returns 200 with full file for valid link', async () => {
    const row = addFile('file1');
    await seedObject(row);
    const query = await signedQuery('file1');
    const request = new Request(`https://example.com/files/file1?${query}`);

    const response = await handleDownload(request, env, 'file1');
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('application/pdf');
    expect(response.headers.get('Content-Length')).toBe(String(CONTENT_SIZE));
    expect(response.headers.get('Accept-Ranges')).toBe('bytes');
    expect(response.headers.get('Cache-Control')).toBe('private, max-age=86400');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(CONTENT);
  });

  it('sends nosniff and shows a PDF inline', async () => {
    const row = addFile('file1');
    await seedObject(row);
    const response = await handleDownload(
      new Request(`https://example.com/files/file1?${await signedQuery('file1')}`),
      env,
      'file1',
    );
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(response.headers.get('Content-Disposition')).toBeNull();
  });

  it('serves XML as a sandboxed attachment, never inline', async () => {
    const row = addFile('xml1');
    row.mime = 'application/vnd.recordare.musicxml+xml';
    await seedObject(row);
    const response = await handleDownload(
      new Request(`https://example.com/files/xml1?${await signedQuery('xml1')}`),
      env,
      'xml1',
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Disposition')).toBe('attachment');
    expect(response.headers.get('Content-Security-Policy')).toContain('sandbox');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });

  it('returns 206 with Content-Range for valid Range header', async () => {
    const row = addFile('file1');
    await seedObject(row);
    const query = await signedQuery('file1');
    const request = new Request(`https://example.com/files/file1?${query}`, {
      headers: { Range: 'bytes=0-3' },
    });

    const response = await handleDownload(request, env, 'file1');
    expect(response.status).toBe(206);
    expect(response.headers.get('Content-Range')).toBe(`bytes 0-3/${CONTENT_SIZE}`);
    expect(response.headers.get('Content-Length')).toBe('4');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(CONTENT.slice(0, 4));
  });

  it('returns 416 for unsatisfiable Range', async () => {
    const row = addFile('file1');
    await seedObject(row);
    const query = await signedQuery('file1');
    const request = new Request(`https://example.com/files/file1?${query}`, {
      headers: { Range: 'bytes=99999-' },
    });

    const response = await handleDownload(request, env, 'file1');
    expect(response.status).toBe(416);
    expect(response.headers.get('Content-Range')).toBe(`bytes */${CONTENT_SIZE}`);
  });

  it('serves a file through a link returned by handleLink', async () => {
    asViewer();
    const row = addFile('file1');
    await seedObject(row);

    const linkResponse = await handleLink(
      new Request('https://example.com/files/file1/link', { method: 'POST' }),
      env,
      'file1',
    );
    const { url } = (await linkResponse.json()) as { url: string };

    const response = await handleDownload(new Request(url), env, 'file1');
    expect(response.status).toBe(200);
  });
});

describe('handleDelete', () => {
  it('rejects non-editor with 403 and keeps the row', async () => {
    asViewer();
    const row = addFile('file1');
    await seedObject(row);
    const request = new Request('https://example.com/files/file1', { method: 'DELETE' });

    await expect(handleDelete(request, env, 'file1')).rejects.toMatchObject({ status: 403 });
    expect(songFiles).toHaveLength(1);
    expect(bucket.objects.has(row.r2_key)).toBe(true);
  });

  it('returns 404 for non-existent file', async () => {
    asEditor();
    const request = new Request('https://example.com/files/nonexistent', { method: 'DELETE' });

    await expect(handleDelete(request, env, 'nonexistent')).rejects.toMatchObject({ status: 404 });
  });

  it('deletes row and object and returns 204', async () => {
    asEditor();
    const row = addFile('file1');
    await seedObject(row);
    const request = new Request('https://example.com/files/file1', { method: 'DELETE' });

    const response = await handleDelete(request, env, 'file1');
    expect(response.status).toBe(204);
    expect(songFiles.find((f) => f.id === 'file1')).toBeUndefined();
    expect(bucket.objects.has(row.r2_key)).toBe(false);
    expect(
      fetchLog.some((c) => c.method === 'DELETE' && c.path.endsWith('/song_files')),
    ).toBe(true);
  });
});

describe('handleReplace', () => {
  function replaceRequest(id: string, file: File): Request {
    const form = new FormData();
    form.append('file', file);
    return new Request(`https://example.com/files/${id}/replace`, { method: 'POST', body: form });
  }
  const newPdf = () => new File(['%PDF-1.4 version 2'], 'Score v2.pdf', { type: 'application/pdf' });

  it('rejects non-editor with 403 and keeps the file', async () => {
    const row = addFile('f1');
    await seedObject(row);
    asViewer();
    await expect(handleReplace(replaceRequest('f1', newPdf()), env, 'f1')).rejects.toMatchObject({ status: 403 });
    expect(songFiles[0]?.r2_key).toBe(row.r2_key);
    expect(bucket.objects.size).toBe(1);
  });

  it('returns 404 for a file that does not exist', async () => {
    asEditor();
    await expect(handleReplace(replaceRequest('missing', newPdf()), env, 'missing')).rejects.toMatchObject({ status: 404 });
  });

  it('refuses a file of another type with 415', async () => {
    const row = addFile('f1');
    await seedObject(row);
    asEditor();
    const mp3 = new File(['ID3'], 'song.mp3', { type: 'audio/mpeg' });
    await expect(handleReplace(replaceRequest('f1', mp3), env, 'f1')).rejects.toMatchObject({ status: 415 });
    expect(songFiles[0]?.r2_key).toBe(row.r2_key);
    expect([...bucket.objects.keys()]).toEqual([row.r2_key]);
  });

  it('keeps the id, stores the new version and removes the old one', async () => {
    const row = addFile('f1');
    const oldKey = row.r2_key;
    await seedObject(row);
    asEditor();

    const res = await handleReplace(replaceRequest('f1', newPdf()), env, 'f1');
    expect(res.status).toBe(200);
    const body = (await res.json()) as SongFileRow;
    expect(body.id).toBe('f1');
    expect(body.filename).toBe('Score v2.pdf');
    expect(body.r2_key).toMatch(/^songs\/song1\/.+-Score_v2\.pdf$/);
    expect(bucket.objects.has(oldKey)).toBe(false);
    expect(new TextDecoder().decode(bucket.objects.get(body.r2_key)?.bytes)).toBe('%PDF-1.4 version 2');
  });

  it('keeps the old version when the database update fails', async () => {
    const row = addFile('f1');
    await seedObject(row);
    asEditor();
    failNextUpdate = true;

    await expect(handleReplace(replaceRequest('f1', newPdf()), env, 'f1')).rejects.toMatchObject({ status: 500 });
    expect([...bucket.objects.keys()]).toEqual([row.r2_key]);
  });

  it('refuses an oversized Content-Length with 413 and keeps the old version', async () => {
    const row = addFile('f1');
    await seedObject(row);
    asEditor();
    const form = new FormData();
    form.append('file', new File(['%PDF-1.4 big'], 'big.pdf', { type: 'application/pdf' }));
    const request = new Request('https://example.com/files/f1/replace', {
      method: 'POST',
      body: form,
      headers: { 'Content-Length': String(50 * 1024 * 1024 + 64 * 1024 + 1) },
    });

    await expect(handleReplace(request, env, 'f1')).rejects.toMatchObject({ status: 413 });
    expect(songFiles[0]?.r2_key).toBe(row.r2_key);
    expect([...bucket.objects.keys()]).toEqual([row.r2_key]);
  });
});
