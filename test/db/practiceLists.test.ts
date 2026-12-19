// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addUser, asAnon, asUser, createDb, expectDenied } from './harness';

let db: PGlite;
let editor: string;
let member: string;
let songA: string;
let songB: string;
let list: string;

async function makeUser(target: PGlite, name: string, role: 'member' | 'editor'): Promise<string> {
  const id = await addUser(target, { email: `${name}@test.no`, name });
  await target.query("UPDATE profiles SET status = 'active', role = $2 WHERE id = $1", [id, role]);
  return id;
}

async function insertId(target: PGlite, sql: string, params: unknown[] = []): Promise<string> {
  return (await target.query<{ id: string }>(`${sql} RETURNING id::text AS id`, params)).rows[0]!.id;
}

async function songsOf(id: string): Promise<string[]> {
  const r = await db.query<{ song_id: string }>(
    'SELECT song_id::text AS song_id FROM practice_list_songs WHERE practice_list_id = $1 ORDER BY position',
    [id]
  );
  return r.rows.map((row) => row.song_id);
}

function save(user: string, name: string, songIds: string[], notes: string | null = null) {
  return asUser(db, user, (tx) =>
    tx.query('SELECT save_practice_list($1, $2, $3, $4::uuid[])', [list, name, notes, songIds])
  );
}

function setCurrent(user: string, id: string, current: boolean) {
  return asUser(db, user, (tx) => tx.query('SELECT set_current_practice_list($1, $2)', [id, current]));
}

async function currentIds(): Promise<string[]> {
  const r = await db.query<{ id: string }>('SELECT id::text AS id FROM practice_lists WHERE is_current');
  return r.rows.map((row) => row.id);
}

beforeAll(async () => {
  db = await createDb();
  editor = await makeUser(db, 'editor', 'editor');
  member = await makeUser(db, 'member', 'member');
  songA = await insertId(db, "INSERT INTO songs (title) VALUES ('Song A')");
  songB = await insertId(db, "INSERT INTO songs (title) VALUES ('Song B')");
});

beforeEach(async () => {
  list = await insertId(db, "INSERT INTO practice_lists (name) VALUES ('Høst 2027')");
});

afterAll(async () => {
  await db.close();
});

