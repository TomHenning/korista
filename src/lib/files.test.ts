import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { SongFile } from '../types/db';

// Mutable auth state, read by the mocked Supabase client
const auth = vi.hoisted(() => ({ token: 'tok' as string | null }));

vi.mock('./supabase', () => ({
  getSupabase: () => ({
    auth: {
      getSession: async () => ({
        data: { session: auth.token ? { access_token: auth.token } : null },
      }),
    },
  }),
}));

type Files = typeof import('./files');

// Every XHR created by the code under test is recorded here
const xhrs: FakeXHR[] = [];

class FakeXHR {
  method = '';
  url = '';
  headers: Record<string, string> = {};
  body: FormData | null = null;
  sent = false;
  status = 0;
  responseText = '';
  upload: { onprogress: ((e: ProgressEvent) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor() {
    xhrs.push(this);
  }

  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }

  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }

  send(body: FormData) {
    this.body = body;
    this.sent = true;
  }
}

// uploadFile awaits the session before creating the XHR, so wait for it
async function nextXhr(): Promise<FakeXHR> {
  await vi.waitFor(() => {
    if (!xhrs[0]?.sent) throw new Error('XHR not sent yet');
  });
  const xhr = xhrs[0];
  if (!xhr) throw new Error('No XHR');
  return xhr;
}

function respond(xhr: FakeXHR, status: number, body: unknown) {
  xhr.status = status;
  xhr.responseText = JSON.stringify(body);
  xhr.onload?.();
}

function fetchResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

function makeFile() {
  return new File(['content'], 'test.pdf', { type: 'application/pdf' });
}

const ROW: SongFile = {
  id: 'file-1',
  created_at: '2030-01-01T00:00:00Z',
  song_id: 'song-1',
  kind: 'score',
  voice_part: null,
  r2_key: 'songs/song-1/uuid-test.pdf',
  filename: 'test.pdf',
  mime: 'application/pdf',
  size_bytes: 12345,
  uploaded_by: 'user-1',
};

// Signed link valid until 2030-01-01T01:00:00Z
const EXP = Math.floor(Date.parse('2030-01-01T01:00:00Z') / 1000);
function linkUrl(id: string, exp: number | null, sig = 'abc') {
  const query = exp === null ? `sig=${sig}` : `exp=${exp}&sig=${sig}`;
  return `https://files.test/files/${id}?${query}`;
}

let files: Files;

