// @vitest-environment node

import { describe, it, expect, vi, afterEach } from 'vitest';
import type { Env } from '../src/env';
import { sendToSubscriptions, handleMessageHook, type PushPayload, type PushTarget } from '../src/push';

type Row = Record<string, unknown>;
type RestFn = (table: string, query: string) => Row[];

interface Call {
  method: string;
  url: string;
}

interface SendPushCall {
  secret: string | null;
  targets: PushTarget[];
  payload: PushPayload;
}

let calls: Call[] = [];
let sendPushCalls: SendPushCall[] = [];

const SEND_PUSH_URL = 'https://test.supabase.co/functions/v1/send-push';

// Routes global fetch: Supabase REST URLs get table fixtures; the send-push Edge Function
// answers as if every push service had answered pushStatus.
function setupFetch(rest: RestFn, pushStatus = 201): void {
  calls = [];
  sendPushCalls = [];
  const fake = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ method, url });

    if (url === SEND_PUSH_URL) {
      const body = JSON.parse(String(init?.body)) as { targets: PushTarget[]; payload: PushPayload };
      sendPushCalls.push({ secret: new Headers(init?.headers).get('x-push-secret'), ...body });
      const endpoints = body.targets.map((t) => t.endpoint);
      const gone = pushStatus === 404 || pushStatus === 410;
      const ok = pushStatus < 300;
      return Response.json({
        sent: ok ? endpoints.length : 0,
        failed: ok || gone ? 0 : endpoints.length,
        gone: gone ? endpoints : [],
      });
    }
    if (!url.includes('/rest/v1/')) {
      throw new Error(`unexpected request to ${url}`);
    }
    if (method === 'DELETE') {
      return new Response(null, { status: 204 });
    }

    const parsed = new URL(url);
    const table = parsed.pathname.split('/rest/v1/')[1] ?? '';
    const rows = rest(table, parsed.search.slice(1));
    return new Response(JSON.stringify(rows), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fake);
}

interface Fixtures {
  group?: Row[];
  parent?: Row[];
  profiles?: Row[];
  groupMembers?: Row[];
  subs?: Row[];
}

function restFrom(f: Fixtures): RestFn {
  return (table, query) => {
    if (table === 'groups') return f.group ?? [];
    if (table === 'messages') return f.parent ?? [];
    if (table === 'group_members') return f.groupMembers ?? [];
    if (table === 'push_subscriptions') return f.subs ?? [];
    if (table === 'profiles') {
      if (query.startsWith('id=eq.')) return [{ full_name: 'Kari' }];
      return f.profiles ?? [];
    }
    return [];
  };
}

const env: Env = {
  FILES: {} as unknown as R2Bucket,
  SUPABASE_URL: 'https://test.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'test-publishable-key',
  SUPABASE_SECRET_KEY: 'test-secret-key',
  APP_ORIGIN: 'https://test.example.com',
  LINK_SECRET: 'test-link-secret',
  HOOK_SECRET: 'test-hook-secret',
  VAPID_PUBLIC_KEY: 'test-public-key',
  PUSH_SECRET: 'test-push-secret',
  VAPID_SUBJECT: 'mailto:test@example.com',
};

const target = { endpoint: 'https://example.com/push', p256dh: 'p', auth: 'a' };
const payload = { title: 'T', body: 'B', url: '/messages/g', tag: 'g' };

function sub(userId: string): Row {
  return { user_id: userId, endpoint: `https://example.com/${userId}`, p256dh: 'p', auth: 'a' };
}

function hookRequest(record: Row, secret: string | null = 'test-hook-secret'): Request {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (secret !== null) {
    headers['x-hook-secret'] = secret;
  }
  return new Request('https://example.com/hooks/message', {
    method: 'POST',
    headers,
    body: JSON.stringify({ type: 'INSERT', table: 'messages', record }),
  });
}

