// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addUser, asUser, createDb, expectDenied } from './harness';

let db: PGlite;
let editor: string;
let member: string;
let all: string;

async function makeUser(name: string, role: 'member' | 'editor'): Promise<string> {
  const id = await addUser(db, { email: `${name}@test.no`, name });
  await db.query("UPDATE profiles SET status = 'active', role = $2 WHERE id = $1", [id, role]);
  return id;
}

function post(user: string, asChoir: boolean) {
  return asUser(db, user, (tx) =>
    tx.query<{ id: string }>(
      "INSERT INTO messages (group_id, author_id, body, as_choir) VALUES ($1, $2, 'Hello', $3) RETURNING id::text AS id",
      [all, user, asChoir]
    )
  );
}

beforeAll(async () => {
  db = await createDb();
  editor = await makeUser('editor', 'editor');
  member = await makeUser('member', 'member');
  all = (await db.query<{ id: string }>("SELECT id::text AS id FROM groups WHERE kind = 'all'")).rows[0]!.id;
});

afterAll(async () => {
  await db.close();
});

describe('posting as the choir', () => {
  it('lets an editor post as the choir', async () => {
    const r = await post(editor, true);
    const row = await db.query<{ as_choir: boolean }>('SELECT as_choir FROM messages WHERE id = $1', [r.rows[0]!.id]);
    expect(row.rows[0]!.as_choir).toBe(true);
  });

  it('stops a member from posting as the choir', async () => {
    await expectDenied(post(member, true));
    await expect(post(member, false)).resolves.toBeTruthy();
  });

  it('stops a member from turning an own message into a choir post', async () => {
    const id = (await post(member, false)).rows[0]!.id;
    await expectDenied(
      asUser(db, member, (tx) => tx.query('UPDATE messages SET as_choir = true WHERE id = $1', [id]))
    );
    const row = await db.query<{ as_choir: boolean }>('SELECT as_choir FROM messages WHERE id = $1', [id]);
    expect(row.rows[0]!.as_choir).toBe(false);
  });
});
