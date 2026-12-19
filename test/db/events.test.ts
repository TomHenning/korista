// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addUser, asUser, asService, createDb, expectDenied } from './harness';

interface Fixture {
  editorId: string;
  miaId: string;
  olavId: string;
  perId: string;
  song1Id: string;
  song2Id: string;
  eventId: string;
  setlistId: string;
  rehearsal1Id: string;
  rehearsal2Id: string;
  concertId: string;
}

let db: PGlite;
let f: Fixture;

beforeEach(async () => {
  db = await createDb();
  f = await seed();
});

afterEach(async () => {
  await db.close();
});

async function scalarId(sql: string, params: unknown[] = []): Promise<string> {
  const r = await db.query<{ id: string }>(sql, params);
  const row = r.rows[0];
  if (!row) {
    throw new Error(`no row returned: ${sql}`);
  }
  return row.id;
}

async function countOf(sql: string, params: unknown[] = []): Promise<number> {
  const r = await db.query<{ c: number }>(sql, params);
  return Number(r.rows[0]?.c ?? 0);
}

async function setState(id: string, status: string, role: string, voice: string | null): Promise<void> {
  await db.query('UPDATE profiles SET status = $2, role = $3, voice_part = $4 WHERE id = $1', [
    id,
    status,
    role,
    voice,
  ]);
}

async function insertEventAs(userId: string, title: string, startsAt: string): Promise<string> {
  const r = await asUser(db, userId, (tx) =>
    tx.query<{ id: string }>(
      `INSERT INTO events (title, kind, starts_at, attendance_enabled)
       VALUES ($1, 'rehearsal', $2, true) RETURNING id::text AS id`,
      [title, startsAt],
    ),
  );
  const row = r.rows[0];
  if (!row) {
    throw new Error('event insert returned no row');
  }
  return row.id;
}

async function seed(): Promise<Fixture> {
  const editorId = await addUser(db, { email: 'editor@test.no', name: 'Ed' });
  const miaId = await addUser(db, { email: 'mia@test.no', name: 'Mia' });
  const olavId = await addUser(db, { email: 'olav@test.no', name: 'Olav' });
  const perId = await addUser(db, { email: 'per@test.no', name: 'Per' });

  await setState(editorId, 'active', 'editor', 'T1');
  await setState(miaId, 'active', 'member', 'B1');
  await setState(olavId, 'active', 'member', 'T2');
  await setState(perId, 'pending', 'member', null);

  const song1Id = await scalarId(
    `INSERT INTO songs (title, composer, status) VALUES ('Song One', 'Composer One', 'active')
     RETURNING id::text AS id`,
  );
  const song2Id = await scalarId(
    `INSERT INTO songs (title, composer, status) VALUES ('Song Two', 'Composer Two', 'active')
     RETURNING id::text AS id`,
  );

  // Outside the summary range used in the tests (2025-01-15 .. 2025-01-20).
  const eventId = await insertEventAs(editorId, 'Earlier rehearsal', '2025-01-08 18:00:00+00');
  const rehearsal1Id = await insertEventAs(editorId, 'Rehearsal 1', '2025-01-15 18:00:00+00');
  const rehearsal2Id = await insertEventAs(editorId, 'Rehearsal 2', '2025-01-20 18:00:00+00');
  const concertId = await insertEventAs(editorId, 'Concert', '2025-02-01 18:00:00+00');

  const setlistId = await scalarId(`INSERT INTO setlists (name) VALUES ('January Setlist') RETURNING id::text AS id`);

  return { editorId, miaId, olavId, perId, song1Id, song2Id, eventId, setlistId, rehearsal1Id, rehearsal2Id, concertId };
}

