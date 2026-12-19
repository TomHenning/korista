import type { Env } from './env';
import { verifyUser } from './auth';
import { HttpError, json, corsHeaders } from './http';
import { userRest, serviceRest } from './supabase';
import { signLink, verifyLink, linkQuery } from './links';

// The app scales pictures to 256 px before sending them (src/lib/avatars.ts); this is room enough.
export const AVATAR_MAX_BYTES = 200 * 1024;
const MAX_LINKS = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function avatarKey(userId: string): string {
  return `avatars/${userId}`;
}

// Signed links for pictures use their own name space, so one can never open a song file
function linkName(userId: string): string {
  return `avatar:${userId}`;
}

/** The picture's type from its first bytes; the type the browser claims is not trusted. */
function imageType(bytes: Uint8Array): string | null {
  const starts = (sig: number[], at = 0) => sig.every((b, i) => bytes[at + i] === b);
  if (starts([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  return null;
}

/** Reads a body, but stops at the size limit instead of buffering whatever is sent. */
async function readLimited(body: ReadableStream<Uint8Array> | null, sizeHint: string | null): Promise<Uint8Array> {
  if (sizeHint !== null && Number(sizeHint) > AVATAR_MAX_BYTES) {
    throw new HttpError(413, 'Picture too large');
  }
  if (!body) throw new HttpError(400, 'Missing picture');
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > AVATAR_MAX_BYTES) {
      await reader.cancel();
      throw new HttpError(413, 'Picture too large');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes;
}

async function requireActive(request: Request, env: Env): Promise<{ userId: string; token: string }> {
  const user = await verifyUser(request, env);
  if (!(await userRest(env, user.token).rpc<boolean>('is_active', {}))) {
    throw new HttpError(403, 'Only active members have a profile picture');
  }
  return user;
}

/** Stores a checked picture and gives the profile a new version, so apps fetch it again. */
async function store(env: Env, userId: string, bytes: Uint8Array): Promise<Response> {
  const type = imageType(bytes);
  if (!type) throw new HttpError(415, 'The picture must be JPEG, PNG or WebP');
  await env.FILES.put(avatarKey(userId), bytes, { httpMetadata: { contentType: type } });
  const version = crypto.randomUUID().slice(0, 8);
  await serviceRest(env).update('profiles', `id=eq.${userId}`, { avatar_version: version });
  return json(env, { version });
}

export async function handleAvatarUpload(request: Request, env: Env): Promise<Response> {
  const { userId } = await requireActive(request, env);
  const bytes = await readLimited(request.body, request.headers.get('Content-Length'));
  return store(env, userId, bytes);
}

export async function handleAvatarDelete(request: Request, env: Env): Promise<Response> {
  const { userId } = await verifyUser(request, env);
  await serviceRest(env).update('profiles', `id=eq.${userId}`, { avatar_version: null });
  await env.FILES.delete(avatarKey(userId));
  return new Response(null, { status: 204, headers: corsHeaders(env) });
}

/** Google's address for the picture, asked at a size that fits, or null when it is not Google's. */
export function googlePictureUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  // Only Google's picture server: the Worker must not fetch addresses a user could choose
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.googleusercontent.com')) return null;
  url.search = '';
  url.hash = '';
  // Google's size option follows the last '=': s256-c is 256 px, cropped square
  url.pathname = url.pathname.replace(/=[^/=]*$/, '') + '=s256-c';
  return url.href;
}

/** Copies the picture of the member's Google account, once, on their request. */
export async function handleGoogleAvatar(request: Request, env: Env): Promise<Response> {
  const { userId, token } = await requireActive(request, env);
  const res = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new HttpError(502, 'Could not read the account');
  const user = (await res.json()) as {
    identities?: { provider?: string; identity_data?: Record<string, unknown> }[];
  };
  // identity_data comes from Google; user_metadata is not used, since members can change it
  const google = user.identities?.find((i) => i.provider === 'google')?.identity_data;
  const url = googlePictureUrl(google?.avatar_url ?? google?.picture);
  if (!url) throw new HttpError(404, 'No Google picture');

  const picture = await fetch(url, { redirect: 'error' });
  if (!picture.ok) throw new HttpError(502, 'Could not fetch the Google picture');
  const bytes = await readLimited(picture.body, picture.headers.get('Content-Length'));
  return store(env, userId, bytes);
}

/** Signed links to the pictures of the given members that the caller may see. */
export async function handleAvatarLinks(request: Request, env: Env): Promise<Response> {
  const { token } = await verifyUser(request, env);
  const body = (await request.json().catch(() => null)) as { ids?: unknown } | null;
  const ids = body?.ids;
  if (!Array.isArray(ids) || ids.length > MAX_LINKS || !ids.every((id) => typeof id === 'string' && UUID.test(id))) {
    throw new HttpError(400, 'Invalid ids');
  }
  if (ids.length === 0) return json(env, { links: {} });

  // The caller's own token: the profiles RLS decides whose pictures they may see
  const rows = await userRest(env, token).select<{ id: string; avatar_version: string }>(
    'profiles',
    `id=in.(${ids.join(',')})&avatar_version=not.is.null&select=id,avatar_version`,
  );
  const origin = new URL(request.url).origin;
  const links: Record<string, string> = {};
  for (const row of rows) {
    const { exp, sig } = await signLink(env, linkName(row.id));
    links[row.id] = `${origin}/avatars/${row.id}?${linkQuery(row.id, exp, sig)}&v=${encodeURIComponent(row.avatar_version)}`;
  }
  return json(env, { links });
}

export async function handleAvatarDownload(request: Request, env: Env, userId: string): Promise<Response> {
  if (!UUID.test(userId)) throw new HttpError(404, 'Picture not found');
  const url = new URL(request.url);
  const exp = Number(url.searchParams.get('exp'));
  const sig = url.searchParams.get('sig') ?? '';
  if (!(await verifyLink(env, linkName(userId), exp, sig))) {
    throw new HttpError(403, 'Invalid or expired link');
  }

  const object = await env.FILES.get(avatarKey(userId));
  if (!object || !('body' in object)) throw new HttpError(404, 'Picture not found');
  const stored = object.httpMetadata?.contentType ?? '';
  return new Response(object.body, {
    headers: {
      'Content-Type': ['image/jpeg', 'image/png', 'image/webp'].includes(stored) ? stored : 'application/octet-stream',
      // v in the link changes with each new picture, so a day's cache is safe
      'Cache-Control': 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      ...corsHeaders(env),
    },
  });
}
