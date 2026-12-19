import type { Env } from './env';
import { verifyUser } from './auth';
import { HttpError, json, corsHeaders } from './http';
import { userRest, serviceRest } from './supabase';
import { signLink, verifyLink, linkQuery } from './links';
import { parseRange } from './range';

const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 MB
const MULTIPART_OVERHEAD = 64 * 1024; // room for the form fields around the file

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'audio/mpeg',
  'audio/mp4',
  'audio/x-m4a',
  'audio/wav',
  'audio/ogg',
  'application/vnd.recordare.musicxml+xml',
  'application/xml',
  'text/xml',
  'image/png',
  'image/jpeg',
]);

const DOWNLOAD_ONLY_MIME_TYPES = new Set([
  'application/vnd.recordare.musicxml+xml',
  'application/xml',
  'text/xml',
]);

type Kind = 'score' | 'audio' | 'lyrics' | 'other';
// A voice part code (table voice_parts); the database checks that it exists.
type VoicePart = string;

interface SongFileRow {
  id: string;
  song_id: string;
  kind: Kind;
  voice_part: VoicePart | null;
  r2_key: string;
  filename: string;
  mime: string;
  size_bytes: number;
  uploaded_by: string;
}

function isKind(value: unknown): value is Kind {
  return value === 'score' || value === 'audio' || value === 'lyrics' || value === 'other';
}

function isVoicePart(value: unknown): value is VoicePart {
  return typeof value === 'string' && /^[A-Z][A-Z0-9]{0,5}$/.test(value);
}

function isSafeId(value: string): boolean {
  return /^[A-Za-z0-9_-]+$/.test(value);
}

function sanitizeFilename(filename: string): string {
  const basename = filename.split(/[/\\]/).pop() ?? filename;
  let safe = '';
  for (const char of basename) {
    safe += /[A-Za-z0-9._-]/.test(char) ? char : '_';
  }
  return safe.slice(0, 100);
}

// The name shown in the app: the uploaded name without folders or control characters.
// Only the storage key needs the safe name; the app shows names as text, never as HTML.
function displayFilename(filename: string): string {
  const basename = filename.split(/[/\\]/).pop() ?? filename;
  return [...basename.replace(/\p{Cc}/gu, '').trim()].slice(0, 100).join('');
}

// Checked before request.formData() so a too-large body is refused without being buffered in memory.
function rejectOversized(request: Request): void {
  const length = request.headers.get('Content-Length');
  if (length !== null && Number(length) > MAX_FILE_SIZE + MULTIPART_OVERHEAD) {
    throw new HttpError(413, 'File too large');
  }
}

// The uploaded file from a form, checked for type and size, with a safe name for the storage key
function readFile(form: FormData): { file: File; mime: string; safeName: string; displayName: string } {
  // @cloudflare/workers-types types FormData.get() as string | null, but file fields arrive as File.
  const file = form.get('file') as unknown as File | string | null;
  // `instanceof File` narrows to never with the Workers types, so check for string/null instead.
  if (file === null || typeof file === 'string') {
    throw new HttpError(400, 'Missing file');
  }
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    throw new HttpError(415, 'Unsupported media type');
  }
  if (file.size > MAX_FILE_SIZE) {
    throw new HttpError(413, 'File too large');
  }
  return { file, mime: file.type, safeName: sanitizeFilename(file.name), displayName: displayFilename(file.name) };
}

export async function handleUpload(request: Request, env: Env): Promise<Response> {
  const { userId, token } = await verifyUser(request, env);
  const rest = userRest(env, token);

  const isEditor = await rest.rpc<boolean>('is_editor', {});
  if (!isEditor) {
    throw new HttpError(403, 'Forbidden');
  }

  rejectOversized(request);
  const form = await request.formData();
  const songId = form.get('song_id');
  const kind = form.get('kind');
  const voicePartRaw = form.get('voice_part');

  if (typeof songId !== 'string' || !isSafeId(songId)) {
    throw new HttpError(400, 'Invalid song_id');
  }
  if (!isKind(kind)) {
    throw new HttpError(400, 'Invalid kind');
  }

  let voicePart: VoicePart | null = null;
  if (voicePartRaw !== null && voicePartRaw !== '') {
    if (!isVoicePart(voicePartRaw)) {
      throw new HttpError(400, 'Invalid voice_part');
    }
    voicePart = voicePartRaw;
  }

  const { file, mime, safeName, displayName } = readFile(form);
  const key = `songs/${songId}/${crypto.randomUUID()}-${safeName}`;

  await env.FILES.put(key, file.stream(), {
    httpMetadata: { contentType: mime },
  });

  try {
    const row = await rest.insert<SongFileRow>('song_files', {
      song_id: songId,
      kind,
      voice_part: voicePart,
      r2_key: key,
      filename: displayName,
      mime,
      size_bytes: file.size,
      uploaded_by: userId,
    });
    return json(env, row, 201);
  } catch (err) {
    await env.FILES.delete(key);
    throw err;
  }
}

