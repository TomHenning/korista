// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addUser, asAnon, asUser, createDb, expectDenied } from './harness';

let db: PGlite;
let admin: string;
let member: string;

async function makeUser(name: string, role: 'member' | 'admin', voice: string | null = null): Promise<string> {
  const id = await addUser(db, { email: `${name}@test.no`, name });
  await db.query("UPDATE profiles SET status = 'active', role = $2, voice_part = $3 WHERE id = $1", [id, role, voice]);
  return id;
}

async function voiceGroup(code: string): Promise<{ id: string; slug: string; name_nb: string; name_en: string } | undefined> {
  const r = await db.query<{ id: string; slug: string; name_nb: string; name_en: string }>(
    "SELECT id::text AS id, slug, name_nb, name_en FROM groups WHERE kind = 'voice' AND voice_part = $1",
    [code]
  );
  return r.rows[0];
}

beforeAll(async () => {
  db = await createDb();
  admin = await makeUser('admin', 'admin');
  member = await makeUser('member', 'member', 'T1');
});

afterAll(async () => {
  await db.close();
});

describe('voice parts', () => {
  it('existing installations keep TTBB and its four voice groups', async () => {
    const r = await db.query<{ code: string }>('SELECT code FROM voice_parts ORDER BY sort');
    expect(r.rows.map((x) => x.code)).toEqual(['T1', 'T2', 'B1', 'B2']);
    expect((await voiceGroup('T1'))?.slug).toBe('t1');
    expect((await voiceGroup('B2'))?.name_nb).toBe('2. bass');
  });

  it('every signed-in user can read them; anonymous visitors cannot', async () => {
    const asMember = await asUser(db, member, (tx) => tx.query('SELECT code FROM voice_parts'));
    expect(asMember.rows).toHaveLength(4);
    await expectDenied(asAnon(db, (tx) => tx.query('SELECT code FROM voice_parts')));
  });

  it('members cannot add, rename or delete parts', async () => {
    await expectDenied(
      asUser(db, member, (tx) =>
        tx.query("INSERT INTO voice_parts (code, name_nb, name_en) VALUES ('S1', '1. sopran', '1st soprano')")
      )
    );
    const renamed = await asUser(db, member, (tx) =>
      tx.query("UPDATE voice_parts SET name_nb = 'X' WHERE code = 'T2'")
    );
    expect(renamed.affectedRows ?? 0).toBe(0);
    const deleted = await asUser(db, member, (tx) => tx.query("DELETE FROM voice_parts WHERE code = 'T2'"));
    expect(deleted.affectedRows ?? 0).toBe(0);
  });

  it('an admin adding a part gets its voice group, and members can be given it', async () => {
    await asUser(db, admin, (tx) =>
      tx.query("INSERT INTO voice_parts (code, name_nb, name_en, sort) VALUES ('S1', '1. sopran', '1st soprano', 5)")
    );
    const g = await voiceGroup('S1');
    expect(g).toMatchObject({ slug: 's1', name_nb: '1. sopran', name_en: '1st soprano' });

    // A member may now choose it as their own part, and is then in the group.
    await asUser(db, member, (tx) => tx.query("UPDATE profiles SET voice_part = 'S1' WHERE id = $1", [member]));
    const inGroup = await asUser(db, member, (tx) =>
      tx.query<{ r: boolean }>('SELECT in_group($1::uuid) AS r', [g?.id])
    );
    expect(inGroup.rows[0]?.r).toBe(true);
  });

  it('unknown parts are refused everywhere', async () => {
    await expectDenied(
      asUser(db, member, (tx) => tx.query("UPDATE profiles SET voice_part = 'Q9' WHERE id = $1", [member]))
    );
    await expectDenied(db.query("INSERT INTO invite_codes (code, voice_part) VALUES ('ABCDEFGH', 'Q9')"));
  });

  it('renaming a part renames its group; the code itself cannot change', async () => {
    await asUser(db, admin, (tx) =>
      tx.query("UPDATE voice_parts SET name_nb = 'Sopran 1', name_en = 'Soprano 1' WHERE code = 'S1'")
    );
    expect(await voiceGroup('S1')).toMatchObject({ name_nb: 'Sopran 1', name_en: 'Soprano 1' });
    await expectDenied(asUser(db, admin, (tx) => tx.query("UPDATE voice_parts SET code = 'S9' WHERE code = 'S1'")));
  });

  it('a part that members have cannot be deleted', async () => {
    await expectDenied(asUser(db, admin, (tx) => tx.query("DELETE FROM voice_parts WHERE code = 'S1'")));
    expect(await voiceGroup('S1')).toBeDefined();
  });

  it('deleting an unused part deletes its group and clears it on files and invite codes', async () => {
    await db.query("UPDATE profiles SET voice_part = 'T1' WHERE id = $1", [member]);
    await db.query("INSERT INTO invite_codes (code, voice_part) VALUES ('SOPRAN12', 'S1')");
    const groupId = (await voiceGroup('S1'))?.id;

    await asUser(db, admin, (tx) => tx.query("DELETE FROM voice_parts WHERE code = 'S1'"));

    expect(await voiceGroup('S1')).toBeUndefined();
    const g = await db.query('SELECT 1 FROM groups WHERE id = $1', [groupId]);
    expect(g.rows).toHaveLength(0);
    const code = await db.query<{ voice_part: string | null }>(
      "SELECT voice_part FROM invite_codes WHERE code = 'SOPRAN12'"
    );
    expect(code.rows[0]?.voice_part).toBeNull();
  });

  it('a new voice group does not collide with a custom group of the same slug', async () => {
    await db.query("INSERT INTO groups (slug, name_nb, name_en, kind) VALUES ('a1', 'A1-gjengen', 'A1 crew', 'custom')");
    await asUser(db, admin, (tx) =>
      tx.query("INSERT INTO voice_parts (code, name_nb, name_en) VALUES ('A1', '1. alt', '1st alto')")
    );
    expect((await voiceGroup('A1'))?.slug).toBe('voice-a1');
  });
});

