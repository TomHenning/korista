// @vitest-environment node

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { runDailyJobs } from '../src/cron';
import type { Env } from '../src/env';
import type { PushPayload, PushTarget } from '../src/push';

// Fake R2 bucket: objects live in a Map so tests can inspect keys directly.
function createFakeBucket() {
  const store = new Map<string, string>();
  return {
    store,
    async put(key: string, value: string) {
      store.set(key, value);
    },
    async get(key: string) {
      const value = store.get(key);
      if (value === undefined) {
        return null;
      }
      return {
        text: async () => value,
        json: async () => JSON.parse(value),
      };
    },
    async head(key: string) {
      return store.has(key) ? {} : null;
    },
    async list(options: { prefix?: string }) {
      const prefix = options.prefix ?? '';
      const objects = [...store.keys()]
        .filter((key) => key.startsWith(prefix))
        .map((key) => ({ key }));
      return { objects, truncated: false, cursor: undefined };
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
}

type FakeBucket = ReturnType<typeof createFakeBucket>;

function buildEnv(bucket: FakeBucket): Env {
  return {
    FILES: bucket as unknown as R2Bucket,
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'pub-key',
    SUPABASE_SECRET_KEY: 'secret',
    APP_ORIGIN: 'https://example.com',
    LINK_SECRET: 'link-secret',
    HOOK_SECRET: 'hook',
    VAPID_PUBLIC_KEY: 'pub',
    PUSH_SECRET: 'push-secret',
    VAPID_SUBJECT: 'mailto:a@example.org',
  } as Env;
}

const EVENT_START = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();

function jsonResponse(data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

// Route fetch by URL. Returns a NEW Response on every call.
function rowsFor(url: string): unknown {
  if (url.includes('/rest/v1/events')) {
    return [{ id: 'e1', title: 'Øvelse', starts_at: EVENT_START }];
  }
  if (url.includes('/rest/v1/profiles')) {
    return [{ id: 'u1', full_name: 'Kari' }];
  }
  if (url.includes('/rest/v1/push_subscriptions')) {
    return [{ user_id: 'u1', endpoint: 'https://push.example/a', p256dh: 'p', auth: 'a' }];
  }
  if (url.includes('/rest/v1/')) {
    return [];
  }
  throw new Error(`unexpected request to ${url}`);
}

const SEND_PUSH_URL = 'https://example.supabase.co/functions/v1/send-push';

// The send-push Edge Function: every target is sent.
function sendPushResponse(init?: RequestInit): Response {
  const { targets } = JSON.parse(String(init?.body)) as { targets: PushTarget[] };
  return jsonResponse({ sent: targets.length, failed: 0, gone: [] });
}

/** The payloads the Worker sent through the send-push Edge Function, in order. */
function sentPayloads(): PushPayload[] {
  return vi
    .mocked(fetch)
    .mock.calls.filter(([input]) => String(input) === SEND_PUSH_URL)
    .map(([, init]) => (JSON.parse(String(init?.body)) as { payload: PushPayload }).payload);
}

function routeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  if (url === SEND_PUSH_URL) {
    return Promise.resolve(sendPushResponse(init));
  }
  // Backups read in pages: later pages of these small fixtures are empty.
  const offset = Number(new URL(url, 'https://x').searchParams.get('offset') ?? '0');
  return Promise.resolve(jsonResponse(offset > 0 ? [] : rowsFor(url)));
}

let bucket: FakeBucket;
let env: Env;

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(routeFetch));
  bucket = createFakeBucket();
  env = buildEnv(bucket);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('runDailyJobs', () => {
  it('sends event reminder once and creates marker', async () => {
    const first = await runDailyJobs(env);
    expect(first.reminders).toBe(1);
    expect(bucket.store.has('reminders/e1')).toBe(true);

    const second = await runDailyJobs(env);
    expect(second.reminders).toBe(0);
  });

  it('creates backup file', async () => {
    const result = await runDailyJobs(env);

    expect(result.backupKey).toMatch(/^backups\/\d{4}-\d{2}-\d{2}\.json$/);
    const stored = bucket.store.get(result.backupKey);
    expect(stored).toBeDefined();

    const data = JSON.parse(stored as string) as Record<string, unknown>;
    expect(data).toHaveProperty('profiles');
    expect(data).toHaveProperty('events');
  });

  it('backs up every row even when the API caps each response', async () => {
    // 2,500 messages; the fake API returns at most 700 rows per request, like Supabase's max rows.
    const messages = Array.from({ length: 2500 }, (_, i) => ({ id: `m${String(i).padStart(4, '0')}` }));
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith('/rest/v1/messages')) {
          const offset = Number(url.searchParams.get('offset') ?? '0');
          const limit = Math.min(Number(url.searchParams.get('limit') ?? '700'), 700);
          return Promise.resolve(jsonResponse(messages.slice(offset, offset + limit)));
        }
        return routeFetch(input, init);
      }),
    );

    const result = await runDailyJobs(env);
    const data = JSON.parse(bucket.store.get(result.backupKey) as string) as Record<string, unknown[]>;
    expect(data.messages).toHaveLength(2500);
    expect(new Set(data.messages.map((m) => (m as { id: string }).id)).size).toBe(2500);
  });

  it('prunes old backups keeping 30 newest', async () => {
    // 32 old backups plus today's makes 33; the 3 oldest must go.
    for (let n = 1; n <= 32; n++) {
      const day = n.toString().padStart(2, '0');
      bucket.store.set(`backups/2023-12-${day}.json`, JSON.stringify({ test: n }));
    }

    const result = await runDailyJobs(env);
    expect(result.pruned).toBe(3);

    const keys = [...bucket.store.keys()]
      .filter((key) => key.startsWith('backups/'))
      .sort();
    expect(keys.length).toBe(30);
    expect(keys).not.toContain('backups/2023-12-01.json');
    expect(keys[0]).toBe('backups/2023-12-04.json');
  });
});