beforeEach(async () => {
  auth.token = 'tok';
  xhrs.length = 0;
  vi.stubEnv('VITE_FILES_API_URL', 'https://files.test/');
  vi.stubGlobal('XMLHttpRequest', FakeXHR);
  vi.stubGlobal('fetch', vi.fn());
  // Fresh module per test so the link cache does not leak between tests
  vi.resetModules();
  files = await import('./files');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('uploadFile', () => {
  it('sends POST to /files with the Bearer token and form fields', async () => {
    const file = makeFile();
    const promise = files.uploadFile({ songId: 'song-1', kind: 'score', voicePart: null, file });

    const xhr = await nextXhr();
    expect(xhr.method).toBe('POST');
    expect(xhr.url).toBe('https://files.test/files');
    expect(xhr.headers['Authorization']).toBe('Bearer tok');

    respond(xhr, 201, ROW);
    await expect(promise).resolves.toEqual(ROW);
  });

  it('includes song_id, kind and file in FormData, and voice_part when given', async () => {
    const file = makeFile();
    const promise = files.uploadFile({ songId: 'song-1', kind: 'audio', voicePart: 'T1', file });

    const xhr = await nextXhr();
    const formData = xhr.body;
    expect(formData).toBeInstanceOf(FormData);
    expect(formData?.get('song_id')).toBe('song-1');
    expect(formData?.get('kind')).toBe('audio');
    expect(formData?.get('voice_part')).toBe('T1');
    const sent = formData?.get('file');
    expect(sent).toBeInstanceOf(File);
    expect((sent as File).name).toBe('test.pdf');

    respond(xhr, 201, { ...ROW, kind: 'audio', voice_part: 'T1' });
    await promise;
  });

  it('omits voice_part from FormData when voicePart is null', async () => {
    const promise = files.uploadFile({ songId: 'song-1', kind: 'score', voicePart: null, file: makeFile() });

    const xhr = await nextXhr();
    expect(xhr.body?.has('voice_part')).toBe(false);

    respond(xhr, 201, ROW);
    await promise;
  });

  it('reports upload progress as fractions', async () => {
    const onProgress = vi.fn();
    const promise = files.uploadFile({
      songId: 'song-1',
      kind: 'score',
      voicePart: null,
      file: makeFile(),
      onProgress,
    });

    const xhr = await nextXhr();
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 250, total: 1000 } as ProgressEvent);
    expect(onProgress).toHaveBeenLastCalledWith(0.25);

    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 500, total: 1000 } as ProgressEvent);
    expect(onProgress).toHaveBeenLastCalledWith(0.5);

    respond(xhr, 201, ROW);
    await promise;
  });

  it('ignores progress events where the length is not computable', async () => {
    const onProgress = vi.fn();
    const promise = files.uploadFile({
      songId: 'song-1',
      kind: 'score',
      voicePart: null,
      file: makeFile(),
      onProgress,
    });

    const xhr = await nextXhr();
    xhr.upload.onprogress?.({ lengthComputable: false, loaded: 10, total: 0 } as ProgressEvent);
    expect(onProgress).not.toHaveBeenCalled();

    respond(xhr, 201, ROW);
    await promise;
  });

  it('rejects with the Worker error message on 403', async () => {
    const promise = files.uploadFile({ songId: 'song-1', kind: 'score', voicePart: null, file: makeFile() });

    const xhr = await nextXhr();
    respond(xhr, 403, { error: 'Forbidden: not an editor' });

    await expect(promise).rejects.toThrow('Forbidden: not an editor');
  });

  it('rejects with a generic message on a non-JSON error response', async () => {
    const promise = files.uploadFile({ songId: 'song-1', kind: 'score', voicePart: null, file: makeFile() });

    const xhr = await nextXhr();
    xhr.status = 500;
    xhr.responseText = 'Internal Server Error';
    xhr.onload?.();

    await expect(promise).rejects.toThrow('Request failed (500)');
  });

  it('rejects on network error', async () => {
    const promise = files.uploadFile({ songId: 'song-1', kind: 'score', voicePart: null, file: makeFile() });

    const xhr = await nextXhr();
    xhr.onerror?.();

    await expect(promise).rejects.toThrow('Network error');
  });

  it('rejects with "Not signed in" and sends nothing when there is no session', async () => {
    auth.token = null;
    const promise = files.uploadFile({ songId: 'song-1', kind: 'score', voicePart: null, file: makeFile() });

    await expect(promise).rejects.toThrow('Not signed in');
    expect(xhrs).toHaveLength(0);
  });
});

