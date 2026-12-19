import type { Env } from './env';

export async function signLink(
  env: Env,
  fileId: string,
  now = Date.now(),
): Promise<{ exp: number; sig: string }> {
  const exp = Math.floor(now / 1000) + 12 * 60 * 60;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(env.LINK_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    { name: 'HMAC' },
    key,
    encoder.encode(`${fileId}.${exp}`),
  );
  const sig = Array.from(new Uint8Array(signature))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return { exp, sig };
}

export async function verifyLink(
  env: Env,
  fileId: string,
  exp: number,
  sig: string,
  now = Date.now(),
): Promise<boolean> {
  if (!Number.isFinite(exp)) return false;
  if (exp < Math.floor(now / 1000)) return false;
  if (!/^[a-f0-9]{64}$/.test(sig)) return false;

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(env.LINK_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const expectedSig = await crypto.subtle.sign(
    { name: 'HMAC' },
    key,
    encoder.encode(`${fileId}.${exp}`),
  );
  const expectedHex = Array.from(new Uint8Array(expectedSig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  if (sig.length !== expectedHex.length) return false;
  let accumulator = 0;
  for (let i = 0; i < sig.length; i++) {
    accumulator |= sig.charCodeAt(i) ^ expectedHex.charCodeAt(i);
  }
  return accumulator === 0;
}

export function linkQuery(_fileId: string, exp: number, sig: string): string {
  return `exp=${exp}&sig=${sig}`;
}
