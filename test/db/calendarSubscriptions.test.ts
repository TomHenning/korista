// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addUser, asAnon, asUser, createDb, expectDenied, type Tx } from './harness';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

let db: PGlite;
let editorId: string;
let memberId: string;
let eventId: string;

async function asServiceRole<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec('SET LOCAL role service_role');
    return fn(tx);
  });
}

beforeEach(async () => {
  db = await createDb();
  editorId = await addUser(db, { email: 'editor@example.org', name: 'Editor' });
  memberId = await addUser(db, { email: 'member@example.org', name: 'Member' });
  await db.query("UPDATE profiles SET status = 'active', role = 'editor' WHERE id = $1", [editorId]);
  await db.query("UPDATE profiles SET status = 'active' WHERE id = $1", [memberId]);
  const inserted = await db.query<{ id: string }>(
    `INSERT INTO events (title, kind, starts_at, ends_at, location)
     VALUES ('First rehearsal', 'rehearsal', '2027-01-15 18:00:00+00', '2027-01-15 20:00:00+00', 'Choir Hall')
     RETURNING id::text AS id`,
  );
  eventId = inserted.rows[0]?.id ?? '';
});

afterEach(async () => {
  await db.close();
});

describe('private calendar subscriptions', () => {
  it('keeps subscription rows and feed RPC inaccessible to members and anonymous users', async () => {
    await expectDenied(asUser(db, memberId, (tx) => tx.query('SELECT * FROM calendar_subscriptions')));
    await expectDenied(asAnon(db, (tx) => tx.query('SELECT * FROM calendar_subscriptions')));
    await expectDenied(asUser(db, memberId, (tx) => tx.query('SELECT * FROM calendar_feed_events($1)', [HASH_A])));
    await expectDenied(asAnon(db, (tx) => tx.query('SELECT calendar_feed_token_valid($1)', [HASH_A])));
  });

  it('binds a feed to its active member and rotates and revokes tokens', async () => {
    await asUser(db, memberId, (tx) => tx.query('SELECT rotate_calendar_subscription($1)', [HASH_A]));
    expect(
      (await db.query<{ enabled: boolean }>('SELECT calendar_feed_token_valid($1) AS enabled', [HASH_A])).rows[0]?.enabled,
    ).toBe(true);

    const feed = await db.query('SELECT * FROM calendar_feed_events($1)', [HASH_A]);
    expect(feed.rows).toHaveLength(1);
    expect(Object.keys(feed.rows[0] ?? {}).sort()).toEqual([
      'cancelled',
      'ends_at',
      'event_id',
      'location',
      'sequence',
      'starts_at',
      'title',
      'updated_at',
    ]);

    await asUser(db, memberId, (tx) => tx.query('SELECT rotate_calendar_subscription($1)', [HASH_B]));
    expect(
      (await db.query<{ enabled: boolean }>('SELECT calendar_feed_token_valid($1) AS enabled', [HASH_A])).rows[0]?.enabled,
    ).toBe(false);
    expect(
      (await db.query<{ enabled: boolean }>('SELECT calendar_feed_token_valid($1) AS enabled', [HASH_B])).rows[0]?.enabled,
    ).toBe(true);

    await asUser(db, memberId, (tx) => tx.query('SELECT revoke_calendar_subscription()'));
    expect(
      (await db.query<{ enabled: boolean }>('SELECT calendar_feed_token_valid($1) AS enabled', [HASH_B])).rows[0]?.enabled,
    ).toBe(false);
    expect((await db.query('SELECT calendar_feed_events($1)', [HASH_B])).rows).toHaveLength(0);
  });

  it('grants the Worker service role read-only access needed for feeds and backups', async () => {
    await asUser(db, memberId, (tx) => tx.query('SELECT rotate_calendar_subscription($1)', [HASH_A]));
    const feed = await asServiceRole((tx) => tx.query('SELECT * FROM calendar_feed_events($1)', [HASH_A]));
    const hash = await asServiceRole((tx) => tx.query('SELECT token_hash FROM calendar_subscriptions'));
    expect(feed.rows).toHaveLength(1);
    expect(hash.rows).toEqual([{ token_hash: HASH_A }]);
    await expectDenied(
      asServiceRole((tx) => tx.query("UPDATE calendar_subscriptions SET token_hash = $1", [HASH_B])),
    );
  });

  it('invalidates an inactive member and refuses new subscriptions for them', async () => {
    await asUser(db, memberId, (tx) => tx.query('SELECT rotate_calendar_subscription($1)', [HASH_A]));
    await db.query("UPDATE profiles SET status = 'inactive' WHERE id = $1", [memberId]);

    expect(
      (await db.query<{ enabled: boolean }>('SELECT calendar_feed_token_valid($1) AS enabled', [HASH_A])).rows[0]?.enabled,
    ).toBe(false);
    await expectDenied(asUser(db, memberId, (tx) => tx.query('SELECT rotate_calendar_subscription($1)', [HASH_B])));
  });

  it('increments update sequence and retains cancellation details after deletion', async () => {
    await asUser(db, memberId, (tx) => tx.query('SELECT rotate_calendar_subscription($1)', [HASH_A]));
    await asUser(db, editorId, (tx) =>
      tx.query("UPDATE events SET title = 'Changed rehearsal', calendar_sequence = 800 WHERE id = $1", [eventId]),
    );
    let feed = await db.query<{ title: string; sequence: number; cancelled: boolean }>(
      'SELECT title, sequence, cancelled FROM calendar_feed_events($1)',
      [HASH_A],
    );
    expect(feed.rows[0]).toMatchObject({ title: 'Changed rehearsal', sequence: 1, cancelled: false });

    await asUser(db, editorId, (tx) => tx.query('DELETE FROM events WHERE id = $1', [eventId]));
    feed = await db.query('SELECT title, sequence, cancelled FROM calendar_feed_events($1)', [HASH_A]);
    expect(feed.rows).toEqual([{ title: 'Changed rehearsal', sequence: 2, cancelled: true }]);
  });
});
