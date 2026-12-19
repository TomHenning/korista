import { clearFileLinkCache } from './files';

// Service worker caches that hold one user's data (see runtimeCaching in vite.config.ts).
export const USER_CACHES = ['api', 'files'] as const;

/**
 * Removes everything this browser kept for the signed-in user: API responses and files
 * cached for offline use, and signed file links. Called on sign-out, so the next person
 * on a shared device cannot see the previous user's messages, members or files.
 */
export async function clearUserData(): Promise<void> {
  clearFileLinkCache();
  if (typeof caches === 'undefined') return;
  await Promise.all(USER_CACHES.map((name) => caches.delete(name).catch(() => false)));
}
