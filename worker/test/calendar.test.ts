// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../src/env';

vi.mock('../src/auth', () => ({ verifyUser: vi.fn() }));
vi.mock('../src/supabase', () => ({ userRest: vi.fn(), serviceRest: vi.fn() }));

import { verifyUser } from '../src/auth';
import { serviceRest, userRest } from '../src/supabase';
import {
  buildCalendarFeed,
  handleCalendarFeed,
  handleCalendarRotate,
  type CalendarEvent,
} from '../src/calendar';

const event: CalendarEvent = {
  event_id: '123e4567-e89b-12d3-a456-426614174000',
  title: 'Øvelse, 1; "kor"\\sal',
  starts_at: '2027-01-15T18:30:00+01:00',
  ends_at: '2027-01-15T20:00:00+01:00',
  location: 'Sal 1, Trondheim',
  updated_at: '2027-01-01T10:20:30.000Z',
  sequence: 2,
  cancelled: false,
};

const env = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'public',
  SUPABASE_SECRET_KEY: 'secret',
  APP_ORIGIN: 'https://app.example',
} as Env;

beforeEach(() => {
  vi.clearAllMocks();
});

describe('calendar feed serialization', () => {
  it('uses stable UIDs, UTC instants, update metadata and RFC text escaping', () => {
    const feed = buildCalendarFeed([event], 'Koret');
    expect(feed).toContain(`UID:${event.event_id}@korista\r\n`);
    expect(feed).toContain('DTSTART:20270115T173000Z\r\n');
    expect(feed).toContain('DTEND:20270115T190000Z\r\n');
    expect(feed).toContain('DTSTAMP:20270101T102030Z\r\n');
    expect(feed).toContain('LAST-MODIFIED:20270101T102030Z\r\n');
    expect(feed).toContain('SEQUENCE:2\r\n');
    expect(feed).toContain('SUMMARY:Øvelse\\, 1\\; "kor"\\\\sal\r\n');
    expect(feed).toContain('LOCATION:Sal 1\\, Trondheim\r\n');
    expect(feed).not.toContain('DESCRIPTION');
    expect(feed.endsWith('\r\n')).toBe(true);
  });

  it('marks deleted events as cancelled and folds long UTF-8 lines under 75 octets', () => {
    const feed = buildCalendarFeed([{ ...event, title: 'ø'.repeat(80), cancelled: true, sequence: 3 }], 'Koret');
    expect(feed).toContain('STATUS:CANCELLED\r\n');
    expect(feed).toContain('SEQUENCE:3\r\n');
    for (const line of feed.split('\r\n').filter(Boolean)) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(feed.split('\r\n').some((line) => line.startsWith(' '))).toBe(true);
  });

  it('names the calendar and asks clients to refresh hourly', () => {
    const feed = buildCalendarFeed([], 'Ila Blandamannskor; Trondheim');
    expect(feed).toContain('X-WR-CALNAME:Ila Blandamannskor\\; Trondheim\r\n');
    expect(feed).toContain('REFRESH-INTERVAL;VALUE=DURATION:PT1H\r\n');
    expect(feed).toContain('X-PUBLISHED-TTL:PT1H\r\n');
  });

  it('builds a valid empty calendar', () => {
    expect(buildCalendarFeed([], 'Koret')).toContain('BEGIN:VCALENDAR\r\n');
    expect(buildCalendarFeed([], 'Koret')).toContain('END:VCALENDAR\r\n');
  });
});

describe('calendar feed access', () => {
  it('creates an unguessable URL and stores only its hash for the authenticated member', async () => {
    const rpc = vi.fn().mockResolvedValue(undefined);
    vi.mocked(verifyUser).mockResolvedValue({ userId: 'member-1', token: 'access-token' });
    vi.mocked(userRest).mockReturnValue({ rpc } as never);
    const request = new Request('https://worker.example/calendar-feed', { method: 'POST' });

    const response = await handleCalendarRotate(request, env);
    const { url } = await response.json() as { url: string };
    const feedToken = new URL(url).pathname.match(/\/calendar-feed\/([a-f0-9]{64})\.ics$/)?.[1];
    expect(feedToken).toBeDefined();
    expect(url).toMatch(/^https:\/\/worker\.example\/calendar-feed\/[a-f0-9]{64}\.ics$/);
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(feedToken));
    const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    expect(rpc).toHaveBeenCalledWith('rotate_calendar_subscription', { p_token_hash: hash });
    expect(verifyUser).toHaveBeenCalledWith(request, env);
  });

  it('serves a public, uncacheable iCalendar feed only for a valid token', async () => {
    const rpc = vi.fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce([event]);
    vi.mocked(serviceRest).mockReturnValue({ rpc } as never);
    const token = 'a'.repeat(64);

    const response = await handleCalendarFeed(token, { ...env, CHOIR_NAME: 'Testkoret' });
    const body = await response.text();
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
    const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    expect(response.headers.get('Content-Type')).toBe('text/calendar; charset=utf-8');
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    expect(body).toContain(`UID:${event.event_id}@korista`);
    expect(body).toContain('X-WR-CALNAME:Testkoret\r\n');
    expect(body).not.toContain('attendance');
    expect(rpc).toHaveBeenNthCalledWith(1, 'calendar_feed_token_valid', { p_token_hash: hash });
    expect(rpc).toHaveBeenNthCalledWith(2, 'calendar_feed_events', { p_token_hash: hash });
    expect(verifyUser).not.toHaveBeenCalled();
  });

  it('returns not found for revoked and malformed tokens', async () => {
    const rpc = vi.fn().mockResolvedValue(false);
    vi.mocked(serviceRest).mockReturnValue({ rpc } as never);
    await expect(handleCalendarFeed('a'.repeat(64), env)).rejects.toMatchObject({ status: 404 });
    await expect(handleCalendarFeed('not-a-token', env)).rejects.toMatchObject({ status: 404 });
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});
