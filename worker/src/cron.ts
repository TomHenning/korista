import type { Env } from './env';
import { serviceRest } from './supabase';
import { sendToSubscriptions } from './push';
import { PUSH_TEXTS, byLocale } from './texts';

const DAY_MS = 24 * 60 * 60 * 1000;
const KEEP_BACKUPS = 30;

const BACKUP_TABLES = [
  'voice_parts',
  'profiles',
  'groups',
  'group_members',
  'invite_codes',
  'songs',
  'song_files',
  'score_annotations',
  'events',
  'calendar_subscriptions',
  'calendar_event_deletions',
  'practice_lists',
  'practice_list_songs',
  'setlists',
  'setlist_items',
  'attendance',
  'messages',
  'message_reads',
  'push_subscriptions',
  'polls',
  'poll_options',
  'poll_votes',
];

const dayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Oslo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const timeFormatter = new Intl.DateTimeFormat('nb-NO', {
  timeZone: 'Europe/Oslo',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

interface EventRow {
  id: string;
  title: string;
  starts_at: string;
}

interface PushSubscriptionRow {
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface DailyJobResult {
  reminders: number;
  backupKey: string;
  pruned: number;
}

/** Calendar day in Europe/Oslo as YYYY-MM-DD. */
function osloDay(d: Date): string {
  return dayFormatter.format(d);
}

export async function runDailyJobs(env: Env): Promise<DailyJobResult> {
  // Each job runs even if an earlier one fails, so a push problem never stops the backup.
  const now = new Date();
  const attempt = async <T>(name: string, job: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await job();
    } catch (e) {
      console.error(`daily job ${name} failed`, e);
      return fallback;
    }
  };
  const reminders = await attempt('reminders', () => sendEventReminders(env, now), 0);
  const backupKey = await attempt('backup', () => writeBackup(env, now), '');
  const pruned = backupKey ? await attempt('prune', () => pruneBackups(env), 0) : 0;
  return { reminders, backupKey, pruned };
}

async function sendEventReminders(env: Env, now: Date): Promise<number> {
  const horizon = new Date(now.getTime() + DAY_MS);
  const events = await serviceRest(env).select<EventRow>(
    'events',
    `starts_at=gte.${now.toISOString()}&starts_at=lt.${horizon.toISOString()}`,
  );

  let reminders = 0;
  for (const event of events) {
    const markerKey = `reminders/${event.id}`;
    // Marker in R2 means this event was already handled: send at most once.
    if (await env.FILES.head(markerKey)) {
      continue;
    }
    reminders += await remindEvent(env, event, now);
    await env.FILES.put(markerKey, JSON.stringify({ sentAt: now.toISOString() }));
  }
  return reminders;
}

async function remindEvent(env: Env, event: EventRow, now: Date): Promise<number> {
  const members = await serviceRest(env).select<{ id: string; locale: string | null }>('profiles', 'status=eq.active&select=id,locale');
  if (members.length === 0) {
    return 0;
  }

  const memberIds = members.map((m) => `"${m.id}"`).join(',');
  const subscriptions = await serviceRest(env).select<PushSubscriptionRow>(
    'push_subscriptions',
    `user_id=in.(${memberIds})`,
  );
  if (subscriptions.length === 0) {
    return 0;
  }

  const eventDate = new Date(event.starts_at);
  const day = osloDay(now) === osloDay(eventDate) ? 'today' : 'tomorrow';
  const time = timeFormatter.format(eventDate);

  let sent = 0;
  for (const [locale, targets] of byLocale(subscriptions, members)) {
    const texts = PUSH_TEXTS[locale];
    const payload = {
      title: texts.reminderTitle,
      body: texts.reminderBody(event.title, day, time),
      url: `/calendar/${event.id}`,
      tag: `event-${event.id}`,
    };
    sent += (await sendToSubscriptions(env, targets, payload)).sent;
  }
  return sent;
}

// Supabase caps each API response ("Max rows", 1000 by default), whatever limit we ask
// for. Read every table in pages, in a stable order, until a page comes back empty.
const BACKUP_PAGE_SIZE = 1000;
const BACKUP_ORDER: Record<string, string> = {
  calendar_subscriptions: 'user_id',
  calendar_event_deletions: 'event_id',
  group_members: 'group_id,user_id',
  attendance: 'event_id,user_id',
  message_reads: 'user_id,group_id',
  poll_votes: 'option_id,user_id',
};

async function selectAll(env: Env, table: string): Promise<Record<string, unknown>[]> {
  const order = BACKUP_ORDER[table] ?? 'id';
  const rows: Record<string, unknown>[] = [];
  for (;;) {
    const page = await serviceRest(env).select<Record<string, unknown>>(
      table,
      `order=${order}&limit=${BACKUP_PAGE_SIZE}&offset=${rows.length}`,
    );
    if (page.length === 0) break;
    rows.push(...page);
  }
  return rows;
}

async function writeBackup(env: Env, now: Date): Promise<string> {
  const backup: Record<string, unknown[]> = {};
  for (const table of BACKUP_TABLES) {
    backup[table] = await selectAll(env, table);
  }

  const backupKey = `backups/${osloDay(now)}.json`;
  await env.FILES.put(backupKey, JSON.stringify(backup), {
    httpMetadata: { contentType: 'application/json' },
  });
  return backupKey;
}

async function pruneBackups(env: Env): Promise<number> {
  const listing = await env.FILES.list({ prefix: 'backups/' });
  const keys = listing.objects.map((o) => o.key).sort();
  const excess = keys.length - KEEP_BACKUPS;
  if (excess <= 0) {
    return 0;
  }
  for (const key of keys.slice(0, excess)) {
    await env.FILES.delete(key);
  }
  return excess;
}

export async function handleScheduled(
  _event: ScheduledController,
  env: Env,
  ctx: ExecutionContext,
): Promise<void> {
  ctx.waitUntil(runDailyJobs(env));
}
