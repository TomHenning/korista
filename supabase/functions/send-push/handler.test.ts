// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { buildPushHTTPRequest } from '@pushforge/builder';
import { handleSendPush, type SendPushEnv, type BuildPushRequest } from './handler';

type Result = { sent: number; failed: number; gone: string[] };

function makeRequest(
  method: string,
  body: unknown,
  secretHeader?: string,
): Request {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
  };
  if (secretHeader !== undefined) {
    headers['x-push-secret'] = secretHeader;
  }
  const init: RequestInit = {
    method,
    headers,
  };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
  }
  return new Request('https://push.example/send', init);
}

const validEnv: SendPushEnv = {
  PUSH_SECRET: 'test-secret',
  VAPID_PRIVATE_KEY: JSON.stringify({
    kty: 'EC',
    crv: 'P-256',
    x: 'x',
    y: 'y',
    d: 'd',
  }),
  VAPID_SUBJECT: 'mailto:admin@example.org',
};

const validPayload = {
  title: 'Hello',
  body: 'World',
  url: '/some/path',
  tag: 'tag1',
};

function makeValidTarget(endpoint: string) {
  return {
    endpoint,
    p256dh: 'p256dh',
    auth: 'auth',
  };
}

describe('handleSendPush', () => {
  it('rejects non‑POST methods', async () => {
    const req = makeRequest('GET', undefined);
    const fakeBuild = vi.fn();
    const fakeSend = vi.fn();
    const resp = await handleSendPush(req, validEnv, fakeBuild as unknown as BuildPushRequest, fakeSend);
    expect(resp.status).toBe(405);
    expect(fakeBuild).not.toHaveBeenCalled();
    expect(fakeSend).not.toHaveBeenCalled();
  });

  it('rejects missing secret header', async () => {
    const req = makeRequest('POST', { targets: [], payload: validPayload });
    const resp = await handleSendPush(req, validEnv, vi.fn() as any, vi.fn() as any);
    expect(resp.status).toBe(401);
  });

  it('rejects wrong secret header', async () => {
    const req = makeRequest('POST', { targets: [], payload: validPayload }, 'wrong-secret');
    const resp = await handleSendPush(req, validEnv, vi.fn() as any, vi.fn() as any);
    expect(resp.status).toBe(401);
  });

  it('rejects when env secret is empty', async () => {
    const env = { ...validEnv, PUSH_SECRET: '' };
    const req = makeRequest('POST', { targets: [], payload: validPayload }, '');
    const resp = await handleSendPush(req, env, vi.fn() as any, vi.fn() as any);
    expect(resp.status).toBe(401);
  });

  it('rejects invalid JSON', async () => {
    const badReq = new Request('https://push.example/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-push-secret': validEnv.PUSH_SECRET },
      body: 'not json',
    });
    const resp = await handleSendPush(badReq, validEnv, vi.fn() as any, vi.fn() as any);
    expect(resp.status).toBe(400);
  });

  it('rejects non‑array targets', async () => {
    const req = makeRequest('POST', { targets: {}, payload: validPayload }, validEnv.PUSH_SECRET);
    const resp = await handleSendPush(req, validEnv, vi.fn() as any, vi.fn() as any);
    expect(resp.status).toBe(400);
  });

  it('rejects too many targets', async () => {
    const many = Array.from({ length: 1001 }, (_, i) => makeValidTarget(`https://fcm.googleapis.com/fcm/send/${i}`));
    const req = makeRequest('POST', { targets: many, payload: validPayload }, validEnv.PUSH_SECRET);
    const resp = await handleSendPush(req, validEnv, vi.fn() as any, vi.fn() as any);
    expect(resp.status).toBe(400);
  });

  it('rejects target with empty endpoint', async () => {
    const bad = [{ endpoint: '', p256dh: 'a', auth: 'b' }];
    const req = makeRequest('POST', { targets: bad, payload: validPayload }, validEnv.PUSH_SECRET);
    const resp = await handleSendPush(req, validEnv, vi.fn() as any, vi.fn() as any);
    expect(resp.status).toBe(400);
  });

  it('rejects target with non‑string p256dh', async () => {
    const bad = [{ endpoint: 'https://fcm.googleapis.com/fcm/send/1', p256dh: 123 as any, auth: 'b' }];
    const req = makeRequest('POST', { targets: bad, payload: validPayload }, validEnv.PUSH_SECRET);
    const resp = await handleSendPush(req, validEnv, vi.fn() as any, vi.fn() as any);
    expect(resp.status).toBe(400);
  });

  it('rejects endpoint not matching allowed push services', async () => {
    const bad = [{ endpoint: 'https://evil.example.com/abc', p256dh: 'a', auth: 'b' }];
    const req = makeRequest('POST', { targets: bad, payload: validPayload }, validEnv.PUSH_SECRET);
    const resp = await handleSendPush(req, validEnv, vi.fn() as any, vi.fn() as any);
    expect(resp.status).toBe(400);
  });

  it('rejects http (non‑https) endpoint', async () => {
    const bad = [{ endpoint: 'http://fcm.googleapis.com/fcm/send/1', p256dh: 'a', auth: 'b' }];
    const req = makeRequest('POST', { targets: bad, payload: validPayload }, validEnv.PUSH_SECRET);
    const resp = await handleSendPush(req, validEnv, vi.fn() as any, vi.fn() as any);
    expect(resp.status).toBe(400);
  });

  it('rejects payload with non‑string title', async () => {
    const req = makeRequest(
      'POST',
      { targets: [], payload: { ...validPayload, title: 123 as any } },
      validEnv.PUSH_SECRET,
    );
    const resp = await handleSendPush(req, validEnv, vi.fn() as any, vi.fn() as any);
    expect(resp.status).toBe(400);
  });

  it('rejects title longer than 200 chars', async () => {
    const long = 'a'.repeat(201);
    const req = makeRequest(
      'POST',
      { targets: [], payload: { ...validPayload, title: long } },
      validEnv.PUSH_SECRET,
    );
    const resp = await handleSendPush(req, validEnv, vi.fn() as any, vi.fn() as any);
    expect(resp.status).toBe(400);
  });

  it('rejects body longer than 1000 chars', async () => {
    const long = 'b'.repeat(1001);
    const req = makeRequest(
      'POST',
      { targets: [], payload: { ...validPayload, body: long } },
      validEnv.PUSH_SECRET,
    );
    const resp = await handleSendPush(req, validEnv, vi.fn() as any, vi.fn() as any);
    expect(resp.status).toBe(400);
  });

  it('rejects url not starting with a single slash', async () => {
    const badUrls = ['https://evil.com', '//evil.com', 'no/slash'];
    for (const u of badUrls) {
      const req = makeRequest(
        'POST',
        { targets: [], payload: { ...validPayload, url: u } },
        validEnv.PUSH_SECRET,
      );
      const resp = await handleSendPush(req, validEnv, vi.fn() as any, vi.fn() as any);
      expect(resp.status).toBe(400);
    }
  });

  it('fails with 500 when VAPID key is not JSON', async () => {
    const env = { ...validEnv, VAPID_PRIVATE_KEY: 'not json' };
    const req = makeRequest('POST', { targets: [], payload: validPayload }, validEnv.PUSH_SECRET);
    const resp = await handleSendPush(req, env, vi.fn() as any, vi.fn() as any);
    expect(resp.status).toBe(500);
  });

  it('counts sent, failed and gone correctly', async () => {
    const targets = [
      makeValidTarget('https://fcm.googleapis.com/fcm/send/sent'),
      makeValidTarget('https://fcm.googleapis.com/fcm/send/fail'),
      makeValidTarget('https://fcm.googleapis.com/fcm/send/gone'),
    ];
    const fakeBuild = vi.fn(async (arg: { subscription: { endpoint: string } }) => ({
      endpoint: arg.subscription.endpoint,
      headers: new Headers(),
      body: 'body',
    }));
    const fakeSend = vi.fn(async (url: string) => {
      if (url.includes('/sent')) return new Response(null, { status: 201 });
      if (url.includes('/fail')) return new Response(null, { status: 500 });
      if (url.includes('/gone')) return new Response(null, { status: 410 });
      return new Response(null, { status: 200 });
    });
    const req = makeRequest('POST', { targets, payload: validPayload }, validEnv.PUSH_SECRET);
    const resp = await handleSendPush(req, validEnv, fakeBuild as any, fakeSend as unknown as typeof fetch);
    expect(resp.status).toBe(200);
    const data = (await resp.json()) as Result;
    expect(data).toEqual({
      sent: 1,
      failed: 1,
      gone: ['https://fcm.googleapis.com/fcm/send/gone'],
    });
  });

  it('does not stop other targets when one throws', async () => {
    const targets = [
      makeValidTarget('https://fcm.googleapis.com/fcm/send/bad'),
      makeValidTarget('https://fcm.googleapis.com/fcm/send/good1'),
      makeValidTarget('https://fcm.googleapis.com/fcm/send/good2'),
    ];
    const fakeBuild = vi.fn(async (arg: any) => {
      if (arg.subscription.endpoint.includes('bad')) {
        throw new Error('build failed');
      }
      return {
        endpoint: arg.subscription.endpoint,
        headers: new Headers(),
        body: 'body',
      };
    });
    const fakeSend = vi.fn(async () => new Response(null, { status: 201 }));
    const req = makeRequest('POST', { targets, payload: validPayload }, validEnv.PUSH_SECRET);
    const resp = await handleSendPush(req, validEnv, fakeBuild as any, fakeSend);
    const data = (await resp.json()) as Result;
    expect(data.sent).toBe(2);
    expect(data.failed).toBe(1);
    expect(data.gone).toEqual([]);
  });

  it('passes correct arguments to buildPushHTTPRequest', async () => {
    const target = makeValidTarget('https://fcm.googleapis.com/fcm/send/one');
    const fakeBuild = vi.fn(async () => ({
      endpoint: target.endpoint,
      headers: new Headers(),
      body: 'body',
    }));
    const fakeSend = vi.fn(async () => new Response(null, { status: 201 }));
    const req = makeRequest('POST', { targets: [target], payload: validPayload }, validEnv.PUSH_SECRET);
    await handleSendPush(req, validEnv, fakeBuild as any, fakeSend);
    expect(fakeBuild).toHaveBeenCalledWith(
      expect.objectContaining({
        privateJWK: JSON.parse(validEnv.VAPID_PRIVATE_KEY),
        subscription: {
          endpoint: target.endpoint,
          keys: { p256dh: target.p256dh, auth: target.auth },
        },
        message: {
          payload: validPayload,
          adminContact: validEnv.VAPID_SUBJECT,
          options: { ttl: 86400, urgency: 'normal' },
        },
      }),
    );
  });

  it('calls fetch with correct parameters', async () => {
    const target = makeValidTarget('https://fcm.googleapis.com/fcm/send/one');
    const fakeBuild = vi.fn(async () => ({
      endpoint: target.endpoint,
      headers: new Headers({ authorization: 'vapid something' }),
      body: 'body',
    }));
    const fakeSend = vi.fn(async () => new Response(null, { status: 201 }));
    const req = makeRequest('POST', { targets: [target], payload: validPayload }, validEnv.PUSH_SECRET);
    await handleSendPush(req, validEnv, fakeBuild as any, fakeSend);
    expect(fakeSend).toHaveBeenCalledWith(
      target.endpoint,
      expect.objectContaining({
        method: 'POST',
        headers: expect.any(Headers),
        body: 'body',
      }),
    );
  });

  it('sends an encrypted message that the subscriber decrypts to the payload (real @pushforge/builder)', async () => {
    const vapid = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'])) as CryptoKeyPair;
    const env: SendPushEnv = {
      PUSH_SECRET: 'test-secret',
      VAPID_PRIVATE_KEY: JSON.stringify(await crypto.subtle.exportKey('jwk', vapid.privateKey)),
      VAPID_SUBJECT: 'mailto:admin@example.org',
    };
    const subscriber = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
    const subscriberPublic = new Uint8Array(await crypto.subtle.exportKey('raw', subscriber.publicKey));
    const authSecret = crypto.getRandomValues(new Uint8Array(16));
    const target = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/real',
      p256dh: Buffer.from(subscriberPublic).toString('base64url'),
      auth: Buffer.from(authSecret).toString('base64url'),
    };
    const fakeSend = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 201 }));

    const req = makeRequest('POST', { targets: [target], payload: validPayload }, env.PUSH_SECRET);
    const resp = await handleSendPush(req, env, buildPushHTTPRequest as BuildPushRequest, fakeSend as unknown as typeof fetch);

    expect(await resp.json()).toEqual({ sent: 1, failed: 0, gone: [] });
    const [url, init] = fakeSend.mock.calls[0]!;
    expect(url).toBe(target.endpoint);
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('authorization')).toMatch(/^vapid /);
    const headers = new Headers(init.headers);
    const body = new Uint8Array(await new Response(init.body).arrayBuffer());
    const plain = await decryptWebPush(body, headers, subscriber.privateKey, subscriberPublic, authSecret);
    expect(JSON.parse(plain)).toEqual(validPayload);
  });
});