describe('practice lists', () => {
  it('saves name, notes and songs in list order, replacing the old songs', async () => {
    await save(editor, ' Vår 2028 ', [songB, songA], 'Mostly Grieg');
    expect(await songsOf(list)).toEqual([songB, songA]);
    const r = await db.query<{ name: string; notes: string }>('SELECT name, notes FROM practice_lists WHERE id = $1', [list]);
    expect(r.rows[0]).toEqual({ name: 'Vår 2028', notes: 'Mostly Grieg' });

    await save(editor, 'Vår 2028', [songA]);
    expect(await songsOf(list)).toEqual([songA]);
    await save(editor, 'Vår 2028', []);
    expect(await songsOf(list)).toEqual([]);
  });

  it('keeps the old songs when the new list is invalid (one transaction)', async () => {
    await save(editor, 'Høst 2027', [songA]);
    await expect(save(editor, 'Høst 2027', [songB, songB])).rejects.toThrow();
    await expect(save(editor, '  ', [songB])).rejects.toThrow(/name/);
    expect(await songsOf(list)).toEqual([songA]);
  });

  it('lets members read lists and their songs, and only editors change them', async () => {
    await save(editor, 'Høst 2027', [songA]);
    const seen = await asUser(db, member, (tx) =>
      tx.query<{ n: number }>('SELECT count(*)::int AS n FROM practice_list_songs WHERE practice_list_id = $1', [list])
    );
    expect(seen.rows[0]!.n).toBe(1);

    await expectDenied(save(member, 'Mine', [songB]));
    await expectDenied(asUser(db, member, (tx) => tx.query("INSERT INTO practice_lists (name) VALUES ('Mine')")));
    const deleted = await asUser(db, member, (tx) => tx.query('DELETE FROM practice_lists WHERE id = $1 RETURNING id', [list]));
    expect(deleted.rows).toEqual([]);
  });

  it('lets editors add songs to the end of a list, as the repertoire page does, and not members', async () => {
    await save(editor, 'Høst 2027', [songA]);
    const add = (user: string) =>
      asUser(db, user, (tx) =>
        tx.query('INSERT INTO practice_list_songs (practice_list_id, song_id, position) VALUES ($1, $2, 2)', [list, songB])
      );
    await expectDenied(add(member));
    expect(await songsOf(list)).toEqual([songA]);
    await add(editor);
    expect(await songsOf(list)).toEqual([songA, songB]);
  });

  it('shows visitors nothing and lets them change nothing', async () => {
    await expectDenied(asAnon(db, (tx) => tx.query('SELECT * FROM practice_lists')));
    await expectDenied(asAnon(db, (tx) => tx.query('SELECT save_practice_list($1, $2, NULL, $3::uuid[])', [list, 'X', []])));
  });

  it('fails for a list that does not exist', async () => {
    await expect(
      asUser(db, editor, (tx) =>
        tx.query("SELECT save_practice_list('00000000-0000-0000-0000-000000000000', 'X', NULL, '{}')")
      )
    ).rejects.toThrow(/not found/);
  });

  it('can hold a concert and a rehearsal; deleting the list keeps both', async () => {
    const concert = await insertId(db, "INSERT INTO setlists (name, practice_list_id) VALUES ('Høstkonsert', $1)", [list]);
    const rehearsal = await insertId(
      db,
      "INSERT INTO events (title, kind, starts_at, practice_list_id) VALUES ('Øvelse', 'rehearsal', now(), $1)",
      [list]
    );
    await asUser(db, editor, (tx) => tx.query('DELETE FROM practice_lists WHERE id = $1', [list]));
    const s = await db.query<{ p: string | null }>('SELECT practice_list_id AS p FROM setlists WHERE id = $1', [concert]);
    const e = await db.query<{ p: string | null }>('SELECT practice_list_id AS p FROM events WHERE id = $1', [rehearsal]);
    expect([s.rows[0]?.p, e.rows[0]?.p]).toEqual([null, null]);
  });
});

describe('current practice list', () => {
  it('keeps at most one list current', async () => {
    const first = list;
    await setCurrent(editor, first, true);
    expect(await currentIds()).toEqual([first]);

    const second = await insertId(db, "INSERT INTO practice_lists (name) VALUES ('Vår 2028')");
    await setCurrent(editor, second, true);
    expect(await currentIds()).toEqual([second]);

    await expect(db.query('UPDATE practice_lists SET is_current = true WHERE id = $1', [first])).rejects.toThrow();
  });

  it('unmarking one list leaves another current one alone', async () => {
    const other = await insertId(db, "INSERT INTO practice_lists (name) VALUES ('Other')");
    await setCurrent(editor, other, true);
    await setCurrent(editor, list, false);
    expect(await currentIds()).toEqual([other]);
  });

  it('an archived list cannot be current', async () => {
    await db.query('UPDATE practice_lists SET archived = true WHERE id = $1', [list]);
    await expect(setCurrent(editor, list, true)).rejects.toThrow();
  });

  it('lets only editors choose; members and visitors cannot', async () => {
    await expectDenied(setCurrent(member, list, true));
    await expectDenied(asAnon(db, (tx) => tx.query('SELECT set_current_practice_list($1, true)', [list])));
    await expect(
      asUser(db, member, (tx) => tx.query('UPDATE practice_lists SET is_current = true WHERE id = $1 RETURNING id', [list]))
    ).resolves.toMatchObject({ rows: [] });
  });

  it('fails for a list that does not exist', async () => {
    await expect(setCurrent(editor, '00000000-0000-0000-0000-000000000000', true)).rejects.toThrow(/not found/);
  });
});
