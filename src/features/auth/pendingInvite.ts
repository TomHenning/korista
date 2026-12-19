/**
 * An invite link (/join?code=…) is often opened before the person has an account.
 * Signing in by e-mail link or Google/Microsoft leaves the app and comes back to the
 * front page, so the code is kept on the device until it is used.
 */
const KEY = 'korista-invite-code';

export function normaliseCode(raw: string): string {
  return raw.trim().replace(/\s/g, '').toUpperCase();
}

export function rememberInviteCode(raw: string): void {
  const code = normaliseCode(raw);
  if (!/^[A-Z0-9-]{4,64}$/.test(code)) return;
  try {
    localStorage.setItem(KEY, code);
  } catch {
    // Storage blocked: the code must be typed after signing in.
  }
}

export function readInviteCode(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function forgetInviteCode(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing to do
  }
}
