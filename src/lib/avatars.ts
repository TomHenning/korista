import { useEffect, useState } from 'react';
import { getSupabase } from './supabase';

/**
 * Profile pictures. The files Worker stores them (worker/src/avatars.ts) and hands out signed
 * links to the members who may see them; profiles.avatar_version says a member has one.
 */

/** Side of the stored square picture: sharp at the sizes the app shows, and small. */
const SIZE = 256;
/** Larger photos than this are refused before decoding, so a phone does not stall. */
export const AVATAR_INPUT_MAX_BYTES = 20 * 1024 * 1024;
// Links are renewed this long before the Worker says they expire
const RENEWAL_MARGIN_MS = 10 * 60 * 1000;

function baseUrl(): string {
  return (import.meta.env.VITE_FILES_API_URL ?? '').replace(/\/+$/, '');
}

async function authorization(): Promise<string> {
  const { data } = await getSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Not signed in');
  return `Bearer ${token}`;
}

async function call(method: string, path: string, body?: BodyInit, type?: string): Promise<Response> {
  const headers: Record<string, string> = { Authorization: await authorization() };
  if (type) headers['Content-Type'] = type;
  const res = await fetch(`${baseUrl()}${path}`, { method, headers, body });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res;
}

/**
 * The picture as a centred square of SIZE px, in WebP (JPEG where the browser cannot write
 * WebP). Drawing it anew also leaves out its metadata, such as where a photo was taken.
 */
export async function resizeAvatar(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No canvas');
  context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  bitmap.close();

  const encode = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85));
  const webp = await encode('image/webp');
  const picture = webp?.type === 'image/webp' ? webp : await encode('image/jpeg');
  if (!picture) throw new Error('Could not encode the picture');
  return picture;
}

export async function uploadAvatar(picture: Blob): Promise<void> {
  await call('POST', '/avatar', picture, picture.type);
}

/** Copies the picture of the member's Google account (their own choice, never automatic). */
export async function copyGooglePicture(): Promise<void> {
  await call('POST', '/avatar/google');
}

export async function removeAvatar(): Promise<void> {
  await call('DELETE', '/avatar');
}

// Signed links by member and picture version, asked for in batches: a message list or
// member list needs many at once, and one request serves them all.
const links = new Map<string, { url: string; renewAt: number }>();
let waiting = new Map<string, ((url: string | null) => void)[]>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function cacheKey(userId: string, version: string): string {
  return `${userId}:${version}`;
}

function cachedLink(userId: string, version: string): string | null {
  const hit = links.get(cacheKey(userId, version));
  return hit && hit.renewAt > Date.now() ? hit.url : null;
}

async function flush(): Promise<void> {
  const batch = waiting;
  waiting = new Map();
  flushTimer = null;
  let found: Record<string, string> = {};
  try {
    const res = await call('POST', '/avatars/links', JSON.stringify({ ids: [...batch.keys()] }), 'application/json');
    found = ((await res.json()) as { links: Record<string, string> }).links;
  } catch {
    // Offline or refused: the initials show instead
  }
  for (const [userId, resolvers] of batch) {
    const url = found[userId] ?? null;
    if (url) {
      const exp = Number(new URL(url).searchParams.get('exp')) * 1000;
      const version = new URL(url).searchParams.get('v') ?? '';
      links.set(cacheKey(userId, version), { url, renewAt: exp - RENEWAL_MARGIN_MS });
    }
    for (const resolve of resolvers) resolve(url);
  }
}

function avatarLink(userId: string, version: string): Promise<string | null> {
  const cached = cachedLink(userId, version);
  if (cached) return Promise.resolve(cached);
  return new Promise((resolve) => {
    waiting.set(userId, [...(waiting.get(userId) ?? []), resolve]);
    flushTimer ??= setTimeout(() => void flush(), 0);
  });
}

/** A link to the member's picture, or null while loading, without a picture or offline. */
export function useAvatarUrl(userId: string | null | undefined, version: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(() => (userId && version ? cachedLink(userId, version) : null));
  useEffect(() => {
    if (!userId || !version) {
      setUrl(null);
      return;
    }
    let cancelled = false;
    void avatarLink(userId, version).then((link) => {
      if (!cancelled) setUrl(link);
    });
    return () => {
      cancelled = true;
    };
  }, [userId, version]);
  return url;
}
