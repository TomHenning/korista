// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addUser, asUser, createDb, expectDenied } from './harness';

// Pen test 2026-12-15: an editor could point song_files.r2_key at any R2 object (e.g. the
// nightly database backup) and download it through a signed link.
let db: PGlite;
let editor: string;
let songId: string;
let otherSongId: string;

beforeAll(async () => {
  db = await createDb();
  editor = await addUser(db, { email: 'editor@test.no', name: 'Editor' });
  await db.query("UPDATE profiles SET status = 'active', role = 'editor' WHERE id = $1", [editor]);
  songId = (await db.query<{ id: string }>("INSERT INTO songs (title) VALUES ('A') RETURNING id")).rows[0]!.id;
  otherSongId = (await db.query<{ id: string }>("INSERT INTO songs (title) VALUES ('B') RETURNING id")).rows[0]!.id;
});

afterAll(async () => {
  await db.close();
});

function insertFile(key: string, mime = 'application/pdf', song = songId) {
  return asUser(db, editor, (tx) =>
    tx.query(
      `INSERT INTO song_files (song_id, kind, r2_key, filename, mime, size_bytes, uploaded_by)
       VALUES ($1, 'score', $2, 'x.pdf', $3, 10, $4) RETURNING id`,
      [song, key, mime, editor]
    )
  );
}

describe('song_files keys and types', () => {
  it('accepts a file in the song’s own folder', async () => {
    const res = await insertFile(`songs/${songId}/1234-x.pdf`);
    expect(res.rows).toHaveLength(1);
  });

  it('refuses a key outside the song folder (database backup)', async () => {
    await expectDenied(insertFile('backups/2026-12-16.json'));
  });

  it('refuses another song’s folder and path tricks', async () => {
    await expectDenied(insertFile(`songs/${otherSongId}/9-x.pdf`));
    await expectDenied(insertFile(`songs/${songId}/../../backups/2026-12-16.json`));
  });

  it('accepts the kinds the app has and refuses others', async () => {
    const add = (kind: string, n: number) =>
      asUser(db, editor, (tx) =>
        tx.query(
          `INSERT INTO song_files (song_id, kind, r2_key, filename, mime, size_bytes, uploaded_by)
           VALUES ($1, $2, $3, 'x.pdf', 'application/pdf', 10, $4)`,
          [songId, kind, `songs/${songId}/${n}-kind.pdf`, editor]
        )
      );
    for (const [i, kind] of ['score', 'audio', 'lyrics', 'other'].entries()) await add(kind, 300 + i);
    await expectDenied(add('poster', 310));
  });

  it('refuses types the Worker would not accept', async () => {
    await expectDenied(insertFile(`songs/${songId}/5-x.html`, 'text/html'));
  });

  it('lets an editor rename a file but not move it or change its type or size', async () => {
    const id = ((await insertFile(`songs/${songId}/77-y.pdf`)).rows[0] as { id: string }).id;
    await asUser(db, editor, (tx) => tx.query("UPDATE song_files SET filename = 'z.pdf' WHERE id = $1", [id]));
    const name = await db.query<{ filename: string }>('SELECT filename FROM song_files WHERE id = $1', [id]);
    expect(name.rows[0]?.filename).toBe('z.pdf');
    await expectDenied(asUser(db, editor, (tx) => tx.query(`UPDATE song_files SET r2_key = 'songs/${songId}/88-q.pdf' WHERE id = $1`, [id])));
    await expectDenied(asUser(db, editor, (tx) => tx.query("UPDATE song_files SET mime = 'image/png' WHERE id = $1", [id])));
    await expectDenied(asUser(db, editor, (tx) => tx.query('UPDATE song_files SET size_bytes = 1 WHERE id = $1', [id])));
  });
});
