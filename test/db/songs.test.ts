// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addUser, asUser, createDb, expectDenied } from './harness';

interface Fixture {
  editorId: string;
  b1Id: string;
  t1Id: string;
  noVoiceId: string;
  customId: string;
  pendingId: string;
  customGroupId: string;
  songId: string;
  b1AudioId: string;
  t1AudioId: string;
  allAudioId: string;
  scoreId: string;
}

let db: PGlite;
let f: Fixture;

// A fresh database per test keeps the tests independent.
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

async function addFile(
  songId: string,
  kind: string,
  voice: string | null,
  filename: string,
  mime: string,
  uploaderId: string,
): Promise<string> {
  return scalarId(
    `INSERT INTO song_files (song_id, kind, voice_part, r2_key, filename, mime, size_bytes, uploaded_by)
     VALUES ($1, $2, $3, $4, $5, $6, 1000, $7) RETURNING id::text AS id`,
    [songId, kind, voice, `songs/${songId}/${filename}`, filename, mime, uploaderId],
  );
}

async function seed(): Promise<Fixture> {
  const editorId = await addUser(db, { email: 'editor@test.no', name: 'Editor User' });
  const b1Id = await addUser(db, { email: 'b1@test.no', name: 'B1 Member' });
  const t1Id = await addUser(db, { email: 't1@test.no', name: 'T1 Member' });
  const noVoiceId = await addUser(db, { email: 'novoice@test.no', name: 'No Voice Member' });
  const customId = await addUser(db, { email: 'custom@test.no', name: 'Custom Member' });
  const pendingId = await addUser(db, { email: 'pending@test.no', name: 'Pending User' });

  await setState(editorId, 'active', 'editor', null);
  await setState(b1Id, 'active', 'member', 'B1');
  await setState(t1Id, 'active', 'member', 'T1');
  await setState(noVoiceId, 'active', 'member', null);
  await setState(customId, 'active', 'member', 'B1');
  await setState(pendingId, 'pending', 'member', null);

  const customGroupId = await scalarId(
    `INSERT INTO groups (slug, name_nb, name_en, kind)
     VALUES ('custom-group', 'Tilpasset', 'Custom', 'custom') RETURNING id::text AS id`,
  );
  await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [customGroupId, customId]);

  const songId = await scalarId(
    `INSERT INTO songs (title, composer, status) VALUES ('Test Song', 'Test Composer', 'active')
     RETURNING id::text AS id`,
  );

  const b1AudioId = await addFile(songId, 'audio', 'B1', 'audio-b1.mp3', 'audio/mpeg', editorId);
  const t1AudioId = await addFile(songId, 'audio', 'T1', 'audio-t1.mp3', 'audio/mpeg', editorId);
  const allAudioId = await addFile(songId, 'audio', null, 'audio-all.mp3', 'audio/mpeg', editorId);
  const scoreId = await addFile(songId, 'score', null, 'score.pdf', 'application/pdf', editorId);

  return {
    editorId,
    b1Id,
    t1Id,
    noVoiceId,
    customId,
    pendingId,
    customGroupId,
    songId,
    b1AudioId,
    t1AudioId,
    allAudioId,
    scoreId,
  };
}

function idsOf(rows: { id: string }[]): string[] {
  return rows.map((r) => r.id);
}

async function insertAnnotation(userId: string, page: number, groupId: string | null): Promise<string> {
  const r = await asUser(db, userId, (tx) =>
    tx.query<{ id: string }>(
      `INSERT INTO score_annotations (file_id, page, author_id, group_id, data)
       VALUES ($1, $2, $3, $4, '{"shapes":[]}') RETURNING id::text AS id`,
      [f.scoreId, page, userId, groupId],
    ),
  );
  const row = r.rows[0];
  if (!row) {
    throw new Error('annotation insert returned no row');
  }
  return row.id;
}

