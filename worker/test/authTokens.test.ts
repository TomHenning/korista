// @vitest-environment node
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import type { Env } from '../src/env';
import { verifyUser } from '../src/auth';

// Real tokens and the real jose, with the JWKS served from a stubbed fetch.
const env = { SUPABASE_URL: 'https://tokens.supabase.co' } as unknown as Env;
let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];

beforeAll(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' };
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ keys: [jwk] })));
});

afterEach(() => {
  vi.clearAllMocks();
});

function token(withExp: boolean): Promise<string> {
  const jwt = new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
    .setSubject('u1')
    .setIssuer(`${env.SUPABASE_URL}/auth/v1`)
    .setAudience('authenticated')
    .setIssuedAt();
  return (withExp ? jwt.setExpirationTime('1h') : jwt).sign(privateKey);
}

function request(jwt: string): Request {
  return new Request('https://files.example/files', { headers: { Authorization: `Bearer ${jwt}` } });
}

describe('verifyUser with signed tokens', () => {
  test('accepts a Supabase token', async () => {
    const jwt = await token(true);
    expect(await verifyUser(request(jwt), env)).toEqual({ userId: 'u1', token: jwt });
  });

  test('rejects a token without an expiry time', async () => {
    await expect(verifyUser(request(await token(false)), env)).rejects.toMatchObject({ status: 401 });
  });
});