describe('built-in groups', () => {
  it('an admin cannot delete "all", "admins" or a voice group directly, only custom groups', async () => {
    for (const slug of ['alle', 'admins', 't2']) {
      const r = await asUser(db, admin, (tx) => tx.query('DELETE FROM groups WHERE slug = $1', [slug]));
      expect(r.affectedRows ?? 0).toBe(0);
    }
    const custom = await asUser(db, admin, (tx) => tx.query("DELETE FROM groups WHERE slug = 'a1'"));
    expect(custom.affectedRows).toBe(1);
  });

  it('an admin can rename a built-in group but not change its kind or part', async () => {
    const r = await asUser(db, admin, (tx) =>
      tx.query("UPDATE groups SET name_nb = 'Hele koret' WHERE slug = 'alle'")
    );
    expect(r.affectedRows).toBe(1);
    await expectDenied(asUser(db, admin, (tx) => tx.query("UPDATE groups SET kind = 'custom' WHERE slug = 'alle'")));
    await expectDenied(
      asUser(db, admin, (tx) => tx.query("UPDATE groups SET voice_part = 'B1' WHERE slug = 't2'"))
    );
  });

  it('an admin cannot create voice groups by hand', async () => {
    await expectDenied(
      asUser(db, admin, (tx) =>
        tx.query("INSERT INTO groups (slug, name_nb, name_en, kind, voice_part) VALUES ('x', 'X', 'X', 'voice', 'B1')")
      )
    );
  });

  it('an admin sets a voice colour from the palette', async () => {
    await asUser(db, admin, (tx) => tx.query("UPDATE voice_parts SET color = 'teal' WHERE code = 'T1'"));
    const r = await db.query<{ color: string | null }>("SELECT color FROM voice_parts WHERE code = 'T1'");
    expect(r.rows[0]?.color).toBe('teal');
  });

  it('refuses a colour outside the palette', async () => {
    await expectDenied(asUser(db, admin, (tx) => tx.query("UPDATE voice_parts SET color = '#ff0000' WHERE code = 'T2'")));
  });

  it('a member cannot change a voice colour', async () => {
    const r = await asUser(db, member, (tx) =>
      tx.query<{ code: string }>("UPDATE voice_parts SET color = 'red' WHERE code = 'B1' RETURNING code")
    );
    expect(r.rows).toHaveLength(0);
    const after = await db.query<{ color: string | null }>("SELECT color FROM voice_parts WHERE code = 'B1'");
    expect(after.rows[0]?.color).toBeNull();
  });
});