describe('songs table', () => {
  it('an active member can read songs', async () => {
    const r = await asUser(db, f.b1Id, (tx) => tx.query<{ title: string }>('SELECT title FROM songs'));
    expect(r.rows.map((row) => row.title)).toEqual(['Test Song']);
  });

  it('an active member cannot insert a song', async () => {
    await expectDenied(
      asUser(db, f.b1Id, (tx) =>
        tx.query("INSERT INTO songs (title, status) VALUES ('Unauthorized Song', 'active')"),
      ),
    );
    expect(await countOf('SELECT COUNT(*)::int AS c FROM songs')).toBe(1);
  });

  it('an editor can insert and update a song', async () => {
    const id = await asUser(db, f.editorId, (tx) =>
      tx.query<{ id: string }>(
        "INSERT INTO songs (title, composer, status) VALUES ('Editor Song', 'Editor Composer', 'upcoming') RETURNING id::text AS id",
      ),
    ).then((r) => r.rows[0]?.id);
    expect(id).toBeDefined();
    expect(await countOf("SELECT COUNT(*)::int AS c FROM songs WHERE title = 'Editor Song'")).toBe(1);

    const updated = await asUser(db, f.editorId, (tx) =>
      tx.query<{ id: string }>("UPDATE songs SET title = 'Updated Song' WHERE id = $1 RETURNING id::text AS id", [
        id,
      ]),
    );
    expect(updated.rows.length).toBe(1);
    expect(await countOf("SELECT COUNT(*)::int AS c FROM songs WHERE title = 'Updated Song'")).toBe(1);
  });

  it('a pending user cannot read songs', async () => {
    const r = await asUser(db, f.pendingId, (tx) => tx.query<{ id: string }>('SELECT id::text AS id FROM songs'));
    expect(r.rows.length).toBe(0);
    expect(await countOf('SELECT COUNT(*)::int AS c FROM songs')).toBe(1);
  });
});

describe('song_files visibility', () => {
  it('a B1 member sees B1 audio, null-voice audio and score files, but not T1 audio', async () => {
    const r = await asUser(db, f.b1Id, (tx) => tx.query<{ id: string }>('SELECT id::text AS id FROM song_files'));
    const ids = idsOf(r.rows);
    expect(ids).toContain(f.b1AudioId);
    expect(ids).toContain(f.allAudioId);
    expect(ids).toContain(f.scoreId);
    expect(ids).not.toContain(f.t1AudioId);
  });

  it('a member without a voice part sees null-voice audio but not voice-specific audio', async () => {
    const r = await asUser(db, f.noVoiceId, (tx) => tx.query<{ id: string }>('SELECT id::text AS id FROM song_files'));
    const ids = idsOf(r.rows);
    expect(ids).toContain(f.allAudioId);
    expect(ids).toContain(f.scoreId);
    expect(ids).not.toContain(f.b1AudioId);
    expect(ids).not.toContain(f.t1AudioId);
  });

  it('an editor sees all audio files', async () => {
    const r = await asUser(db, f.editorId, (tx) => tx.query<{ id: string }>('SELECT id::text AS id FROM song_files'));
    const ids = idsOf(r.rows);
    expect(ids).toContain(f.b1AudioId);
    expect(ids).toContain(f.t1AudioId);
    expect(ids).toContain(f.allAudioId);
    expect(ids).toContain(f.scoreId);
  });
});