function messageRecord(overrides: Row = {}): Row {
  return {
    id: 'msg-id',
    group_id: 'group-id',
    author_id: 'author-id',
    body: 'Hei',
    parent_id: null,
    created_at: '2024-01-01T00:00:00Z',
    ...overrides,
  };
}

interface HookResult {
  sent: number;
  removed: number;
  recipients: number;
}

async function postHook(record: Row): Promise<{ status: number; data: HookResult }> {
  const res = await handleMessageHook(hookRequest(record), env);
  const data = (await res.json()) as HookResult;
  return { status: res.status, data };
}

const allGroup: Row = { id: 'group-id', kind: 'all', voice_part: null, name_nb: 'Alle', name_en: 'Everyone' };

describe('sendToSubscriptions', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('makes no request without targets', async () => {
    setupFetch(() => []);
    expect(await sendToSubscriptions(env, [], payload)).toEqual({ sent: 0, removed: 0 });
    expect(calls).toEqual([]);
  });

  it('sends every target and the payload in one request with the push secret, and no user ids', async () => {
    setupFetch(() => []);
    const result = await sendToSubscriptions(env, [{ ...target, user_id: 'u1' } as PushTarget, target], payload);
    expect(result).toEqual({ sent: 2, removed: 0 });
    expect(calls).toEqual([{ method: 'POST', url: SEND_PUSH_URL }]);
    expect(sendPushCalls).toEqual([{ secret: 'test-push-secret', targets: [target, target], payload }]);
  });

  it('removes subscriptions the push services no longer know', async () => {
    setupFetch(() => [], 404);
    const result = await sendToSubscriptions(env, [target, target], payload);
    expect(result).toEqual({ sent: 0, removed: 2 });
    const deletes = calls.filter((c) => c.method === 'DELETE');
    expect(deletes.length).toBe(2);
    expect(deletes[0]!.url).toContain(`endpoint=eq.${encodeURIComponent(target.endpoint)}`);
  });

  it('counts targets that failed as neither sent nor removed', async () => {
    setupFetch(() => [], 500);
    expect(await sendToSubscriptions(env, [target], payload)).toEqual({ sent: 0, removed: 0 });
    expect(calls.filter((c) => c.method === 'DELETE')).toEqual([]);
  });

  it('fails when the Edge Function does not answer ok', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 401 })));
    await expect(sendToSubscriptions(env, [target], payload)).rejects.toThrow('send-push failed: 401');
  });
});

