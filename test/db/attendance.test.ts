// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addUser, asUser, createDb, expectDenied } from './harness';

interface Fixture {
  editorId: string;
  miaId: string;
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

async function scalar(sql: string, params: unknown[] = []): Promise<string> {
  const r = await db.query<{ id: string }>(sql, params);
  const row = r.rows[0];
  if (!row) {
    throw new Error(`no row returned: ${sql}`);
  }
  return row.id;
}

async function setState(id: string, status: string, role: string, voice: string | null): Promise<void> {
  await db.query('UPDATE profiles SET status = $2, role = $3, voice_part = $4 WHERE id = $1', [id, status, role, voice]);
}

async function seed(): Promise<Fixture> {
  const editorId = await addUser(db, { email: 'editor@test.no', name: 'Ed' });
  const miaId = await addUser(db, { email: 'mia@test.no', name: 'Mia' });

  await setState(editorId, 'active', 'editor', 'T1');
  await setState(miaId, 'active', 'member', 'B1');

  return { editorId, miaId };
}

describe('attendance_summary function', () => {
  it('editor gets correct counts for member with three events', async () => {
    const event1Id = await scalar(
      `INSERT INTO events (title, kind, starts_at, attendance_enabled)
       VALUES ('2025-01-15', 'rehearsal', '2025-01-15 18:00:00+00', true) RETURNING id::text AS id`,
    );
    const event2Id = await scalar(
      `INSERT INTO events (title, kind, starts_at, attendance_enabled)
       VALUES ('2025-01-16', 'rehearsal', '2025-01-16 18:00:00+00', true) RETURNING id::text AS id`,
    );
    const event3Id = await scalar(
      `INSERT INTO events (title, kind, starts_at, attendance_enabled)
       VALUES ('2025-01-17', 'rehearsal', '2025-01-17 18:00:00+00', true) RETURNING id::text AS id`,
    );

    await asUser(db, f.editorId, (tx) =>
      tx.query(
        'INSERT INTO attendance (event_id, user_id, response, present) VALUES ($1, $2, $3, $4)',
        [event1Id, f.miaId, 'yes', true],
      ),
    );
    await asUser(db, f.editorId, (tx) =>
      tx.query(
        'INSERT INTO attendance (event_id, user_id, response, present) VALUES ($1, $2, $3, $4)',
        [event2Id, f.miaId, 'yes', true],
      ),
    );
    await asUser(db, f.editorId, (tx) =>
      tx.query(
        'INSERT INTO attendance (event_id, user_id, response, present) VALUES ($1, $2, $3, $4)',
        [event3Id, f.miaId, 'yes', false],
      ),
    );

    const result = await asUser(db, f.editorId, (tx) =>
      tx.query<{ user_id: string; events: number; present: number; absent: number; responded_yes: number }>(
        `SELECT * FROM attendance_summary('2025-01-01', '2025-01-31')`,
      ),
    );

    const miaRow = result.rows.find((r) => r.user_id === f.miaId);
    expect(miaRow).toBeDefined();
    expect(miaRow!.events).toBe(3);
    expect(miaRow!.present).toBe(2);
    expect(miaRow!.absent).toBe(1);
    expect(miaRow!.responded_yes).toBe(3);
  });

  it('editor sees correct counts after adding fourth event with maybe response', async () => {
    const event1Id = await scalar(
      `INSERT INTO events (title, kind, starts_at, attendance_enabled)
       VALUES ('2025-01-15', 'rehearsal', '2025-01-15 18:00:00+00', true) RETURNING id::text AS id`,
    );
    const event2Id = await scalar(
      `INSERT INTO events (title, kind, starts_at, attendance_enabled)
       VALUES ('2025-01-16', 'rehearsal', '2025-01-16 18:00:00+00', true) RETURNING id::text AS id`,
    );
    const event3Id = await scalar(
      `INSERT INTO events (title, kind, starts_at, attendance_enabled)
       VALUES ('2025-01-17', 'rehearsal', '2025-01-17 18:00:00+00', true) RETURNING id::text AS id`,
    );
    const event4Id = await scalar(
      `INSERT INTO events (title, kind, starts_at, attendance_enabled)
       VALUES ('2025-01-18', 'rehearsal', '2025-01-18 18:00:00+00', true) RETURNING id::text AS id`,
    );

    await asUser(db, f.editorId, (tx) =>
      tx.query(
        'INSERT INTO attendance (event_id, user_id, response, present) VALUES ($1, $2, $3, $4)',
        [event1Id, f.miaId, 'yes', true],
      ),
    );
    await asUser(db, f.editorId, (tx) =>
      tx.query(
        'INSERT INTO attendance (event_id, user_id, response, present) VALUES ($1, $2, $3, $4)',
        [event2Id, f.miaId, 'yes', true],
      ),
    );
    await asUser(db, f.editorId, (tx) =>
      tx.query(
        'INSERT INTO attendance (event_id, user_id, response, present) VALUES ($1, $2, $3, $4)',
        [event3Id, f.miaId, 'yes', false],
      ),
    );
    await asUser(db, f.editorId, (tx) =>
      tx.query(
        'INSERT INTO attendance (event_id, user_id, response, present) VALUES ($1, $2, $3, $4)',
        [event4Id, f.miaId, 'maybe', null],
      ),
    );

    const result = await asUser(db, f.editorId, (tx) =>
      tx.query<{ user_id: string; events: number; present: number; absent: number; responded_yes: number }>(
        `SELECT * FROM attendance_summary('2025-01-01', '2025-01-31')`,
      ),
    );

    const miaRow = result.rows.find((r) => r.user_id === f.miaId);
    expect(miaRow).toBeDefined();
    expect(miaRow!.events).toBe(4);
    expect(miaRow!.present).toBe(2);
    expect(miaRow!.absent).toBe(1);
    expect(miaRow!.responded_yes).toBe(3);
  });

  it('member cannot call attendance_summary', async () => {
    await expectDenied(
      asUser(db, f.miaId, (tx) => tx.query('SELECT * FROM attendance_summary($1, $2)', ['2025-01-01', '2025-01-31'])),
    );
  });
});

describe('attendance privacy', () => {
  type Counts = { voice_part: string | null; yes: number; no: number; maybe: number; unanswered: number };

  async function newEvent(): Promise<string> {
    return scalar(
      `INSERT INTO events (title, kind, starts_at) VALUES ('Rehearsal', 'rehearsal', '2025-02-01 18:00:00+00')
       RETURNING id::text AS id`,
    );
  }

  async function answer(eventId: string, userId: string, response: string): Promise<void> {
    await db.query('INSERT INTO attendance (event_id, user_id, response) VALUES ($1, $2, $3)', [
      eventId,
      userId,
      response,
    ]);
  }

  async function activeMember(email: string, voice: string | null): Promise<string> {
    const id = await addUser(db, { email, name: email });
    await setState(id, 'active', 'member', voice);
    return id;
  }

  async function countsAs(userId: string, eventId: string): Promise<Counts[]> {
    const r = await asUser(db, userId, (tx) =>
      tx.query<Counts>('SELECT * FROM event_response_counts($1)', [eventId]),
    );
    return r.rows;
  }

  it('a member reads only their own answer', async () => {
    const eventId = await newEvent();
    await answer(eventId, f.miaId, 'yes');
    await answer(eventId, f.editorId, 'no');

    const r = await asUser(db, f.miaId, (tx) =>
      tx.query<{ user_id: string }>('SELECT user_id::text FROM attendance WHERE event_id = $1', [eventId]),
    );
    expect(r.rows.map((row) => row.user_id)).toEqual([f.miaId]);
  });

  it('an editor reads every answer', async () => {
    const eventId = await newEvent();
    await answer(eventId, f.miaId, 'yes');
    await answer(eventId, f.editorId, 'no');

    const r = await asUser(db, f.editorId, (tx) =>
      tx.query('SELECT user_id FROM attendance WHERE event_id = $1', [eventId]),
    );
    expect(r.rows).toHaveLength(2);
  });

  it('counts answers per voice part and pools parts too small to show on their own', async () => {
    const eventId = await newEvent();
    // T1: the editor and two more; B1: Mia and two more; B2: one member alone
    const t1b = await activeMember('t1b@test.no', 'T1');
    await activeMember('t1c@test.no', 'T1');
    const b1b = await activeMember('b1b@test.no', 'B1');
    const b1c = await activeMember('b1c@test.no', 'B1');
    const b2 = await activeMember('b2@test.no', 'B2');
    await answer(eventId, f.editorId, 'yes');
    await answer(eventId, t1b, 'no');
    await answer(eventId, f.miaId, 'yes');
    await answer(eventId, b1b, 'yes');
    await answer(eventId, b1c, 'maybe');
    await answer(eventId, b2, 'no');

    // B2 alone would show one person's answer. T1 and B1 are equally small, so the one
    // furthest down the choir's order (B1) joins B2 in the pooled row.
    expect(await countsAs(f.miaId, eventId)).toEqual([
      { voice_part: 'T1', yes: 1, no: 1, maybe: 0, unanswered: 1 },
      { voice_part: null, yes: 2, no: 1, maybe: 1, unanswered: 0 },
    ]);
  });

  it('shows every part on its own when each has at least three members besides the caller', async () => {
    const eventId = await newEvent();
    await activeMember('t1b@test.no', 'T1');
    await activeMember('t1c@test.no', 'T1');
    await activeMember('t1d@test.no', 'T1');
    await activeMember('b1b@test.no', 'B1');
    await activeMember('b1c@test.no', 'B1');
    await answer(eventId, f.miaId, 'maybe');

    expect(await countsAs(f.editorId, eventId)).toEqual([
      { voice_part: 'T1', yes: 0, no: 0, maybe: 0, unanswered: 4 },
      { voice_part: 'B1', yes: 0, no: 0, maybe: 1, unanswered: 2 },
    ]);
  });

  it('a member cannot reveal a small part by moving into it', async () => {
    const eventId = await newEvent();
    // T1 has the editor and one more; Mia moves from B1 into T1 to make it three. Counted with
    // her, T1 would be shown as yes 2 and her own answer, giving away both the others' answers.
    const t1b = await activeMember('t1b@test.no', 'T1');
    for (const email of ['b1b@test.no', 'b1c@test.no', 'b1d@test.no', 'b1e@test.no']) {
      await activeMember(email, 'B1');
    }
    for (const email of ['b2a@test.no', 'b2b@test.no', 'b2c@test.no']) {
      await activeMember(email, 'B2');
    }
    await answer(eventId, f.editorId, 'yes');
    await answer(eventId, t1b, 'yes');
    await setState(f.miaId, 'active', 'member', 'T1');

    expect(await countsAs(f.miaId, eventId)).toEqual([
      { voice_part: 'B1', yes: 0, no: 0, maybe: 0, unanswered: 4 },
      { voice_part: null, yes: 2, no: 0, maybe: 0, unanswered: 4 },
    ]);
  });

  it('a part is shown on its own only to callers it has three other members for', async () => {
    const eventId = await newEvent();
    const t1b = await activeMember('t1b@test.no', 'T1');
    await activeMember('t1c@test.no', 'T1');
    await activeMember('b1b@test.no', 'B1');
    await activeMember('b1c@test.no', 'B1');
    await activeMember('b1d@test.no', 'B1');

    // Mia (B1) sees T1's three members on their own.
    expect((await countsAs(f.miaId, eventId)).map((r) => r.voice_part)).toEqual(['T1', 'B1']);
    // For a T1 member the other two are too few, so T1 is pooled with the smallest other part.
    expect(await countsAs(t1b, eventId)).toEqual([
      { voice_part: null, yes: 0, no: 0, maybe: 0, unanswered: 7 },
    ]);
  });

  it('a member who is not active cannot get the counts', async () => {
    const eventId = await newEvent();
    const pending = await addUser(db, { email: 'pending@test.no', name: 'Pending' });
    await expectDenied(
      asUser(db, pending, (tx) => tx.query('SELECT * FROM event_response_counts($1)', [eventId])),
    );
  });
});