async function versionOf(r2Key: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(r2Key));
  return Array.from(new Uint8Array(digest).slice(0, 6), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function handleLink(request: Request, env: Env, id: string): Promise<Response> {
  if (!isSafeId(id)) {
    throw new HttpError(404, 'File not found');
  }
  const { token } = await verifyUser(request, env);

  const rows = await userRest(env, token).select<{ r2_key: string }>(
    'song_files',
    `id=eq.${id}&select=r2_key`,
  );
  const row = rows[0];
  if (!row) {
    throw new HttpError(404, 'File not found');
  }

  const { exp, sig } = await signLink(env, id);
  const query = linkQuery(id, exp, sig);
  // v changes when the file is replaced, so the app's offline cache fetches the new version
  const v = await versionOf(row.r2_key);
  return json(env, { url: `${new URL(request.url).origin}/files/${id}?${query}&v=${v}` });
}

export async function handleDownload(request: Request, env: Env, id: string): Promise<Response> {
  if (!isSafeId(id)) {
    throw new HttpError(404, 'File not found');
  }
  const url = new URL(request.url);
  const exp = Number(url.searchParams.get('exp'));
  const sig = url.searchParams.get('sig') ?? '';

  if (!(await verifyLink(env, id, exp, sig))) {
    throw new HttpError(403, 'Invalid or expired link');
  }

  // The valid signature already proved access, so the service key looks up metadata
  const rows = await serviceRest(env).select<{ r2_key: string; mime: string; size_bytes: number }>(
    'song_files',
    `id=eq.${id}&select=r2_key,mime,size_bytes`,
  );
  const row = rows[0];
  if (!row) {
    throw new HttpError(404, 'File not found');
  }

  const size = row.size_bytes;
  const range = parseRange(request.headers.get('Range'), size);

  if (range === 'invalid') {
    return new Response(null, {
      status: 416,
      headers: {
        'Content-Range': `bytes */${size}`,
        ...corsHeaders(env),
      },
    });
  }

  const object = await env.FILES.get(
    row.r2_key,
    range ? { range: { offset: range.offset, length: range.length } } : undefined,
  );
  if (!object || !('body' in object)) {
    throw new HttpError(404, 'File not found');
  }

  const headers: Record<string, string> = {
    'Content-Type': row.mime,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=86400',
    'Content-Length': String(range ? range.length : size),
    'X-Content-Type-Options': 'nosniff',
    ...corsHeaders(env),
  };
  if (DOWNLOAD_ONLY_MIME_TYPES.has(row.mime)) {
    // XML can carry XHTML with scripts: never render it on the Worker origin.
    headers['Content-Disposition'] = 'attachment';
    headers['Content-Security-Policy'] = "default-src 'none'; sandbox";
  }
  if (object.httpEtag) {
    headers.ETag = object.httpEtag;
  }

  if (range) {
    headers['Content-Range'] = `bytes ${range.offset}-${range.offset + range.length - 1}/${size}`;
    return new Response(object.body, { status: 206, headers });
  }

  return new Response(object.body, { status: 200, headers });
}

export async function handleDelete(request: Request, env: Env, id: string): Promise<Response> {
  if (!isSafeId(id)) {
    throw new HttpError(404, 'File not found');
  }
  const { token } = await verifyUser(request, env);
  const rest = userRest(env, token);

  const isEditor = await rest.rpc<boolean>('is_editor', {});
  if (!isEditor) {
    throw new HttpError(403, 'Forbidden');
  }

  const rows = await rest.select<{ r2_key: string }>('song_files', `id=eq.${id}&select=r2_key`);
  const row = rows[0];
  if (!row) {
    throw new HttpError(404, 'File not found');
  }

  await rest.remove('song_files', `id=eq.${id}`);
  await env.FILES.delete(row.r2_key);

  return new Response(null, { status: 204, headers: corsHeaders(env) });
}

/**
 * Puts a new version in place of a file, keeping its id, so notes drawn on it stay.
 * The new file must have the same type as the old one.
 */
export async function handleReplace(request: Request, env: Env, id: string): Promise<Response> {
  if (!isSafeId(id)) {
    throw new HttpError(404, 'File not found');
  }
  const { userId, token } = await verifyUser(request, env);
  const rest = userRest(env, token);

  const isEditor = await rest.rpc<boolean>('is_editor', {});
  if (!isEditor) {
    throw new HttpError(403, 'Forbidden');
  }

  rejectOversized(request);
  const rows = await rest.select<SongFileRow>('song_files', `id=eq.${id}&select=*`);
  const old = rows[0];
  if (!old) {
    throw new HttpError(404, 'File not found');
  }

  const { file, mime, safeName, displayName } = readFile(await request.formData());
  if (mime !== old.mime) {
    throw new HttpError(415, 'The new file must have the same type as the old one');
  }

  const key = `songs/${old.song_id}/${crypto.randomUUID()}-${safeName}`;
  await env.FILES.put(key, file.stream(), { httpMetadata: { contentType: mime } });

  let row: SongFileRow;
  try {
    // The Worker chose the storage key, not the user, so after the editor check above the
    // service key writes it: signed-in users may only change a file's descriptive fields.
    row = await serviceRest(env).update<SongFileRow>('song_files', `id=eq.${id}`, {
      r2_key: key,
      filename: displayName,
      size_bytes: file.size,
      uploaded_by: userId,
    });
  } catch (err) {
    await env.FILES.delete(key);
    throw err;
  }
  await env.FILES.delete(old.r2_key);
  return json(env, row);
}
