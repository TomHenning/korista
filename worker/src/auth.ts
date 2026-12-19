import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { Env } from './env';
import { HttpError } from './http';

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

export async function verifyUser(
  request: Request,
  env: Env,
): Promise<{ userId: string; token: string }> {
  const authHeader = request.headers.get('Authorization');
  const match = authHeader?.match(/^Bearer\s+(.+)$/i);
  if (!match) throw new HttpError(401, 'Missing bearer token');

  const token = match[1];
  const jwksUrl = `${env.SUPABASE_URL}/auth/v1/.well-known/jwks.json`;
  let jwks = jwksCache.get(jwksUrl);
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(jwksUrl));
    jwksCache.set(jwksUrl, jwks);
  }

  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer: `${env.SUPABASE_URL}/auth/v1`,
      audience: 'authenticated',
      requiredClaims: ['exp', 'sub'],
    });
    const userId = payload.sub;
    if (typeof userId !== 'string' || userId === '') {
      throw new HttpError(401, 'Invalid token');
    }
    return { userId, token };
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(401, 'Invalid token');
  }
}