describe('events table', () => {
  it('active member can read events, pending user sees zero', async () => {
    const memberEvents = await asUser(db, f.miaId, (tx) => tx.query<{ id: string }>('SELECT id::text AS id FROM events'));
    expect(memberEvents.rows.length).toBe(4);

    const pendingEvents = await asUser(db, f.perId, (tx) => tx.query<{ id: string }>('SELECT id::text AS id FROM events'));
    expect(pendingEvents.rows.length).toBe(0);
  });

  it('member cannot insert or update events', async () => {
    await expectDenied(
      asUser(db, f.miaId, (tx) =>
        tx.query("INSERT INTO events (title, kind, starts_at) VALUES ('Unauthorized', 'rehearsal', '2025-01-15 19:00:00+00')"),
      ),
    );
    expect(await countOf('SELECT COUNT(*)::int AS c FROM events')).toBe(4);

    const upd = await asUser(db, f.miaId, (tx) =>
      tx.query<{ id: string }>("UPDATE events SET title = 'Hacked' WHERE id = $1 RETURNING id::text AS id", [f.eventId]),
    );
    expect(upd.rows.length).toBe(0);
    const stored = await db.query<{ title: string }>('SELECT title FROM events WHERE id = $1', [f.eventId]);
    expect(stored.rows[0]?.title).toBe('Earlier rehearsal');
  });

  it('editor can insert and update events', async () => {
    const newEventId = await insertEventAs(f.editorId, 'New event', '2025-03-01 18:00:00+00');
    expect(newEventId).toBeDefined();

    await asUser(db, f.editorId, (tx) => tx.query('UPDATE events SET title = $1 WHERE id = $2', ['Updated Event', newEventId]));
    const updated = await db.query<{ title: string }>('SELECT title FROM events WHERE id = $1', [newEventId]);
    expect(updated.rows[0]?.title).toBe('Updated Event');
  });
});

describe('setlists table', () => {
  it('active member can read setlists', async () => {
    const r = await asUser(db, f.miaId, (tx) => tx.query<{ id: string }>('SELECT id::text AS id FROM setlists'));
    expect(r.rows.length).toBe(1);
  });

  it('member cannot insert or update setlists', async () => {
    await expectDenied(asUser(db, f.miaId, (tx) => tx.query("INSERT INTO setlists (name) VALUES ('Unauthorized Setlist')")));
    expect(await countOf('SELECT COUNT(*)::int AS c FROM setlists')).toBe(1);

    const upd = await asUser(db, f.miaId, (tx) =>
      tx.query<{ id: string }>("UPDATE setlists SET name = 'Hacked' WHERE id = $1 RETURNING id::text AS id", [f.setlistId]),
    );
    expect(upd.rows.length).toBe(0);
  });

  it('editor can insert and update setlists', async () => {
    const r = await asUser(db, f.editorId, (tx) =>
      tx.query<{ id: string }>(`INSERT INTO setlists (name, notes) VALUES ('New Setlist', 'Notes') RETURNING id::text AS id`),
    );
    const newId = r.rows[0]?.id;
    expect(newId).toBeDefined();

    await asUser(db, f.editorId, (tx) => tx.query('UPDATE setlists SET name = $1 WHERE id = $2', ['Updated Setlist', newId]));
    const updated = await db.query<{ name: string }>('SELECT name FROM setlists WHERE id = $1', [newId]);
    expect(updated.rows[0]?.name).toBe('Updated Setlist');
  });
});

