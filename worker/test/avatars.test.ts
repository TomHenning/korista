// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AVATAR_MAX_BYTES,
  googlePictureUrl,
  handleAvatarDelete,
  handleAvatarDownload,
  handleAvatarLinks,
  handleAvatarUpload,
  handleGoogleAvatar,
} from '../src/avatars';
import { verifyUser } from '../src/auth';
import { HttpError } from '../src/http';
import type { Env } from '../src/env';

vi.mock('../src/auth', () => ({ verifyUser: vi.fn() }));
const verifyUserMock = vi.mocked(verifyUser);

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const HIDDEN = '33333333-3333-4333-8333-333333333333';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const WEBP = new Uint8Array([...new TextEncoder().encode('RIFF'), 0, 0, 0, 0, ...new TextEncoder().encode('WEBPVP8 ')]);
const SVG = new TextEncoder().encode('<svg onload="alert(1)"/>');

const objects = new Map<string, { bytes: Uint8Array; contentType: string }>();
const env = {
  FILES: {
    async put(key: string, bytes: Uint8Array, opts: { httpMetadata: { contentType: string } }) {
      objects.set(key, { bytes, contentType: opts.httpMetadata.contentType });
    },
    async get(key: string) {
      const o = objects.get(key);
      return o ? { body: new Blob([o.bytes]).stream(), httpMetadata: { contentType: o.contentType } } : null;
    },
    async delete(key: string) {
      objects.delete(key);
    },
  } as unknown as R2Bucket,
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'publishable',
  SUPABASE_SECRET_KEY: 'secret',
  APP_ORIGIN: 'https://app.example',
  LINK_SECRET: 'link-secret',
} as Env;

// Profiles as the database has them; the caller's token decides what RLS lets it read
let versions: Record<string, string | null> = {};
let patches: { id: string; key: string; patch: Record<string, unknown> }[] = [];
let googlePicture: string | undefined;
let pictureFetches: string[] = [];

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  const headers = new Headers(init?.headers);
  const token = headers.get('Authorization')?.replace('Bearer ', '');
  if (url.hostname.endsWith('googleusercontent.com')) {
    pictureFetches.push(url.href);
    return new Response(JPEG);
  }
  if (url.pathname === '/rest/v1/rpc/is_active') return Response.json(token === 'active');
  if (url.pathname === '/auth/v1/user') {
    return Response.json({ identities: [{ provider: 'google', identity_data: { avatar_url: googlePicture } }] });
  }
  if (url.pathname === '/rest/v1/profiles' && init?.method === 'PATCH') {
    const id = url.searchParams.get('id')!.replace('eq.', '');
    patches.push({ id, key: headers.get('apikey')!, patch: JSON.parse(String(init.body)) });
    versions[id] = JSON.parse(String(init.body)).avatar_version;
    return Response.json([{ id }]);
  }
  if (url.pathname === '/rest/v1/profiles') {
    const ids = url.searchParams.get('id')!.replace(/^in\.\(|\)$/g, '').split(',');
    const visible = token === 'active' ? ids.filter((id) => id !== HIDDEN) : [];
    return Response.json(
      visible.filter((id) => versions[id]).map((id) => ({ id, avatar_version: versions[id] })),
    );
  }
  return new Response('unexpected', { status: 500 });
}

function request(path: string, method: string, body?: BodyInit, headers: Record<string, string> = {}): Request {
  return new Request(`https://files.example${path}`, { method, body, headers });
}

async function status(p: Promise<Response>): Promise<number> {
  try {
    return (await p).status;
  } catch (e) {
    if (e instanceof HttpError) return e.status;
    throw e;
  }
}