/**
 * Decrypts a Web Push message as the subscriber's browser does, in the aesgcm encoding that
 * @pushforge/builder uses: the salt and the server's public key come in the headers.
 */
async function decryptWebPush(
  body: Uint8Array<ArrayBuffer>,
  headers: Headers,
  subscriberPrivate: CryptoKey,
  subscriberPublic: Uint8Array<ArrayBuffer>,
  authSecret: Uint8Array<ArrayBuffer>,
): Promise<string> {
  expect(headers.get('content-encoding')).toBe('aesgcm');
  const fromHeader = (name: string, field: string) =>
    Uint8Array.from(Buffer.from(/=(.+)$/.exec(headers.get(name)!.split(';').find((p) => p.trim().startsWith(field))!)![1]!, 'base64url'));
  const salt = fromHeader('encryption', 'salt=');
  const serverPublic = fromHeader('crypto-key', 'dh=');

  const serverKey = await crypto.subtle.importKey('raw', serverPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: serverKey }, subscriberPrivate, 256);
  const hkdf = async (key: BufferSource, saltBytes: BufferSource, info: BufferSource, bytes: number) =>
    new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-256', salt: saltBytes, info },
        await crypto.subtle.importKey('raw', key, 'HKDF', false, ['deriveBits']),
        bytes * 8,
      ),
    );
  const text = (value: string) => new TextEncoder().encode(value);
  const context = new Uint8Array([...text('P-256\0'), 0, 65, ...subscriberPublic, 0, 65, ...serverPublic]);
  const ikm = await hkdf(shared, authSecret, text('Content-Encoding: auth\0'), 32);
  const cek = await hkdf(ikm, salt, new Uint8Array([...text('Content-Encoding: aesgcm\0'), ...context]), 16);
  const nonce = await hkdf(ikm, salt, new Uint8Array([...text('Content-Encoding: nonce\0'), ...context]), 12);

  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const padded = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, aesKey, body));
  // Two bytes of padding length, then the padding, then the message.
  const padding = (padded[0]! << 8) | padded[1]!;
  return new TextDecoder().decode(padded.slice(2 + padding));
}