describe('setlist_items table', () => {
  it('member cannot insert setlist_items', async () => {
    await expectDenied(
      asUser(db, f.miaId, (tx) =>
        tx.query('INSERT INTO setlist_items (setlist_id, song_id, position) VALUES ($1, $2, 1)', [f.setlistId, f.song1Id]),
      ),
    );
    expect(await countOf('SELECT COUNT(*)::int AS c FROM setlist_items')).toBe(0);
  });

  it('editor can insert setlist_items', async () => {
    await asUser(db, f.editorId, (tx) =>
      tx.query('INSERT INTO setlist_items (setlist_id, song_id, position) VALUES ($1, $2, 1)', [f.setlistId, f.song1Id]),
    );
    expect(await countOf('SELECT COUNT(*)::int AS c FROM setlist_items')).toBe(1);
  });

  it('deferrable unique constraint on (setlist_id, position) is enforced', async () => {
    await asUser(db, f.editorId, (tx) =>
      tx.query('INSERT INTO setlist_items (setlist_id, song_id, position) VALUES ($1, $2, 1)', [f.setlistId, f.song1Id]),
    );
    // Same position in another transaction: rejected when that transaction commits.
    await expectDenied(
      asUser(db, f.editorId, (tx) =>
        tx.query('INSERT INTO setlist_items (setlist_id, song_id, position) VALUES ($1, $2, 1)', [f.setlistId, f.song2Id]),
      ),
    );
    expect(await countOf('SELECT COUNT(*)::int AS c FROM setlist_items')).toBe(1);
  });

  it('swapping positions in one transaction succeeds', async () => {
    await asUser(db, f.editorId, (tx) =>
      tx.query('INSERT INTO setlist_items (setlist_id, song_id, position) VALUES ($1, $2, 1)', [f.setlistId, f.song1Id]),
    );
    await asUser(db, f.editorId, (tx) =>
      tx.query('INSERT INTO setlist_items (setlist_id, song_id, position) VALUES ($1, $2, 2)', [f.setlistId, f.song2Id]),
    );
    await asUser(db, f.editorId, async (tx) => {
      await tx.query('UPDATE setlist_items SET position = 2 WHERE setlist_id = $1 AND song_id = $2', [f.setlistId, f.song1Id]);
      await tx.query('UPDATE setlist_items SET position = 1 WHERE setlist_id = $1 AND song_id = $2', [f.setlistId, f.song2Id]);
    });
    const items = await db.query<{ song_id: string; position: number }>(
      'SELECT song_id::text AS song_id, position FROM setlist_items WHERE setlist_id = $1 ORDER BY position',
      [f.setlistId],
    );
    expect(items.rows.map((r) => r.song_id)).toEqual([f.song2Id, f.song1Id]);
  });
});