beforeEach(() => {
  objects.clear();
  versions = { [ME]: null, [OTHER]: 'v-other', [HIDDEN]: 'v-hidden' };
  patches = [];
  pictureFetches = [];
  googlePicture = 'https://lh3.googleusercontent.com/a/ABC123=s96-c';
  verifyUserMock.mockResolvedValue({ userId: ME, token: 'active' });
  vi.stubGlobal('fetch', vi.fn(fakeFetch));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('uploading a profile picture', () => {
  it('stores a JPEG or WebP picture and gives the profile a new version, with the service key', async () => {
    const res = await handleAvatarUpload(request('/avatar', 'POST', JPEG), env);
    expect(res.status).toBe(200);
    expect(objects.get(`avatars/${ME}`)?.contentType).toBe('image/jpeg');
    expect(patches).toEqual([{ id: ME, key: 'secret', patch: { avatar_version: expect.any(String) } }]);

    await handleAvatarUpload(request('/avatar', 'POST', WEBP), env);
    expect(objects.get(`avatars/${ME}`)?.contentType).toBe('image/webp');
    expect(patches[1].patch.avatar_version).not.toBe(patches[0].patch.avatar_version);
  });

  it('judges the type by the bytes, so an SVG sent as an image is refused', async () => {
    const req = request('/avatar', 'POST', SVG, { 'Content-Type': 'image/jpeg' });
    expect(await status(handleAvatarUpload(req, env))).toBe(415);
    expect(objects.size).toBe(0);
  });

  it('refuses a picture over the size limit, by header or by what arrives', async () => {
    const big = new Uint8Array(AVATAR_MAX_BYTES + 1);
    big.set(JPEG);
    expect(await status(handleAvatarUpload(request('/avatar', 'POST', big), env))).toBe(413);
    const lying = request('/avatar', 'POST', big, { 'Content-Length': '10' });
    expect(await status(handleAvatarUpload(lying, env))).toBe(413);
    expect(objects.size).toBe(0);
  });

  it('is only for active members', async () => {
    verifyUserMock.mockResolvedValue({ userId: ME, token: 'pending' });
    expect(await status(handleAvatarUpload(request('/avatar', 'POST', JPEG), env))).toBe(403);
    expect(objects.size).toBe(0);
  });
});

describe('removing the profile picture', () => {
  it('deletes the picture and clears the version', async () => {
    await handleAvatarUpload(request('/avatar', 'POST', JPEG), env);
    const res = await handleAvatarDelete(request('/avatar', 'DELETE'), env);
    expect(res.status).toBe(204);
    expect(objects.size).toBe(0);
    expect(patches.at(-1)).toEqual({ id: ME, key: 'secret', patch: { avatar_version: null } });
  });
});

describe('the Google picture', () => {
  it('asks Google for 256 px and accepts only Google’s picture server', () => {
    expect(googlePictureUrl('https://lh3.googleusercontent.com/a/ABC=s96-c')).toBe(
      'https://lh3.googleusercontent.com/a/ABC=s256-c',
    );
    expect(googlePictureUrl('https://lh3.googleusercontent.com/a/ABC')).toBe(
      'https://lh3.googleusercontent.com/a/ABC=s256-c',
    );
    expect(googlePictureUrl('http://lh3.googleusercontent.com/a/ABC')).toBeNull();
    expect(googlePictureUrl('https://evil.example/googleusercontent.com/a')).toBeNull();
    expect(googlePictureUrl('https://googleusercontent.com.evil.example/a')).toBeNull();
    expect(googlePictureUrl('https://169.254.169.254/latest')).toBeNull();
    expect(googlePictureUrl(42)).toBeNull();
  });

  it('copies the picture of the Google account', async () => {
    const res = await handleGoogleAvatar(request('/avatar/google', 'POST'), env);
    expect(res.status).toBe(200);
    expect(pictureFetches).toEqual(['https://lh3.googleusercontent.com/a/ABC123=s256-c']);
    expect(objects.get(`avatars/${ME}`)?.contentType).toBe('image/jpeg');
  });

  it('fetches nothing for an address that is not Google’s', async () => {
    googlePicture = 'https://internal.example/secret';
    expect(await status(handleGoogleAvatar(request('/avatar/google', 'POST'), env))).toBe(404);
    expect(pictureFetches).toEqual([]);
  });
});

describe('links to pictures', () => {
  async function links(ids: unknown): Promise<Record<string, string>> {
    const res = await handleAvatarLinks(request('/avatars/links', 'POST', JSON.stringify({ ids })), env);
    return ((await res.json()) as { links: Record<string, string> }).links;
  }

  it('signs links only for members the caller may see who have a picture', async () => {
    const result = await links([ME, OTHER, HIDDEN]);
    expect(Object.keys(result)).toEqual([OTHER]);
    expect(result[OTHER]).toMatch(new RegExp(`^https://files.example/avatars/${OTHER}\\?exp=\\d+&sig=[0-9a-f]{64}&v=v-other$`));

    verifyUserMock.mockResolvedValue({ userId: ME, token: 'pending' });
    expect(await links([OTHER])).toEqual({});
  });

  it('accepts only a list of member ids', async () => {
    expect(await status(handleAvatarLinks(request('/avatars/links', 'POST', JSON.stringify({ ids: ['x);--'] })), env))).toBe(400);
    expect(await status(handleAvatarLinks(request('/avatars/links', 'POST', 'not json'), env))).toBe(400);
  });

  it('serves a picture for a valid link only, with headers that keep it a picture', async () => {
    objects.set(`avatars/${OTHER}`, { bytes: JPEG, contentType: 'image/jpeg' });
    const url = (await links([OTHER]))[OTHER];
    const { pathname, search } = new URL(url);

    const res = await handleAvatarDownload(request(pathname + search, 'GET'), env, OTHER);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/jpeg');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Content-Security-Policy')).toContain('sandbox');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(JPEG);

    // The same signature does not open another member's picture
    expect(await status(handleAvatarDownload(request(`/avatars/${ME}${search}`, 'GET'), env, ME))).toBe(403);
    expect(await status(handleAvatarDownload(request(`/avatars/${OTHER}?exp=1&sig=00`, 'GET'), env, OTHER))).toBe(403);
  });
});
