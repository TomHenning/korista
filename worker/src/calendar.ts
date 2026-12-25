import type { Env } from './env';
import { verifyUser } from './auth';
import { HttpError, json } from './http';
import { serviceRest, userRest } from './supabase';

const TOKEN_PATTERN = /^[a-f0-9]{64}$/;
const encoder = new TextEncoder();

export interface CalendarEvent {
  event_id: string;
  title: string;
  starts_at: string;
  ends_at: string | null;
  location: string | null;
  updated_at: string;
  sequence: number;
  cancelled: boolean;
}

function createToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function utcDate(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function escapeText(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

function foldLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let length = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (length + size > 75) {
      result.push(current);
      current = ' ';
      length = 1;
    }
    current += char;
    length += size;
  }
  result.push(current);
  return result;
}

function privateJson(env: Env, data: unknown): Response {
  const response = json(env, data);
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'private, no-store');
  return new Response(response.body, { status: response.status, headers });
}

export function buildCalendarFeed(events: CalendarEvent[], calendarName: string): string {
  const lines: string[] = [];
  const add = (line: string) => lines.push(...foldLine(line));

  add('BEGIN:VCALENDAR');
  add('VERSION:2.0');
  add('PRODID:-//Korista//Read-only Calendar//EN');
  add('CALSCALE:GREGORIAN');
  add('METHOD:PUBLISH');
  add(`X-WR-CALNAME:${escapeText(calendarName)}`);
  // Hints only: Apple and Outlook follow them, Google refreshes on its own schedule.
  add('REFRESH-INTERVAL;VALUE=DURATION:PT1H');
  add('X-PUBLISHED-TTL:PT1H');

  for (const event of events) {
    const stamp = utcDate(event.updated_at);
    add('BEGIN:VEVENT');
    add(`UID:${event.event_id}@korista`);
    add(`DTSTAMP:${stamp}`);
    add(`LAST-MODIFIED:${stamp}`);
    add(`SEQUENCE:${event.sequence}`);
    add(`DTSTART:${utcDate(event.starts_at)}`);
    if (event.ends_at) add(`DTEND:${utcDate(event.ends_at)}`);
    add(`SUMMARY:${escapeText(event.title)}`);
    if (event.location) add(`LOCATION:${escapeText(event.location)}`);
    if (event.cancelled) add('STATUS:CANCELLED');
    add('END:VEVENT');
  }

  add('END:VCALENDAR');
  lines.push('');
  return lines.join('\r\n');
}

export async function handleCalendarStatus(request: Request, env: Env): Promise<Response> {
  const { token } = await verifyUser(request, env);
  const enabled = await userRest(env, token).rpc<boolean>('calendar_subscription_enabled', {});
  return privateJson(env, { enabled });
}

export async function handleCalendarRotate(request: Request, env: Env): Promise<Response> {
  const { token } = await verifyUser(request, env);
  const feedToken = createToken();
  const tokenHash = await hashToken(feedToken);
  await userRest(env, token).rpc<void>('rotate_calendar_subscription', {
    p_token_hash: tokenHash,
  });
  const url = new URL(`/calendar-feed/${feedToken}.ics`, request.url).toString();
  return privateJson(env, { url, enabled: true });
}

export async function handleCalendarRevoke(request: Request, env: Env): Promise<Response> {
  const { token } = await verifyUser(request, env);
  await userRest(env, token).rpc<void>('revoke_calendar_subscription', {});
  return privateJson(env, { enabled: false });
}

export async function handleCalendarFeed(token: string, env: Env): Promise<Response> {
  if (!TOKEN_PATTERN.test(token)) throw new HttpError(404, 'Not found');
  const tokenHash = await hashToken(token);
  const rest = serviceRest(env);
  const enabled = await rest.rpc<boolean>('calendar_feed_token_valid', {
    p_token_hash: tokenHash,
  });
  if (!enabled) throw new HttpError(404, 'Not found');

  const events = await rest.rpc<CalendarEvent[]>('calendar_feed_events', {
    p_token_hash: tokenHash,
  });
  return new Response(buildCalendarFeed(events, env.CHOIR_NAME?.trim() || 'Koret'), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="korista-calendar.ics"',
      'Cache-Control': 'private, no-store, no-cache, must-revalidate',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