describe('score_annotations', () => {
  it('a private annotation by user A is invisible to user B', async () => {
    const annId = await insertAnnotation(f.b1Id, 1, null);
    const r = await asUser(db, f.t1Id, (tx) =>
      tx.query<{ id: string }>('SELECT id::text AS id FROM score_annotations WHERE file_id = $1', [f.scoreId]),
    );
    expect(idsOf(r.rows)).not.toContain(annId);
  });

  it('user A can read their own private annotation', async () => {
    const annId = await insertAnnotation(f.b1Id, 1, null);
    const r = await asUser(db, f.b1Id, (tx) =>
      tx.query<{ id: string }>('SELECT id::text AS id FROM score_annotations WHERE id = $1', [annId]),
    );
    expect(r.rows.length).toBe(1);
  });

  it('a shared annotation is visible to group members but not to non-members', async () => {
    const annId = await insertAnnotation(f.customId, 2, f.customGroupId);
    const member = await asUser(db, f.customId, (tx) =>
      tx.query<{ id: string }>('SELECT id::text AS id FROM score_annotations WHERE id = $1', [annId]),
    );
    expect(member.rows.length).toBe(1);
    const nonMember = await asUser(db, f.b1Id, (tx) =>
      tx.query<{ id: string }>('SELECT id::text AS id FROM score_annotations WHERE id = $1', [annId]),
    );
    expect(nonMember.rows.length).toBe(0);
  });

  it('a user cannot insert an annotation with another author_id', async () => {
    await expectDenied(
      asUser(db, f.b1Id, (tx) =>
        tx.query(
          'INSERT INTO score_annotations (file_id, page, author_id, group_id, data) VALUES ($1, 3, $2, NULL, $3)',
          [f.scoreId, f.editorId, '{"shapes":[]}'],
        ),
      ),
    );
  });

  it('a user cannot insert an annotation shared to a group they are not in', async () => {
    await expectDenied(
      asUser(db, f.b1Id, (tx) =>
        tx.query(
          'INSERT INTO score_annotations (file_id, page, author_id, group_id, data) VALUES ($1, 4, $2, $3, $4)',
          [f.scoreId, f.b1Id, f.customGroupId, '{"shapes":[]}'],
        ),
      ),
    );
  });

  it('a user cannot update or delete another user annotation', async () => {
    const annId = await insertAnnotation(f.b1Id, 1, null);

    // RLS filters the rows out, so the statement affects zero rows instead of failing.
    const upd = await asUser(db, f.t1Id, (tx) =>
      tx.query<{ id: string }>(
        `UPDATE score_annotations SET data = '{"shapes":[{"t":"text","x":0,"y":0,"s":"hacked"}]}'
         WHERE id = $1 RETURNING id::text AS id`,
        [annId],
      ),
    );
    expect(upd.rows.length).toBe(0);

    const del = await asUser(db, f.t1Id, (tx) =>
      tx.query<{ id: string }>('DELETE FROM score_annotations WHERE id = $1 RETURNING id::text AS id', [annId]),
    );
    expect(del.rows.length).toBe(0);

    const stored = await db.query<{ data: unknown }>('SELECT data FROM score_annotations WHERE id = $1', [annId]);
    expect(stored.rows[0]?.data).toEqual({ shapes: [] });
  });

  it('two annotations with the same file, page, author and null group violate the unique constraint', async () => {
    await insertAnnotation(f.b1Id, 1, null);
    let message = '';
    try {
      await insertAnnotation(f.b1Id, 1, null);
    } catch (err) {
      message = err instanceof Error ? err.message : String(err);
    }
    expect(message).toMatch(/duplicate key|unique/i);
  });
});

describe('lyric_notes', () => {
  it('has no notes on lyrics', async () => {
    const r = await db.query<{ t: string | null }>("SELECT to_regclass('public.lyric_notes')::text AS t");
    expect(r.rows[0]?.t).toBeNull();
  });
});

describe('cascade delete', () => {
  it('deleting a song cascades to its files and annotations', async () => {
    await insertAnnotation(f.b1Id, 1, null);

    expect(await countOf('SELECT COUNT(*)::int AS c FROM song_files WHERE song_id = $1', [f.songId])).toBe(4);
    expect(await countOf('SELECT COUNT(*)::int AS c FROM score_annotations WHERE file_id = $1', [f.scoreId])).toBe(1);

    const del = await asUser(db, f.editorId, (tx) =>
      tx.query<{ id: string }>('DELETE FROM songs WHERE id = $1 RETURNING id::text AS id', [f.songId]),
    );
    expect(del.rows.length).toBe(1);

    expect(await countOf('SELECT COUNT(*)::int AS c FROM song_files WHERE song_id = $1', [f.songId])).toBe(0);
    expect(await countOf('SELECT COUNT(*)::int AS c FROM score_annotations WHERE file_id = $1', [f.scoreId])).toBe(0);
  });
});