describe('handleMessageHook', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns 401 for missing hook secret', async () => {
    setupFetch(() => []);
    const res = await handleMessageHook(hookRequest(messageRecord(), null), env);
    expect(res.status).toBe(401);
  });

  it('returns 401 for invalid hook secret', async () => {
    setupFetch(() => []);
    const res = await handleMessageHook(hookRequest(messageRecord(), 'wrong-secret'), env);
    expect(res.status).toBe(401);
  });

  it('returns 200 with zero counts for non-messages table', async () => {
    setupFetch(() => []);
    const res = await handleMessageHook(
      new Request('https://example.com/hooks/message', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-hook-secret': 'test-hook-secret',
        },
        body: JSON.stringify({ type: 'INSERT', table: 'other_table', record: {} }),
      }),
      env,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: 0, removed: 0, recipients: 0 });
  });

  it('notifies the parent author of a comment', async () => {
    setupFetch(
      restFrom({
        group: [allGroup],
        profiles: [{ id: 'other-author' }],
        parent: [{ id: 'parent-id', author_id: 'other-author' }],
        subs: [sub('other-author')],
      }),
    );
    const { status, data } = await postHook(messageRecord({ parent_id: 'parent-id' }));
    expect(status).toBe(200);
    expect(data).toEqual({ sent: 1, removed: 0, recipients: 1 });
  });

  it('does not notify a parent author who is no longer an active group member', async () => {
    setupFetch(
      restFrom({
        group: [allGroup],
        profiles: [{ id: 'someone-else' }],
        parent: [{ id: 'parent-id', author_id: 'left-member' }],
        subs: [sub('left-member')],
      }),
    );
    const { data } = await postHook(messageRecord({ parent_id: 'parent-id' }));
    expect(data).toEqual({ sent: 0, removed: 0, recipients: 0 });
  });

  it('skips a comment by the parent author themselves', async () => {
    setupFetch(restFrom({ group: [allGroup], parent: [{ id: 'parent-id', author_id: 'author-id' }] }));
    const { data } = await postHook(messageRecord({ parent_id: 'parent-id' }));
    expect(data).toEqual({ sent: 0, removed: 0, recipients: 0 });
  });

  it('handles "all" group kind', async () => {
    setupFetch(
      restFrom({
        group: [allGroup],
        profiles: [{ id: 'user1' }, { id: 'user2' }],
        subs: [sub('user1'), sub('user2')],
      }),
    );
    const { status, data } = await postHook(messageRecord());
    expect(status).toBe(200);
    expect(data).toEqual({ sent: 2, removed: 0, recipients: 2 });
  });

  it('handles "admins" group kind', async () => {
    setupFetch(
      restFrom({
        group: [{ id: 'group-id', kind: 'admins', voice_part: null, name_nb: 'Administratorer' }],
        profiles: [{ id: 'admin1' }],
        subs: [sub('admin1')],
      }),
    );
    const { data } = await postHook(messageRecord());
    expect(data).toEqual({ sent: 1, removed: 0, recipients: 1 });
  });

  it('handles "voice" group kind', async () => {
    setupFetch(
      restFrom({
        group: [{ id: 'group-id', kind: 'voice', voice_part: 'T1', name_nb: '1. tenor' }],
        profiles: [{ id: 't1-user1' }],
        subs: [sub('t1-user1')],
      }),
    );
    const { data } = await postHook(messageRecord());
    expect(data).toEqual({ sent: 1, removed: 0, recipients: 1 });
  });

  it('handles "custom" group kind', async () => {
    setupFetch(
      restFrom({
        group: [{ id: 'group-id', kind: 'custom', voice_part: null, name_nb: 'Styret' }],
        groupMembers: [{ user_id: 'member1' }, { user_id: 'member2' }],
        profiles: [{ id: 'member1' }, { id: 'member2' }],
        subs: [sub('member1'), sub('member2')],
      }),
    );
    const { data } = await postHook(messageRecord());
    expect(data).toEqual({ sent: 2, removed: 0, recipients: 2 });
  });

  it('skips inactive members of a custom group', async () => {
    let profileQuery = '';
    setupFetch((table, query) => {
      if (table === 'groups') return [{ id: 'group-id', kind: 'custom', voice_part: null, name_nb: 'Styret' }];
      if (table === 'group_members') return [{ user_id: 'active1' }, { user_id: 'gone1' }];
      if (table === 'profiles' && query.startsWith('id=eq.')) return [{ full_name: 'Kari' }];
      if (table === 'profiles') {
        profileQuery = query;
        return [{ id: 'active1' }];
      }
      if (table === 'push_subscriptions') return [sub('active1')];
      return [];
    });
    const { data } = await postHook(messageRecord());
    expect(data).toEqual({ sent: 1, removed: 0, recipients: 1 });
    expect(decodeURIComponent(profileQuery)).toContain('status=eq.active');
  });

  it('excludes author from recipients', async () => {
    setupFetch(
      restFrom({
        group: [allGroup],
        profiles: [{ id: 'author-id' }, { id: 'other-user' }],
        subs: [sub('other-user')],
      }),
    );
    const { data } = await postHook(messageRecord());
    expect(data.recipients).toBe(1);
  });

  it('truncates long message body to 120 characters plus ellipsis', async () => {
    setupFetch(
      restFrom({
        group: [allGroup],
        profiles: [{ id: 'user1' }],
        subs: [sub('user1')],
      }),
    );
    await postHook(messageRecord({ body: 'A'.repeat(150) }));

    expect(sendPushCalls[0]!.payload.body).toHaveLength(123);
  });

  it('removes subscriptions that answer gone', async () => {
    setupFetch(
      restFrom({
        group: [allGroup],
        profiles: [{ id: 'user1' }],
        subs: [sub('user1')],
      }),
      410,
    );
    const { data } = await postHook(messageRecord());
    expect(data).toEqual({ sent: 0, removed: 1, recipients: 1 });
    expect(calls.some((c) => c.method === 'DELETE')).toBe(true);
  });

  it('returns 404 for unknown group', async () => {
    setupFetch(restFrom({ group: [] }));
    const { status } = await postHook(messageRecord({ group_id: 'nonexistent-group' }));
    expect(status).toBe(404);
  });
});

