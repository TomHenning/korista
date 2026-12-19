// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addUser, asAnon, asUser, createDb, expectDenied } from './harness';

type Status = 'pending' | 'active' | 'inactive';
type Role = 'member' | 'editor' | 'admin';

let db: PGlite;

beforeAll(async () => {
  db = await createDb();
});

afterAll(async () => {
  await db.close();
});

interface UserOpts {
  status?: Status;
  role?: Role;
  voice?: string | null;
}

/** Creates an auth user (which creates its profile) and sets its state as the superuser. */
async function makeUser(name: string, opts: UserOpts = {}): Promise<string> {
  const id = await addUser(db, { email: `${name.toLowerCase()}@test.no`, name });
  await db.query(
    'UPDATE profiles SET status = $2, role = $3, voice_part = $4 WHERE id = $1',
    [id, opts.status ?? 'active', opts.role ?? 'member', opts.voice ?? null]
  );
  return id;
}

async function addCode(
  code: string,
  opts: { voice?: string | null; role?: Role; expiresAt?: string | null; maxUses?: number | null; uses?: number } = {}
): Promise<void> {
  await db.query(
    'INSERT INTO invite_codes (code, voice_part, role, expires_at, max_uses, uses) VALUES ($1, $2, $3, $4, $5, $6)',
    [code, opts.voice ?? null, opts.role ?? 'member', opts.expiresAt ?? null, opts.maxUses ?? null, opts.uses ?? 0]
  );
}

async function groupIdOf(slug: string): Promise<string> {
  const r = await db.query<{ id: string }>('SELECT id::text AS id FROM groups WHERE slug = $1', [slug]);
  const row = r.rows[0];
  if (!row) {
    throw new Error(`no group with slug ${slug}`);
  }
  return row.id;
}

async function inGroup(userId: string, slug: string): Promise<boolean> {
  const gid = await groupIdOf(slug);
  const r = await asUser(db, userId, (tx) =>
    tx.query<{ r: boolean }>('SELECT in_group($1::uuid) AS r', [gid])
  );
  return r.rows[0]?.r === true;
}

async function visibleProfileIds(userId: string): Promise<string[]> {
  const r = await asUser(db, userId, (tx) =>
    tx.query<{ id: string }>('SELECT id::text AS id FROM profiles')
  );
  return r.rows.map((row) => row.id).sort();
}

async function visibleGroupCount(userId: string): Promise<number> {
  const r = await asUser(db, userId, (tx) => tx.query<{ id: string }>('SELECT id FROM groups'));
  return r.rows.length;
}

