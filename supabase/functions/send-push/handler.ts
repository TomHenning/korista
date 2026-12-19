// The send-push Edge Function's logic (index.ts runs it on Supabase). Only Web APIs, so the
// tests run it in Node with the same @pushforge/builder that index.ts imports in Deno.

export type SendPushEnv = {
  /** Shared with the files Worker, which sends it in x-push-secret. */
  PUSH_SECRET: string;
  /** The private VAPID key as a JWK (JSON). */
  VAPID_PRIVATE_KEY: string;
  /** The VAPID contact, a mailto: or https: URL. */
  VAPID_SUBJECT: string;
};

export type BuildPushRequest = typeof import('@pushforge/builder').buildPushHTTPRequest;

type Target = { endpoint: string; p256dh: string; auth: string };
type Payload = { title: string; body: string; url: string; tag: string };

const MAX_TARGETS = 1000;

// The browsers' push services, as in the push_subscriptions_endpoint_push_service constraint
// (supabase/migrations/0001_schema.sql): the function never posts anywhere else.
const PUSH_SERVICE =
  /^https:\/\/(fcm\.googleapis\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)\//;

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

/** The targets and payload, or the reason they are refused. */
function readBody(raw: unknown): { targets: Target[]; payload: Payload } | string {
  if (typeof raw !== 'object' || raw === null) return 'invalid body';
  const { targets, payload } = raw as { targets?: unknown; payload?: unknown };

  if (!Array.isArray(targets)) return 'targets must be an array';
  if (targets.length > MAX_TARGETS) return 'too many targets';
  for (const t of targets as unknown[]) {
    const { endpoint, p256dh, auth } = (t ?? {}) as Record<string, unknown>;
    if (!isText(endpoint) || !isText(p256dh) || !isText(auth)) return 'invalid target';
    if (!PUSH_SERVICE.test(endpoint)) return 'endpoint is not a push service';
  }

  if (typeof payload !== 'object' || payload === null) return 'payload must be an object';
  const { title, body, url, tag } = payload as Record<string, unknown>;
  if (!isText(title) || !isText(body) || !isText(url) || !isText(tag)) return 'invalid payload';
  if (title.length > 200 || body.length > 1000) return 'payload too long';
  // A relative app path: the service worker opens it, so never another site.
  if (!url.startsWith('/') || url.startsWith('//')) return 'url must be a path in the app';

  return {
    targets: (targets as Target[]).map(({ endpoint, p256dh, auth }) => ({ endpoint, p256dh, auth })),
    payload: { title, body, url, tag },
  };
}

/**
 * Encrypts the payload for every target and posts it to its push service.
 * Answers {sent, failed, gone}: gone lists endpoints the push service no longer knows (404,
 * 410), which the Worker deletes.
 */
export async function handleSendPush(
  request: Request,
  env: SendPushEnv,
  build: BuildPushRequest,
  send: typeof fetch = fetch,
): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  const secret = request.headers.get('x-push-secret') ?? '';
  if (!env.PUSH_SECRET || !constantTimeEqual(secret, env.PUSH_SECRET)) {
    return json({ error: 'unauthorized' }, 401);
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json({ error: 'invalid json' }, 400);
  }
  const input = readBody(raw);
  if (typeof input === 'string') return json({ error: input }, 400);

  let privateJWK: JsonWebKey;
  try {
    privateJWK = JSON.parse(env.VAPID_PRIVATE_KEY) as JsonWebKey;
  } catch {
    return json({ error: 'push is not configured' }, 500);
  }

  // The builder encodes the payload as JSON itself; public/push-sw.js reads it with data.json().
  const message = {
    payload: input.payload,
    adminContact: env.VAPID_SUBJECT,
    options: { ttl: 86400, urgency: 'normal' as const },
  };
  const statuses = await Promise.all(
    input.targets.map(async ({ endpoint, p256dh, auth }) => {
      try {
        const req = await build({ privateJWK, subscription: { endpoint, keys: { p256dh, auth } }, message });
        // The body is the encrypted message: it must go out byte for byte.
        const res = await send(req.endpoint, {
          method: 'POST',
          headers: req.headers as HeadersInit,
          body: req.body as BodyInit,
        });
        return res.ok ? 'sent' : res.status === 404 || res.status === 410 ? 'gone' : 'failed';
      } catch {
        return 'failed';
      }
    }),
  );

  return json(
    {
      sent: statuses.filter((s) => s === 'sent').length,
      failed: statuses.filter((s) => s === 'failed').length,
      gone: input.targets.filter((_, i) => statuses[i] === 'gone').map((t) => t.endpoint),
    },
    200,
  );
}
