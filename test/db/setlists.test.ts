// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addUser, asAnon, asUser, createDb, expectDenied } from './harness';

let db: PGlite;
let editor: string;
let member: string;
let songA: string;
let songB: string;
let setlist: string;

async function makeUser(name: string, role: 'member' | 'editor'): Promise<string> {
  const id = await addUser(db, { email: `${name}@test.no`, name });
  await db.query("UPDATE profiles SET status = 'active', role = $2 WHERE id = $1", [id, role]);
  return id;
}

type Row = { kind: string; song_id: string | null; title: string | null; note: string | null; position: number };

async function items(): Promise<Row[]> {
  const r = await db.query<Row>(
    'SELECT kind, song_id::text AS song_id, title, note, position FROM setlist_items WHERE setlist_id = $1 ORDER BY position',
    [setlist]
  );
  return r.rows;
}

function save(user: string, name: string, list: unknown[], notes: string | null = null) {
  return asUser(db, user, (tx) =>
    tx.query('SELECT save_setlist($1, $2, $3, $4::jsonb)', [setlist, name, notes, JSON.stringify(list)])
  );
}

beforeAll(async () => {
  db = await createDb();
  editor = await makeUser('editor', 'editor');
  member = await makeUser('member', 'member');
  songA = (await db.query<{ id: string }>("INSERT INTO songs (title) VALUES ('Song A') RETURNING id::text AS id")).rows[0]!.id;
  songB = (await db.query<{ id: string }>("INSERT INTO songs (title) VALUES ('Song B') RETURNING id::text AS id")).rows[0]!.id;
});

beforeEach(async () => {
  setlist = (await db.query<{ id: string }>("INSERT INTO setlists (name) VALUES ('Christmas concert') RETURNING id::text AS id")).rows[0]!.id;
});

afterAll(async () => {
  await db.close();
});

describe('setlists', () => {
  it('saves songs, breaks and headings in programme order', async () => {
    await save(editor, '  Christmas concert 2027 ', [
      { kind: 'heading', title: 'Part 1' },
      { kind: 'song', song_id: songA, note: ' Solo: Alex ' },
      { kind: 'break', title: 'Interval, 15 min' },
      { kind: 'song', song_id: songB },
      { kind: 'break' },
    ], '  Black clothes ');

    expect(await items()).toEqual([
      { kind: 'heading', song_id: null, title: 'Part 1', note: null, position: 1 },
      { kind: 'song', song_id: songA, title: null, note: 'Solo: Alex', position: 2 },
      { kind: 'break', song_id: null, title: 'Interval, 15 min', note: null, position: 3 },
      { kind: 'song', song_id: songB, title: null, note: null, position: 4 },
      { kind: 'break', song_id: null, title: null, note: null, position: 5 },
    ]);
    const s = await db.query<{ name: string; notes: string }>('SELECT name, notes FROM setlists WHERE id = $1', [setlist]);
    expect(s.rows[0]).toEqual({ name: 'Christmas concert 2027', notes: 'Black clothes' });
  });

  it('replaces the old items, and an empty list clears them', async () => {
    await save(editor, 'Christmas concert', [{ kind: 'song', song_id: songA }, { kind: 'song', song_id: songB }]);
    await save(editor, 'Christmas concert', [{ kind: 'song', song_id: songB }]);
    expect((await items()).map((i) => i.song_id)).toEqual([songB]);
    await save(editor, 'Christmas concert', []);
    expect(await items()).toEqual([]);
  });

  it('keeps the old items when the new list is invalid (one transaction)', async () => {
    await save(editor, 'Christmas concert', [{ kind: 'song', song_id: songA }]);
    // A song item without a song breaks a check constraint halfway through.
    await expect(save(editor, 'New name', [{ kind: 'song', song_id: songB }, { kind: 'song' }])).rejects.toThrow();
    expect((await items()).map((i) => i.song_id)).toEqual([songA]);
    const s = await db.query<{ name: string }>('SELECT name FROM setlists WHERE id = $1', [setlist]);
    expect(s.rows[0]!.name).toBe('Christmas concert');
  });

  it('rejects a heading without a title, a break with a song and an empty name', async () => {
    await expect(save(editor, 'X', [{ kind: 'heading' }])).rejects.toThrow();
    await expect(save(editor, 'X', [{ kind: 'break', song_id: songA }])).rejects.toThrow();
    await expect(save(editor, 'X', [{ kind: 'encore' }])).rejects.toThrow();
    await expect(save(editor, '   ', [])).rejects.toThrow(/name/);
  });

  it('lets only editors save; members and visitors cannot', async () => {
    await expectDenied(save(member, 'Hack', []));
    await expectDenied(
      asAnon(db, (tx) => tx.query("SELECT save_setlist($1, 'Hack', null, '[]'::jsonb)", [setlist]))
    );
  });

  it('lets members read setlists and their items, and editors archive them', async () => {
    await save(editor, 'Christmas concert', [{ kind: 'break', title: 'Interval' }]);
    const seen = await asUser(db, member, (tx) =>
      tx.query<{ kind: string }>('SELECT kind FROM setlist_items WHERE setlist_id = $1', [setlist])
    );
    expect(seen.rows).toEqual([{ kind: 'break' }]);

    await asUser(db, editor, (tx) => tx.query('UPDATE setlists SET archived = true WHERE id = $1', [setlist]));
    const s = await db.query<{ archived: boolean }>('SELECT archived FROM setlists WHERE id = $1', [setlist]);
    expect(s.rows[0]!.archived).toBe(true);
  });

  it('saves a contribution by others with its title, and refuses one without', async () => {
    await save(editor, 'Concert', [{ kind: 'external', title: 'Kulturskolens strykere', note: 'Two movements' }]);
    expect(await items()).toEqual([
      { kind: 'external', song_id: null, title: 'Kulturskolens strykere', note: 'Two movements', position: 1 },
    ]);
    await expect(save(editor, 'Concert', [{ kind: 'external' }])).rejects.toThrow();
    await expect(save(editor, 'Concert', [{ kind: 'external', title: 'Guests', song_id: songA }])).rejects.toThrow();
  });

  it('existing song items stay valid: kind defaults to song', async () => {
    await db.query('INSERT INTO setlist_items (setlist_id, song_id, position) VALUES ($1, $2, 1)', [setlist, songA]);
    expect((await items())[0]!.kind).toBe('song');
  });
});