describe('members schema', () => {
  it('a new auth user gets a pending profile', async () => {
    const id = await addUser(db, { email: 'ny@test.no', name: 'Ny Person' });
    const r = await db.query<{
      full_name: string;
      email: string;
      status: string;
      role: string;
      voice_part: string | null;
    }>('SELECT full_name, email, status, role, voice_part FROM profiles WHERE id = $1', [id]);
    expect(r.rows).toEqual([
      { full_name: 'Ny Person', email: 'ny@test.no', status: 'pending', role: 'member', voice_part: null },
    ]);
  });

  it('the six groups are seeded', async () => {
    const r = await db.query<{ slug: string }>('SELECT slug FROM groups ORDER BY slug');
    expect(r.rows.map((row) => row.slug)).toEqual(['admins', 'alle', 'b1', 'b2', 't1', 't2']);
  });

  it('a pending user sees only their own profile and no groups', async () => {
    const p = await makeUser('PendingRead', { status: 'pending' });
    await makeUser('ActiveRead', { status: 'active' });
    expect(await visibleProfileIds(p)).toEqual([p]);
    expect(await visibleGroupCount(p)).toBe(0);
  });

  it('a pending user cannot change their own status', async () => {
    const p = await makeUser('PendingStatus', { status: 'pending' });
    await expectDenied(
      asUser(db, p, (tx) => tx.query("UPDATE profiles SET status = 'active' WHERE id = $1", [p]))
    );
    const r = await db.query<{ status: string }>('SELECT status FROM profiles WHERE id = $1', [p]);
    expect(r.rows[0]?.status).toBe('pending');
  });

  it('nobody signed in sets a profile picture version, not even an admin; the Worker does', async () => {
    const m = await makeUser('AvatarMember');
    const a = await makeUser('AvatarAdmin', { role: 'admin' });
    await expectDenied(
      asUser(db, m, (tx) => tx.query("UPDATE profiles SET avatar_version = 'x' WHERE id = $1", [m]))
    );
    await expectDenied(
      asUser(db, a, (tx) => tx.query("UPDATE profiles SET avatar_version = 'x' WHERE id = $1", [m]))
    );
    // Other changes to the own profile still work
    await asUser(db, m, (tx) => tx.query("UPDATE profiles SET phone = '123' WHERE id = $1", [m]));
    // The Worker writes with the service key. In a Supabase project service_role may not be
    // allowed to run is_admin(), so the guard must not call it for the Worker's updates.
    await db.query('REVOKE EXECUTE ON FUNCTION is_admin() FROM service_role');
    try {
      await db.query('SET ROLE service_role');
      await db.query("UPDATE profiles SET avatar_version = 'v1' WHERE id = $1", [m]);
    } finally {
      await db.query('RESET ROLE');
      await db.query('GRANT EXECUTE ON FUNCTION is_admin() TO service_role');
    }
    const r = await db.query<{ avatar_version: string; phone: string }>(
      'SELECT avatar_version, phone FROM profiles WHERE id = $1',
      [m]
    );
    expect(r.rows[0]).toEqual({ avatar_version: 'v1', phone: '123' });
  });

  it('join_with_code activates the caller with the code voice part and role', async () => {
    await addCode('KORET2024', { voice: 'T1', role: 'member' });
    const p = await makeUser('JoinOk', { status: 'pending' });
    const r = await asUser(db, p, (tx) =>
      tx.query<{ status: string; voice_part: string | null; role: string }>(
        'SELECT status, voice_part, role FROM join_with_code($1)',
        ['KORET2024']
      )
    );
    expect(r.rows).toEqual([{ status: 'active', voice_part: 'T1', role: 'member' }]);
    const u = await db.query<{ uses: number }>('SELECT uses FROM invite_codes WHERE code = $1', ['KORET2024']);
    expect(u.rows[0]?.uses).toBe(1);
  });

  it('join_with_code rejects an expired code', async () => {
    await addCode('UTGAATT1', { expiresAt: new Date(Date.now() - 86_400_000).toISOString() });
    const p = await makeUser('JoinExpired', { status: 'pending' });
    await expectDenied(
      asUser(db, p, (tx) => tx.query('SELECT * FROM join_with_code($1)', ['UTGAATT1']))
    );
    const r = await db.query<{ status: string }>('SELECT status FROM profiles WHERE id = $1', [p]);
    expect(r.rows[0]?.status).toBe('pending');
  });

  it('join_with_code rejects a code that has used up max_uses', async () => {
    await addCode('BRUKT0001', { maxUses: 1, uses: 1 });
    const p = await makeUser('JoinUsed', { status: 'pending' });
    await expectDenied(
      asUser(db, p, (tx) => tx.query('SELECT * FROM join_with_code($1)', ['BRUKT0001']))
    );
  });

  it('an active member cannot use a code again', async () => {
    await addCode('ENGANG22', { voice: 'B2' });
    const first = await makeUser('JoinFirst', { status: 'pending' });
    await asUser(db, first, (tx) => tx.query('SELECT * FROM join_with_code($1)', ['ENGANG22']));
    const again = await makeUser('JoinAgain', { status: 'active', voice: 'T2' });
    await expectDenied(
      asUser(db, again, (tx) => tx.query('SELECT * FROM join_with_code($1)', ['ENGANG22']))
    );
    const u = await db.query<{ uses: number }>('SELECT uses FROM invite_codes WHERE code = $1', ['ENGANG22']);
    expect(u.rows[0]?.uses).toBe(1);
    const v = await db.query<{ voice_part: string | null }>(
      'SELECT voice_part FROM profiles WHERE id = $1',
      [again]
    );
    expect(v.rows[0]?.voice_part).toBe('T2');
  });

  it('a member cannot raise their own role or change their status', async () => {
    const m = await makeUser('MemberSelf', { status: 'active', role: 'member', voice: 'B1' });
    await expectDenied(
      asUser(db, m, (tx) => tx.query("UPDATE profiles SET role = 'admin' WHERE id = $1", [m]))
    );
    await expectDenied(
      asUser(db, m, (tx) => tx.query("UPDATE profiles SET status = 'inactive' WHERE id = $1", [m]))
    );
    const r = await db.query<{ role: string; status: string; voice_part: string | null }>(
      'SELECT role, status, voice_part FROM profiles WHERE id = $1',
      [m]
    );
    expect(r.rows).toEqual([{ role: 'member', status: 'active', voice_part: 'B1' }]);
  });

  it('a member cannot change their own e-mail, an admin can', async () => {
    const m = await makeUser('MemberMail', { status: 'active' });
    const admin = await makeUser('AdminMail', { status: 'active', role: 'admin' });
    await expectDenied(
      asUser(db, m, (tx) => tx.query("UPDATE profiles SET email = 'other@test.no' WHERE id = $1", [m]))
    );
    await asUser(db, admin, (tx) => tx.query("UPDATE profiles SET email = 'new@test.no' WHERE id = $1", [m]));
    const r = await db.query<{ email: string }>('SELECT email FROM profiles WHERE id = $1', [m]);
    expect(r.rows[0]?.email).toBe('new@test.no');
  });

  it('a member can set, change and clear their own voice part', async () => {
    const m = await makeUser('MemberVoice', { status: 'active', voice: null });
    for (const voice of ['T1', 'B2', null]) {
      await asUser(db, m, (tx) => tx.query('UPDATE profiles SET voice_part = $2 WHERE id = $1', [m, voice]));
      const r = await db.query<{ voice_part: string | null }>('SELECT voice_part FROM profiles WHERE id = $1', [m]);
      expect(r.rows[0]?.voice_part).toBe(voice);
    }
  });

  it('a member cannot set an unknown voice part or change another member voice part', async () => {
    const m = await makeUser('MemberVoiceBad', { status: 'active', voice: 'T2' });
    const other = await makeUser('OtherVoice', { status: 'active', voice: 'B1' });
    await expectDenied(
      asUser(db, m, (tx) => tx.query("UPDATE profiles SET voice_part = 'S1' WHERE id = $1", [m]))
    );
    await asUser(db, m, (tx) => tx.query("UPDATE profiles SET voice_part = 'T1' WHERE id = $1", [other]));
    const r = await db.query<{ voice_part: string | null }>('SELECT voice_part FROM profiles WHERE id = $1', [other]);
    expect(r.rows[0]?.voice_part).toBe('B1');
  });

  it('a member can change their own phone number', async () => {
    const m = await makeUser('MemberPhone', { status: 'active' });
    const r = await asUser(db, m, (tx) =>
      tx.query<{ id: string }>('UPDATE profiles SET phone = $2 WHERE id = $1 RETURNING id::text AS id', [
        m,
        '+47 900 00 000',
      ])
    );
    expect(r.rows.length).toBe(1);
    const stored = await db.query<{ phone: string | null }>('SELECT phone FROM profiles WHERE id = $1', [m]);
    expect(stored.rows[0]?.phone).toBe('+47 900 00 000');
  });

  it('a member cannot change another member profile', async () => {
    const m = await makeUser('MemberOther', { status: 'active', role: 'member' });
    const other = await makeUser('MemberVictim', { status: 'active', role: 'member' });
    const r = await asUser(db, m, (tx) =>
      tx.query<{ id: string }>("UPDATE profiles SET role = 'admin' WHERE id = $1 RETURNING id::text AS id", [other])
    );
    expect(r.rows.length).toBe(0);
    const stored = await db.query<{ role: string }>('SELECT role FROM profiles WHERE id = $1', [other]);
    expect(stored.rows[0]?.role).toBe('member');
  });

  it('a non-admin cannot approve members', async () => {
    const m = await makeUser('ApproveDenied', { status: 'active', role: 'editor' });
    const p = await makeUser('ApproveTarget', { status: 'pending' });
    await expectDenied(
      asUser(db, p === m ? m : m, (tx) => tx.query("SELECT approve_member($1, 'B2', 'member')", [p]))
    );
    const r = await db.query<{ status: string }>('SELECT status FROM profiles WHERE id = $1', [p]);
    expect(r.rows[0]?.status).toBe('pending');
  });

  it('an admin can approve a pending user and change roles', async () => {
    const admin = await makeUser('AdminApprove', { status: 'active', role: 'admin' });
    const p = await makeUser('ApproveMe', { status: 'pending' });
    await asUser(db, admin, (tx) => tx.query("SELECT approve_member($1, 'B1', 'editor')", [p]));
    const r = await db.query<{ status: string; voice_part: string | null; role: string }>(
      'SELECT status, voice_part, role FROM profiles WHERE id = $1',
      [p]
    );
    expect(r.rows).toEqual([{ status: 'active', voice_part: 'B1', role: 'editor' }]);

    const m = await makeUser('RoleTarget', { status: 'active', role: 'member' });
    const changed = await asUser(db, admin, (tx) =>
      tx.query<{ id: string }>("UPDATE profiles SET role = 'editor' WHERE id = $1 RETURNING id::text AS id", [m])
    );
    expect(changed.rows.length).toBe(1);
    const stored = await db.query<{ role: string }>('SELECT role FROM profiles WHERE id = $1', [m]);
    expect(stored.rows[0]?.role).toBe('editor');
  });

  it('in_group follows the group kind rules', async () => {
    const member = await makeUser('GroupMember', { status: 'active', role: 'member', voice: 'T1' });
    const admin = await makeUser('GroupAdmin', { status: 'active', role: 'admin', voice: null });
    const other = await makeUser('GroupOther', { status: 'active', role: 'member', voice: 'B1' });

    const custom = await db.query<{ id: string }>(
      "INSERT INTO groups (slug, name_nb, name_en, kind) VALUES ('styret', 'Styret', 'Board', 'custom') RETURNING id::text AS id"
    );
    const customId = custom.rows[0]?.id;
    if (!customId) {
      throw new Error('custom group insert failed');
    }
    await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [customId, member]);

    expect(await inGroup(member, 'alle')).toBe(true);
    expect(await inGroup(member, 'admins')).toBe(false);
    expect(await inGroup(member, 't1')).toBe(true);
    expect(await inGroup(member, 'b1')).toBe(false);
    expect(await inGroup(member, 'styret')).toBe(true);

    expect(await inGroup(admin, 'admins')).toBe(true);
    expect(await inGroup(admin, 'alle')).toBe(true);
    expect(await inGroup(admin, 't1')).toBe(false);
    expect(await inGroup(admin, 'styret')).toBe(false);

    expect(await inGroup(other, 'b1')).toBe(true);
    expect(await inGroup(other, 't1')).toBe(false);
  });

  it('an inactive member sees only their own profile', async () => {
    const inactive = await makeUser('InactiveOne', { status: 'inactive', role: 'member', voice: 'T2' });
    const active = await makeUser('ActiveNeighbour', { status: 'active', role: 'member' });
    expect(await visibleProfileIds(inactive)).toEqual([inactive]);
    expect(await visibleGroupCount(inactive)).toBe(0);
    expect(await inGroup(inactive, 'alle')).toBe(false);
    expect(await visibleProfileIds(active)).toContain(active);
  });

  it('is_active, is_editor and is_admin follow status and role', async () => {
    const editor = await makeUser('FnEditor', { status: 'active', role: 'editor' });
    const inactiveAdmin = await makeUser('FnInactiveAdmin', { status: 'inactive', role: 'admin' });
    const pending = await makeUser('FnPending', { status: 'pending' });

    const flags = async (id: string) => {
      const r = await asUser(db, id, (tx) =>
        tx.query<{ a: boolean; e: boolean; ad: boolean }>(
          'SELECT is_active() AS a, is_editor() AS e, is_admin() AS ad'
        )
      );
      return r.rows[0];
    };

    expect(await flags(editor)).toEqual({ a: true, e: true, ad: false });
    expect(await flags(inactiveAdmin)).toEqual({ a: false, e: false, ad: false });
    expect(await flags(pending)).toEqual({ a: false, e: false, ad: false });
  });

  it('anon cannot read profiles or groups', async () => {
    await expectDenied(asAnon(db, (tx) => tx.query('SELECT id FROM profiles')));
    await expectDenied(asAnon(db, (tx) => tx.query('SELECT id FROM groups')));
  });
});