describe('message push language', () => {
  interface LanguageFixtures {
    group: Row;
    recipients: Row[];
    subs: Row[];
    authorRows?: Row[];
  }

  // Recipients come from the group query, the author from the id=eq. query.
  function setupLanguageFetch(f: LanguageFixtures): void {
    setupFetch((table, query) => {
      if (table === 'groups') return [f.group];
      if (table === 'messages') return [];
      if (table === 'push_subscriptions') return f.subs;
      if (table === 'profiles' && query.startsWith('id=eq.')) return f.authorRows ?? [];
      if (table === 'profiles') return f.recipients;
      return [];
    });
  }

  // The payload also carries url and tag; the tests check only what the language affects.
  function readPayload(i: number): { title: string; body: string } {
    return sendPushCalls[i]!.payload;
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends English title for en recipient with unknown author', async () => {
    setupLanguageFetch({
      group: allGroup,
      recipients: [{ id: 'u1', full_name: 'Test', locale: 'en' }],
      subs: [sub('u1')],
      authorRows: [],
    });

    const { data } = await postHook(messageRecord());

    expect(readPayload(0)).toMatchObject({ title: 'Everyone: Unknown', body: 'Hei' });
    expect(data).toEqual({ sent: 1, removed: 0, recipients: 1 });
  });

  it('sends Norwegian title for nb recipient with unknown author', async () => {
    setupLanguageFetch({
      group: allGroup,
      recipients: [{ id: 'u1', full_name: 'Test', locale: 'nb' }],
      subs: [sub('u1')],
      authorRows: [],
    });

    const { data } = await postHook(messageRecord());

    expect(readPayload(0)).toMatchObject({ title: 'Alle: Ukjent', body: 'Hei' });
    expect(data).toEqual({ sent: 1, removed: 0, recipients: 1 });
  });

  it('sends Norwegian title for recipient with null locale', async () => {
    setupLanguageFetch({
      group: allGroup,
      recipients: [{ id: 'u1', full_name: 'Test', locale: null }],
      subs: [sub('u1')],
      authorRows: [],
    });

    const { data } = await postHook(messageRecord());

    expect(readPayload(0)).toMatchObject({ title: 'Alle: Ukjent', body: 'Hei' });
    expect(data).toEqual({ sent: 1, removed: 0, recipients: 1 });
  });

  it('sends each locale its own title for mixed recipients', async () => {
    setupLanguageFetch({
      group: allGroup,
      recipients: [
        { id: 'nb-user', full_name: 'Test', locale: 'nb' },
        { id: 'en-user', full_name: 'Test', locale: 'en' },
      ],
      subs: [sub('nb-user'), sub('en-user')],
      authorRows: [{ full_name: 'Kari' }],
    });

    const { data } = await postHook(messageRecord());

    expect(sendPushCalls.length).toBe(2);
    const titles = [readPayload(0).title, readPayload(1).title].sort();
    expect(titles).toEqual(['Alle: Kari', 'Everyone: Kari']);
    expect(data).toEqual({ sent: 2, removed: 0, recipients: 2 });
  });
});
