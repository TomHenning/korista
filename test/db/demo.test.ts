// @vitest-environment node
import { readFile } from 'node:fs/promises';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_ACCOUNTS } from '../../src/features/auth/demoAccounts';
import { addUser, asAnon, asUser, createDb, expectDenied } from './harness';

let db: PGlite;

async function count(sql: string): Promise<number> {
  const r = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM (${sql}) AS t`);
  return r.rows[0]!.n;
}

beforeAll(async () => {
  db = await createDb();
  await db.exec(await readFile('supabase/demo/seed.sql', 'utf-8'));
  await db.query('SELECT demo_reset()');
});

afterAll(async () => {
  await db.close();
});

describe('demo seed', () => {
  it('creates the shared accounts the login page offers, active with their roles', async () => {
    const r = await db.query<{ email: string; role: string; status: string }>(
      'SELECT email, role, status FROM profiles WHERE email = ANY($1) ORDER BY email',
      [DEMO_ACCOUNTS.map((a) => a.email)]
    );
    expect(r.rows).toEqual(
      DEMO_ACCOUNTS.map((a) => ({ email: a.email, role: a.role, status: 'active' })).sort((a, b) => a.email.localeCompare(b.email))
    );
  });

  it('fills every part of the app', async () => {
    expect(await count("SELECT 1 FROM voice_parts")).toBe(4);
    expect(await count("SELECT 1 FROM groups WHERE kind = 'voice'")).toBe(4);
    expect(await count('SELECT 1 FROM songs')).toBeGreaterThan(5);
    expect(await count('SELECT 1 FROM practice_lists WHERE is_current')).toBe(1);
    expect(await count('SELECT 1 FROM practice_list_songs')).toBeGreaterThan(3);
    expect(await count('SELECT 1 FROM setlists WHERE practice_list_id IS NOT NULL')).toBe(1);
    expect(await count("SELECT 1 FROM setlist_items WHERE kind = 'external'")).toBe(1);
    expect(await count("SELECT 1 FROM events WHERE kind = 'rehearsal' AND practice_list_id IS NOT NULL")).toBeGreaterThan(0);
    expect(await count('SELECT 1 FROM events WHERE starts_at > now()')).toBeGreaterThan(3);
    expect(await count('SELECT 1 FROM attendance WHERE present IS NOT NULL')).toBeGreaterThan(0);
    expect(await count('SELECT 1 FROM messages WHERE as_choir')).toBe(1);
    expect(await count('SELECT 1 FROM poll_votes')).toBeGreaterThan(0);
  });

  it('names the practice list and the concert after the term the concert is in', async () => {
    const r = await db.query<{ list: string; setlist: string; event: string; month: number; year: number }>(
      `SELECT pl.name AS list, s.name AS setlist, e.title AS event,
              extract(month FROM e.starts_at AT TIME ZONE 'Europe/Oslo')::int AS month,
              extract(year FROM e.starts_at AT TIME ZONE 'Europe/Oslo')::int AS year
       FROM events e JOIN setlists s ON s.id = e.setlist_id JOIN practice_lists pl ON pl.id = s.practice_list_id
       WHERE e.kind = 'concert'`
    );
    expect(r.rows).toHaveLength(1);
    const { list, setlist, event, month, year } = r.rows[0]!;
    const spring = month <= 6;
    expect(list).toBe(`${spring ? 'Vår' : 'Høst'} ${year}`);
    expect(setlist).toBe(spring ? 'Vårkonsert' : 'Høstkonsert');
    expect(event).toBe(setlist);
  });

  it('leaves the coming events for the visitor to answer', async () => {
    expect(
      await count(
        "SELECT 1 FROM attendance a JOIN events e ON e.id = a.event_id JOIN profiles p ON p.id = a.user_id WHERE e.starts_at > now() AND p.email IN ('admin@example.org', 'editor@example.org', 'member@example.org')"
      )
    ).toBe(0);
  });

  it('puts back what a visitor changed, the same every time', async () => {
    const before = await count('SELECT 1 FROM messages');
    await db.query("UPDATE voice_parts SET name_nb = 'Changed' WHERE code = 'S'");
    await db.query("DELETE FROM songs WHERE title = 'Shenandoah'");
    await db.query("UPDATE profiles SET role = 'member' WHERE email = 'admin@example.org'");
    await db.query("INSERT INTO groups (slug, name_nb, name_en, kind) VALUES ('extra', 'Extra', 'Extra', 'custom')");

    await db.query('SELECT demo_reset()');

    expect(await count('SELECT 1 FROM messages')).toBe(before);
    expect(await count("SELECT 1 FROM groups WHERE kind = 'voice' AND name_nb = 'Sopran'")).toBe(1);
    expect(await count("SELECT 1 FROM songs WHERE title = 'Shenandoah'")).toBe(1);
    expect(await count("SELECT 1 FROM profiles WHERE email = 'admin@example.org' AND role = 'admin'")).toBe(1);
    expect(await count("SELECT 1 FROM groups WHERE slug = 'extra'")).toBe(0);
  });

  it('cannot be run from the app', async () => {
    const member = (await db.query<{ id: string }>("SELECT id::text AS id FROM profiles WHERE email = 'member@example.org'")).rows[0]!.id;
    await expectDenied(asUser(db, member, (tx) => tx.query('SELECT demo_reset()')));
    await expectDenied(asAnon(db, (tx) => tx.query('SELECT demo_reset()')));
  });

  it('refuses to reset a database with real users', async () => {
    await addUser(db, { email: 'someone@choir.no', name: 'Someone' });
    await expect(db.query('SELECT demo_reset()')).rejects.toThrow(/outside the demo/);
    expect(await count('SELECT 1 FROM songs')).toBeGreaterThan(5);
  });
});

describe('demo reset guard', () => {
  async function freshDemo(): Promise<PGlite> {
    const fresh = await createDb();
    await fresh.exec(await readFile('supabase/demo/seed.sql', 'utf-8'));
    await fresh.query('SELECT demo_reset()');
    return fresh;
  }

  async function countIn(fresh: PGlite, sql: string): Promise<number> {
    const r = await fresh.query<{ n: number }>(`SELECT count(*)::int AS n FROM (${sql}) AS t`);
    return r.rows[0]!.n;
  }

  it('puts the shared logins back when a visitor changed their address', async () => {
    const fresh = await freshDemo();
    try {
      await fresh.query("UPDATE auth.users SET email = 'visitor@evil.test' WHERE email = 'admin@example.org'");
      await expect(fresh.query('SELECT demo_reset()')).resolves.toBeDefined();

      expect(await countIn(fresh, "SELECT 1 FROM auth.users WHERE id = demo_uuid(1) AND email = 'admin@example.org'")).toBe(1);
      expect(await countIn(fresh, "SELECT 1 FROM profiles WHERE id = demo_uuid(1) AND email = 'admin@example.org'")).toBe(1);
    } finally {
      await fresh.close();
    }
  });

  it('still refuses when a user outside the demo exists', async () => {
    const fresh = await freshDemo();
    try {
      await addUser(fresh, { email: 'someone@choir.no', name: 'Someone' });
      await expect(fresh.query('SELECT demo_reset()')).rejects.toThrow(/outside the demo/);
    } finally {
      await fresh.close();
    }
  });
});