describe('getFileLink', () => {
  beforeEach(() => {
    // Fake clock at 2030-01-01T00:00Z; link expires at 01:00Z, renewal at 00:50Z
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));
  });

  it('POSTs to /files/:id/link and returns the url', async () => {
    const url = linkUrl('file-1', EXP);
    const mockFetch = vi.fn().mockResolvedValue(fetchResponse(200, { url }));
    vi.stubGlobal('fetch', mockFetch);

    const result = await files.getFileLink('file-1');

    expect(mockFetch).toHaveBeenCalledWith('https://files.test/files/file-1/link', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok' },
    });
    expect(result).toBe(url);
  });

  it('reuses the cached link within the validity period', async () => {
    const mockFetch = vi.fn().mockResolvedValue(fetchResponse(200, { url: linkUrl('file-1', EXP) }));
    vi.stubGlobal('fetch', mockFetch);

    await files.getFileLink('file-1');
    vi.setSystemTime(new Date('2030-01-01T00:40:00Z'));
    await files.getFileLink('file-1');

    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('fetches a new link once the cached one is within 10 minutes of expiry', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(fetchResponse(200, { url: linkUrl('file-1', EXP, 'old') }))
      .mockResolvedValueOnce(fetchResponse(200, { url: linkUrl('file-1', EXP + 3600, 'new') }));
    vi.stubGlobal('fetch', mockFetch);

    await files.getFileLink('file-1');
    expect(mockFetch).toHaveBeenCalledTimes(1);

    vi.setSystemTime(new Date('2030-01-01T00:55:00Z'));
    const url = await files.getFileLink('file-1');

    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(url).toContain('sig=new');
  });

  it('does not cache when the exp parameter is missing', async () => {
    const mockFetch = vi.fn().mockResolvedValue(fetchResponse(200, { url: linkUrl('file-1', null) }));
    vi.stubGlobal('fetch', mockFetch);

    await files.getFileLink('file-1');
    await files.getFileLink('file-1');

    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('rejects with the Worker error message on failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(fetchResponse(404, { error: 'File not found' })));

    await expect(files.getFileLink('file-1')).rejects.toThrow('File not found');
  });

  it('rejects with "Not signed in" and does not call fetch without a session', async () => {
    auth.token = null;
    const mockFetch = vi.fn();
    vi.stubGlobal('fetch', mockFetch);

    await expect(files.getFileLink('file-1')).rejects.toThrow('Not signed in');
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe('deleteFile', () => {
  it('sends DELETE with the Bearer token', async () => {
    const mockFetch = vi.fn().mockResolvedValue(fetchResponse(204, {}));
    vi.stubGlobal('fetch', mockFetch);

    await files.deleteFile('file-1');

    expect(mockFetch).toHaveBeenCalledWith('https://files.test/files/file-1', {
      method: 'DELETE',
      headers: { Authorization: 'Bearer tok' },
    });
  });

  it('removes the cached link so the next getFileLink fetches again', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(fetchResponse(200, { url: linkUrl('file-1', 9999999999, 'first') }))
      .mockResolvedValueOnce(fetchResponse(204, {}))
      .mockResolvedValueOnce(fetchResponse(200, { url: linkUrl('file-1', 9999999999, 'second') }));
    vi.stubGlobal('fetch', mockFetch);

    await files.getFileLink('file-1');
    expect(mockFetch).toHaveBeenCalledTimes(1);

    await files.deleteFile('file-1');
    expect(mockFetch).toHaveBeenCalledTimes(2);

    const url = await files.getFileLink('file-1');
    expect(mockFetch).toHaveBeenCalledTimes(3);
    expect(url).toContain('sig=second');
  });

  it('rejects with the Worker message on 404', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(fetchResponse(404, { message: 'File not found' })));

    await expect(files.deleteFile('file-1')).rejects.toThrow('File not found');
  });
});

describe('humanFileSize', () => {
  it('returns "0 B" for zero or negative values', () => {
    expect(files.humanFileSize(0)).toBe('0 B');
    expect(files.humanFileSize(-100)).toBe('0 B');
  });

  it('formats bytes without decimals', () => {
    expect(files.humanFileSize(512)).toBe('512 B');
    expect(files.humanFileSize(999)).toBe('999 B');
  });

  it('formats kilobytes', () => {
    expect(files.humanFileSize(1000)).toBe('1 KB');
    expect(files.humanFileSize(1200)).toBe('1,2 KB');
  });

  it('formats megabytes with a Norwegian decimal comma', () => {
    expect(files.humanFileSize(1200000)).toBe('1,2 MB');
    expect(files.humanFileSize(1000000)).toBe('1 MB');
  });

  it('formats gigabytes with a Norwegian decimal comma', () => {
    expect(files.humanFileSize(2500000000)).toBe('2,5 GB');
    expect(files.humanFileSize(1000000000)).toBe('1 GB');
  });
});