describe('attendance table', () => {
  it('member can insert attendance for themselves', async () => {
    await asUser(db, f.olavId, (tx) =>
      tx.query('INSERT INTO attendance (event_id, user_id, response, comment) VALUES ($1, $2, $3, $4)', [
        f.eventId,
        f.olavId,
        'no',
        'Cannot make it',
      ]),
    );
    const r = await asUser(db, f.olavId, (tx) =>
      tx.query<{ response: string; comment: string }>(
        'SELECT response, comment FROM attendance WHERE event_id = $1 AND user_id = $2',
        [f.eventId, f.olavId],
      ),
    );
    expect(r.rows[0]?.response).toBe('no');
    expect(r.rows[0]?.comment).toBe('Cannot make it');
  });

  it('member attendance row has present null', async () => {
    await asUser(db, f.miaId, (tx) =>
      tx.query('INSERT INTO attendance (event_id, user_id, response, comment) VALUES ($1, $2, $3, $4)', [
        f.eventId,
        f.miaId,
        'yes',
        'Looking forward to it',
      ]),
    );
    const r = await asUser(db, f.miaId, (tx) =>
      tx.query<{ present: boolean | null }>('SELECT present FROM attendance WHERE event_id = $1 AND user_id = $2', [
        f.eventId,
        f.miaId,
      ]),
    );
    expect(r.rows[0]?.present).toBeNull();
  });

  it('member cannot set present on their own attendance row', async () => {
    await asUser(db, f.miaId, (tx) =>
      tx.query('INSERT INTO attendance (event_id, user_id, response) VALUES ($1, $2, $3)', [f.eventId, f.miaId, 'yes']),
    );
    await asUser(db, f.miaId, (tx) =>
      tx.query('UPDATE attendance SET present = true, response = $3 WHERE event_id = $1 AND user_id = $2', [
        f.eventId,
        f.miaId,
        'maybe',
      ]),
    );
    const r = await asUser(db, f.miaId, (tx) =>
      tx.query<{ present: boolean | null; response: string }>(
        'SELECT present, response FROM attendance WHERE event_id = $1 AND user_id = $2',
        [f.eventId, f.miaId],
      ),
    );
    expect(r.rows[0]?.present).toBeNull();
    expect(r.rows[0]?.response).toBe('maybe');
  });

  it('member cannot write attendance for another user', async () => {
    await expectDenied(
      asUser(db, f.miaId, (tx) =>
        tx.query('INSERT INTO attendance (event_id, user_id, response) VALUES ($1, $2, $3)', [f.eventId, f.olavId, 'yes']),
      ),
    );
    expect(
      await countOf('SELECT COUNT(*)::int AS c FROM attendance WHERE event_id = $1 AND user_id = $2', [f.eventId, f.olavId]),
    ).toBe(0);

    // Olav's existing row cannot be changed by Mia either.
    await asUser(db, f.olavId, (tx) =>
      tx.query('INSERT INTO attendance (event_id, user_id, response) VALUES ($1, $2, $3)', [f.eventId, f.olavId, 'yes']),
    );
    const upd = await asUser(db, f.miaId, (tx) =>
      tx.query<{ event_id: string }>(
        "UPDATE attendance SET response = 'no' WHERE event_id = $1 AND user_id = $2 RETURNING event_id::text AS event_id",
        [f.eventId, f.olavId],
      ),
    );
    expect(upd.rows.length).toBe(0);
    const stored = await db.query<{ response: string }>('SELECT response FROM attendance WHERE event_id = $1 AND user_id = $2', [
      f.eventId,
      f.olavId,
    ]);
    expect(stored.rows[0]?.response).toBe('yes');
  });

  it('editor can set present on attendance', async () => {
    await asUser(db, f.editorId, (tx) =>
      tx.query('INSERT INTO attendance (event_id, user_id, response) VALUES ($1, $2, $3)', [f.eventId, f.miaId, 'yes']),
    );
    await asUser(db, f.editorId, (tx) =>
      tx.query('UPDATE attendance SET present = true WHERE event_id = $1 AND user_id = $2', [f.eventId, f.miaId]),
    );
    const r = await db.query<{ present: boolean }>('SELECT present FROM attendance WHERE event_id = $1 AND user_id = $2', [
      f.eventId,
      f.miaId,
    ]);
    expect(r.rows[0]?.present).toBe(true);
  });

  it('editor can update member response', async () => {
    await asUser(db, f.editorId, (tx) =>
      tx.query('INSERT INTO attendance (event_id, user_id, response) VALUES ($1, $2, $3)', [f.eventId, f.miaId, 'yes']),
    );
    await asUser(db, f.editorId, (tx) =>
      tx.query('UPDATE attendance SET response = $1 WHERE event_id = $2 AND user_id = $3', ['maybe', f.eventId, f.miaId]),
    );
    const r = await db.query<{ response: string }>('SELECT response FROM attendance WHERE event_id = $1 AND user_id = $2', [
      f.eventId,
      f.miaId,
    ]);
    expect(r.rows[0]?.response).toBe('maybe');
  });
});

describe('events.setlist_id foreign key', () => {
  it('deleting setlist sets event.setlist_id to null', async () => {
    await asUser(db, f.editorId, (tx) =>
      tx.query('UPDATE events SET setlist_id = $1 WHERE id = $2', [f.setlistId, f.eventId]),
    );
    const before = await db.query<{ setlist_id: string | null }>('SELECT setlist_id::text AS setlist_id FROM events WHERE id = $1', [
      f.eventId,
    ]);
    expect(before.rows[0]?.setlist_id).toBe(f.setlistId);

    await asService(db, (d) => d.query('DELETE FROM setlists WHERE id = $1', [f.setlistId]));

    const after = await db.query<{ setlist_id: string | null }>('SELECT setlist_id FROM events WHERE id = $1', [f.eventId]);
    expect(after.rows[0]?.setlist_id).toBeNull();
  });
});

