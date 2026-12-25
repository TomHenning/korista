// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addUser, asAnon, asUser, createDb, expectDenied } from './harness';

let db: PGlite;

beforeAll(async () => {
  db = await createDb();
});

afterAll(async () => {
  await db.close();
});

async function publicTables(): Promise<string[]> {
  const res = await db.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
  );
  return res.rows.map((r) => r.tablename);
}

describe('table privileges (new Supabase projects grant no row access by default)', () => {
  it('lets a signed-in user read and update their own profile', async () => {
    const id = await addUser(db, { email: 'kari@test.no', name: 'Kari' });
    const rows = await asUser(db, id, async (tx) => {
      await tx.query("UPDATE profiles SET phone = '12345678' WHERE id = $1", [id]);
      return (await tx.query<{ phone: string }>('SELECT phone FROM profiles WHERE id = $1', [id])).rows;
    });
    expect(rows).toEqual([{ phone: '12345678' }]);
  });

  it('gives the service role (the Worker) row access to every app table', async () => {
    const tables = await publicTables();
    expect(tables.length).toBeGreaterThanOrEqual(18);
    const readOnlyTables = new Set(['calendar_subscriptions', 'calendar_event_deletions']);
    for (const table of tables) {
      for (const privilege of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
        const res = await db.query<{ ok: boolean }>(
          'SELECT has_table_privilege($1, $2, $3) AS ok',
          ['service_role', `public.${table}`, privilege]
        );
        const expected = privilege === 'SELECT' || !readOnlyTables.has(table);
        expect(`${table} ${privilege} ${res.rows[0]?.ok}`).toBe(`${table} ${privilege} ${expected}`);
      }
    }
  });

  it('lets the service role read members without RLS getting in the way', async () => {
    await addUser(db, { email: 'ola@test.no', name: 'Ola' });
    const count = await db.transaction(async (tx) => {
      await tx.exec('SET LOCAL role service_role');
      return (await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM profiles')).rows[0]?.n;
    });
    expect(count).toBeGreaterThanOrEqual(1);
  });

  it('does not let signed-in users truncate tables (TRUNCATE ignores RLS)', async () => {
    const id = await addUser(db, { email: 'per@test.no', name: 'Per' });
    await expectDenied(asUser(db, id, (tx) => tx.exec('TRUNCATE messages')));
    await expectDenied(asUser(db, id, (tx) => tx.exec('TRUNCATE practice_list_songs')));
  });
});

describe('function privileges', () => {
  it('does not let anon call functions that need a signed-in member', async () => {
    for (const fn of ['my_voice_part()', 'attendance_summary(date, date)', 'event_response_counts(uuid)']) {
      const anon = await db.query<{ ok: boolean }>("SELECT has_function_privilege('anon', $1, 'EXECUTE') AS ok", [fn]);
      const member = await db.query<{ ok: boolean }>("SELECT has_function_privilege('authenticated', $1, 'EXECUTE') AS ok", [fn]);
      expect(`${fn} anon=${anon.rows[0]?.ok} authenticated=${member.rows[0]?.ok}`).toBe(`${fn} anon=false authenticated=true`);
    }
    await expectDenied(asAnon(db, (tx) => tx.query('SELECT my_voice_part()')));
  });

  it('still lets an active member call them', async () => {
    const id = await addUser(db, { email: 'stine@test.no', name: 'Stine' });
    await db.query("UPDATE profiles SET status = 'active' WHERE id = $1", [id]);
    const rows = await asUser(db, id, async (tx) => {
      await tx.query('SELECT my_voice_part()');
      return (await tx.query("SELECT * FROM event_response_counts('00000000-0000-0000-0000-000000000000')")).rows;
    });
    expect(Array.isArray(rows)).toBe(true);
  });
});
