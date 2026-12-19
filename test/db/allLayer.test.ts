// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addUser, asUser, createDb, expectDenied } from './harness';

let db: PGlite;
let editor: string;
let member: string;
let file: string;
let song: string;
let all: string;
let voiceB1: string;

async function makeUser(name: string, role: 'member' | 'editor'): Promise<string> {
  const id = await addUser(db, { email: `${name}@test.no`, name });
  await db.query("UPDATE profiles SET status = 'active', role = $2, voice_part = 'B1' WHERE id = $1", [id, role]);
  return id;
}

function draw(user: string, page: number, groupId: string | null) {
  return asUser(db, user, (tx) =>
    tx.query<{ id: string }>(
      `INSERT INTO score_annotations (file_id, page, author_id, group_id, data)
       VALUES ($1, $2, $3, $4, '{"shapes":[]}') RETURNING id::text AS id`,
      [file, page, user, groupId]
    )
  );
}

beforeAll(async () => {
  db = await createDb();
  editor = await makeUser('editor', 'editor');
  member = await makeUser('member', 'member');
  const group = async (kind: string) =>
    (await db.query<{ id: string }>('SELECT id::text AS id FROM groups WHERE kind = $1 ORDER BY slug LIMIT 1', [kind])).rows[0]!.id;
  all = await group('all');
  voiceB1 = (await db.query<{ id: string }>("SELECT id::text AS id FROM groups WHERE voice_part = 'B1'")).rows[0]!.id;
  song = (await db.query<{ id: string }>("INSERT INTO songs (title) VALUES ('Song') RETURNING id::text AS id")).rows[0]!.id;
  file = (
    await db.query<{ id: string }>(
      `INSERT INTO song_files (song_id, kind, r2_key, filename, mime, size_bytes, uploaded_by)
       VALUES ($1, 'score', $2, 'score.pdf', 'application/pdf', 1, $3) RETURNING id::text AS id`,
      [song, `songs/${song}/score.pdf`, editor]
    )
  ).rows[0]!.id;
});

afterAll(async () => {
  await db.close();
});

describe('the layer shared with the whole choir', () => {
  it('an editor can draw on it', async () => {
    const r = await draw(editor, 1, all);
    expect(r.rows).toHaveLength(1);
  });

  it('a member cannot draw on it', async () => {
    await expectDenied(draw(member, 1, all));
  });

  it('a member cannot move a private note to it', async () => {
    const id = (await draw(member, 2, null)).rows[0]!.id;
    await expectDenied(
      asUser(db, member, (tx) => tx.query('UPDATE score_annotations SET group_id = $1 WHERE id = $2', [all, id]))
    );
  });

  it('a member still draws privately and on their own voice part layer', async () => {
    expect((await draw(member, 3, null)).rows).toHaveLength(1);
    expect((await draw(member, 3, voiceB1)).rows).toHaveLength(1);
  });

  it('a member still sees what an editor drew on it', async () => {
    const id = (await draw(editor, 4, all)).rows[0]!.id;
    const r = await asUser(db, member, (tx) =>
      tx.query<{ id: string }>('SELECT id::text AS id FROM score_annotations WHERE id = $1', [id])
    );
    expect(r.rows).toHaveLength(1);
  });
});
