import type { Env } from './env';
import { json, error } from './http';
import { serviceRest } from './supabase';
import { PUSH_TEXTS, byLocale } from './texts';

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
}

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

interface MessageRecord {
  id: string;
  group_id: string;
  author_id: string;
  body: string;
  parent_id: string | null;
  created_at: string;
  as_choir?: boolean;
}

interface HookBody {
  type?: string;
  table?: string;
  record?: MessageRecord;
}

/**
 * Sends one payload to every target through the send-push Edge Function, which encrypts the
 * messages: about 1 ms of CPU per device, more than a free Worker may use for a whole choir.
 * Removes the subscriptions the push services no longer know.
 */
export async function sendToSubscriptions(
  env: Env,
  targets: PushTarget[],
  payload: PushPayload,
): Promise<{ sent: number; removed: number }> {
  if (targets.length === 0) {
    return { sent: 0, removed: 0 };
  }

  const res = await fetch(`${env.SUPABASE_URL}/functions/v1/send-push`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-push-secret': env.PUSH_SECRET },
    body: JSON.stringify({
      targets: targets.map(({ endpoint, p256dh, auth }) => ({ endpoint, p256dh, auth })),
      payload,
    }),
  });
  if (!res.ok) {
    throw new Error(`send-push failed: ${res.status}`);
  }

  const { sent, gone } = (await res.json()) as { sent: number; failed: number; gone: string[] };
  for (const endpoint of gone) {
    await serviceRest(env).remove('push_subscriptions', `endpoint=eq.${encodeURIComponent(endpoint)}`);
  }
  return { sent, removed: gone.length };
}

interface GroupRow {
  id: string;
  kind: 'all' | 'admins' | 'voice' | 'custom';
  voice_part: string | null;
  name_nb: string;
  name_en: string;
}

/** Ids of active members who belong to the group (same rules as in_group() in the database). */
async function activeGroupMembers(env: Env, g: GroupRow): Promise<Array<{ id: string; locale: string | null }>> {
  const rest = serviceRest(env);
  let query: string;
  if (g.kind === 'all') {
    query = 'status=eq.active&select=id,locale';
  } else if (g.kind === 'admins') {
    query = 'role=eq.admin&status=eq.active&select=id,locale';
  } else if (g.kind === 'voice') {
    if (!g.voice_part) return [];
    query = `voice_part=eq.${g.voice_part}&status=eq.active&select=id,locale`;
  } else {
    const rows = await rest.select<{ user_id: string }>('group_members', `group_id=eq.${g.id}&select=user_id`);
    if (rows.length === 0) return [];
    query = `id=in.(${rows.map((r) => `"${r.user_id}"`).join(',')})&status=eq.active&select=id,locale`;
  }
  const profiles = await rest.select<{ id: string; locale: string | null }>('profiles', query);
  return profiles;
}

function constantTimeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

export async function handleMessageHook(
  request: Request,
  env: Env,
): Promise<Response> {
  const hookSecret = request.headers.get('x-hook-secret');
  if (!hookSecret || !constantTimeCompare(hookSecret, env.HOOK_SECRET)) {
    return error(env, 401, 'Invalid hook secret');
  }

  const body = (await request.json()) as HookBody;

  if (body.type !== 'INSERT' || body.table !== 'messages' || !body.record) {
    return json(env, { sent: 0, removed: 0, recipients: 0 });
  }

  const record = body.record;

  const group = await serviceRest(env).select<GroupRow>('groups', `id=eq.${record.group_id}`);
  if (group.length === 0) {
    return error(env, 404, 'Group not found');
  }
  const g = group[0];

  // Only active members who are in the group right now may be notified.
  const members = await activeGroupMembers(env, g);

  let candidates: Array<{ id: string; locale: string | null }>;
  if (record.parent_id) {
    const parent = await serviceRest(env).select<{ id: string; author_id: string }>(
      'messages',
      `id=eq.${record.parent_id}`,
    );

    if (parent.length === 0 || parent[0].author_id === record.author_id) {
      return json(env, { sent: 0, removed: 0, recipients: 0 });
    }

    candidates = members.filter((m) => m.id === parent[0].author_id);
  } else {
    candidates = members;
  }

  const recipients = candidates.filter((r) => r.id !== record.author_id);

  if (recipients.length === 0) {
    return json(env, { sent: 0, removed: 0, recipients: 0 });
  }

  const subscriptions = await serviceRest(env).select<{
    user_id: string;
    endpoint: string;
    p256dh: string;
    auth: string;
  }>(
    'push_subscriptions',
    `user_id=in.(${recipients.map((r) => `"${r.id}"`).join(',')})`,
  );

  const author = await serviceRest(env).select<{ full_name: string | null }>('profiles', `id=eq.${record.author_id}`);
  const authorName = author[0]?.full_name ?? null;
  const text = record.body.length > 120 ? record.body.substring(0, 120) + '...' : record.body;

  let sent = 0;
  let removed = 0;
  for (const [locale, targets] of byLocale(subscriptions, recipients)) {
    const groupName = locale === 'en' ? g.name_en || g.name_nb : g.name_nb;
    const payload: PushPayload = {
      // The worker does not know the choir's name; a choir post is titled by its group alone.
      title: record.as_choir ? groupName : `${groupName}: ${authorName ?? PUSH_TEXTS[locale].unknownAuthor}`,
      body: text,
      url: `/messages/${record.group_id}`,
      tag: record.group_id,
    };
    const result = await sendToSubscriptions(env, targets, payload);
    sent += result.sent;
    removed += result.removed;
  }

  return json(env, { sent, removed, recipients: recipients.length });
}
