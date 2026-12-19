import { getSupabase } from './supabase';
import type { FileKind, SongFile } from '../types/db';

// In-memory cache for signed file links, keyed by file id
interface LinkCacheEntry {
  url: string;
  expiresAt: number;
}
const linkCache = new Map<string, LinkCacheEntry>();

// Renewal margin: a link is refetched 10 minutes before the Worker says it expires
const RENEWAL_MARGIN_MS = 600000;

const SIZE_FORMATTER = new Intl.NumberFormat('nb-NO', { maximumFractionDigits: 1 });

// Base URL of the files Worker, read at call time, without trailing slash
function getBaseUrl(): string {
  const rawUrl = import.meta.env.VITE_FILES_API_URL;
  if (!rawUrl) return '';
  return rawUrl.replace(/\/+$/, '');
}

// Current user's access token, or throw if not signed in
async function getAccessToken(): Promise<string> {
  const { data } = await getSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Not signed in');
  return token;
}

// Build an Error from a failed Worker response: JSON `error` or `message`, else a generic text
function parseErrorResponse(status: number, responseText: string): Error {
  try {
    const body = JSON.parse(responseText);
    const message = body.error || body.message;
    if (message) return new Error(message);
  } catch {
    // Not JSON or no message field
  }
  return new Error(`Request failed (${status})`);
}

/**
 * Upload a file (PDF score or audio track) to the files Worker.
 * Uses XMLHttpRequest so that upload progress can be reported.
 */
export async function uploadFile({
  songId,
  kind,
  voicePart,
  file,
  onProgress,
}: {
  songId: string;
  kind: FileKind;
  voicePart?: string | null;
  file: File;
  onProgress?: (fraction: number) => void;
}): Promise<SongFile> {
  const token = await getAccessToken();
  const base = getBaseUrl();

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${base}/files`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);

    const formData = new FormData();
    formData.append('song_id', songId);
    formData.append('kind', kind);
    if (voicePart) {
      formData.append('voice_part', voicePart);
    }
    formData.append('file', file);

    if (onProgress) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) {
          onProgress(e.loaded / e.total);
        }
      };
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as SongFile);
        } catch {
          reject(new Error('Invalid JSON response'));
        }
      } else {
        reject(parseErrorResponse(xhr.status, xhr.responseText));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error'));
    };

    xhr.send(formData);
  });
}

/** Put a new version in place of a file; its id, and so the notes on it, stay. */
export async function replaceFile(fileId: string, file: File): Promise<SongFile> {
  const token = await getAccessToken();
  const form = new FormData();
  form.append('file', file);
  const response = await fetch(`${getBaseUrl()}/files/${encodeURIComponent(fileId)}/replace`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const text = await response.text();
  if (!response.ok) {
    throw parseErrorResponse(response.status, text);
  }
  linkCache.delete(fileId);
  return JSON.parse(text) as SongFile;
}

/** Forget all signed links (on sign-out, so the next user starts clean). */
export function clearFileLinkCache(): void {
  linkCache.clear();
}

/**
 * Get a signed link to download or stream a file.
 * Links are reused until 10 minutes before their expiry.
 */
export async function getFileLink(fileId: string): Promise<string> {
  const token = await getAccessToken();
  const base = getBaseUrl();

  const cached = linkCache.get(fileId);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.url;
  }

  const response = await fetch(`${base}/files/${encodeURIComponent(fileId)}/link`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!response.ok) {
    const text = await response.text();
    throw parseErrorResponse(response.status, text);
  }

  const data = (await response.json()) as { url: string };
  const url = data.url;

  // The signed URL carries its expiry as unix seconds in `exp`.
  // Without a valid `exp`, do not cache at all.
  const exp = Number(new URL(url).searchParams.get('exp'));
  if (Number.isFinite(exp) && exp > 0) {
    linkCache.set(fileId, { url, expiresAt: exp * 1000 - RENEWAL_MARGIN_MS });
  }

  return url;
}

/**
 * Delete a file from the files Worker and drop its cached link.
 */
export async function deleteFile(fileId: string): Promise<void> {
  const token = await getAccessToken();
  const base = getBaseUrl();

  const response = await fetch(`${base}/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!response.ok) {
    const text = await response.text();
    throw parseErrorResponse(response.status, text);
  }

  linkCache.delete(fileId);
}

/**
 * Format a byte count with decimal units (1 KB = 1000 B), Norwegian decimal comma.
 * Example: 1200000 -> "1,2 MB".
 */
export function humanFileSize(bytes: number): string {
  if (!(bytes > 0)) return '0 B';

  const units = ['B', 'KB', 'MB', 'GB'];
  let index = 0;
  let value = bytes;
  // Step up one unit at a time; avoids Math.log10 rounding issues at powers of 1000
  while (value >= 1000 && index < units.length - 1) {
    value /= 1000;
    index++;
  }

  if (index === 0) {
    return `${Math.round(value)} B`;
  }
  return `${SIZE_FORMATTER.format(value)} ${units[index]}`;
}
