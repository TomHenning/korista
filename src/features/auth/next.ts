/**
 * Where to go after signing in. Only paths inside the app are allowed, so a link like
 * /login?next=https://evil.example cannot send a member to another site.
 */
export function safeNext(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) {
    return '/';
  }
  return raw;
}