describe('event reminder language', () => {
  beforeEach(() => {
    bucket = createFakeBucket();
    env = buildEnv(bucket);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // One member (u1) with the given locale, one subscription, one event starting soon.
  function stubFetchForLocale(locale: string | null): void {
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input) === SEND_PUSH_URL) {
          return Promise.resolve(sendPushResponse(init));
        }
        const url = new URL(String(input));
        const offset = Number(url.searchParams.get('offset') ?? '0');
        if (offset > 0) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url.pathname.endsWith('/rest/v1/events')) {
          return Promise.resolve(jsonResponse([{ id: 'e1', title: 'Øvelse', starts_at: EVENT_START }]));
        }
        if (url.pathname.endsWith('/rest/v1/profiles')) {
          return Promise.resolve(jsonResponse([{ id: 'u1', full_name: 'Kari', locale }]));
        }
        if (url.pathname.endsWith('/rest/v1/push_subscriptions')) {
          return Promise.resolve(
            jsonResponse([{ user_id: 'u1', endpoint: 'https://push.example/a', p256dh: 'p', auth: 'a' }]),
          );
        }
        if (url.pathname.includes('/rest/v1/')) {
          return Promise.resolve(jsonResponse([]));
        }
        throw new Error(`unexpected request to ${url}`);
      }),
    );
  }

  function readReminderPayload(): PushPayload {
    return sentPayloads().at(-1)!;
  }

  it('sends English reminder for locale "en"', async () => {
    stubFetchForLocale('en');

    await runDailyJobs(env);

    const payload = readReminderPayload();
    expect(payload.title).toBe('Reminder');
    expect(payload.body).toMatch(/^Reminder: Øvelse (today|tomorrow) at \d{2}:\d{2}$/);
  });

  it('sends Norwegian reminder for locale null', async () => {
    stubFetchForLocale(null);

    await runDailyJobs(env);

    const payload = readReminderPayload();
    expect(payload.title).toBe('Påminnelse');
    expect(payload.body).toMatch(/^Påminnelse: Øvelse (i dag|i morgen) kl. \d{2}:\d{2}$/);
  });
});