describe('cascade delete', () => {
  it('deleting a song removes its setlist_items', async () => {
    await asUser(db, f.editorId, (tx) =>
      tx.query('INSERT INTO setlist_items (setlist_id, song_id, position) VALUES ($1, $2, 1)', [f.setlistId, f.song1Id]),
    );
    expect(await countOf('SELECT COUNT(*)::int AS c FROM setlist_items')).toBe(1);

    await asService(db, (d) => d.query('DELETE FROM songs WHERE id = $1', [f.song1Id]));

    expect(await countOf('SELECT COUNT(*)::int AS c FROM setlist_items')).toBe(0);
  });
});

describe('attendance_summary function', () => {
  interface SummaryRow {
    user_id: string;
    full_name: string;
    voice_part: string | null;
    events: number;
    present: number;
    absent: number;
    responded_yes: number;
  }

  it('editor gets exact counts per active member for the date range', async () => {
    // Rehearsal 1 (2025-01-15) and Rehearsal 2 (2025-01-20) are in range; the 01-08 and 02-01 events are not.
    // Mia: rehearsal 1 yes and present; rehearsal 2 no and absent (recorded by editor).
    await asUser(db, f.editorId, (tx) =>
      tx.query('INSERT INTO attendance (event_id, user_id, response, present) VALUES ($1, $2, $3, $4)', [
        f.rehearsal1Id,
        f.miaId,
        'yes',
        true,
      ]),
    );
    await asUser(db, f.editorId, (tx) =>
      tx.query('INSERT INTO attendance (event_id, user_id, response, present) VALUES ($1, $2, $3, $4)', [
        f.rehearsal2Id,
        f.miaId,
        'no',
        false,
      ]),
    );
    // Olav: rehearsal 1 yes and present (recorded by editor); rehearsal 2 maybe (no present value).
    await asUser(db, f.editorId, (tx) =>
      tx.query('INSERT INTO attendance (event_id, user_id, response, present) VALUES ($1, $2, $3, $4)', [
        f.rehearsal1Id,
        f.olavId,
        'yes',
        true,
      ]),
    );
    await asUser(db, f.olavId, (tx) =>
      tx.query('INSERT INTO attendance (event_id, user_id, response) VALUES ($1, $2, $3)', [f.rehearsal2Id, f.olavId, 'maybe']),
    );
    // An out-of-range attendance row must not be counted.
    await asUser(db, f.editorId, (tx) =>
      tx.query('INSERT INTO attendance (event_id, user_id, response, present) VALUES ($1, $2, $3, $4)', [
        f.eventId,
        f.miaId,
        'yes',
        true,
      ]),
    );

    const result = await asUser(db, f.editorId, (tx) =>
      tx.query<SummaryRow>(`SELECT * FROM attendance_summary('2025-01-15', '2025-01-20')`),
    );
    expect(result.rows.length).toBe(3);
    expect(result.rows.find((r) => r.user_id === f.perId)).toBeUndefined();

    const byId = new Map(result.rows.map((r) => [r.user_id, r]));

    expect(byId.get(f.miaId)).toMatchObject({ full_name: 'Mia', events: 2, present: 1, absent: 1, responded_yes: 1 });
    expect(byId.get(f.olavId)).toMatchObject({ full_name: 'Olav', events: 2, present: 1, absent: 0, responded_yes: 1 });
    expect(byId.get(f.editorId)).toMatchObject({ full_name: 'Ed', events: 2, present: 0, absent: 0, responded_yes: 0 });
  });

  it('member cannot call attendance_summary', async () => {
    await expectDenied(
      asUser(db, f.miaId, (tx) => tx.query('SELECT * FROM attendance_summary($1, $2)', ['2025-01-15', '2025-01-20'])),
    );
  });
});
