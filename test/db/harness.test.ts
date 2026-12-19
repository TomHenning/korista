// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createDb, addUser, asUser, asAnon, asService, expectDenied } from './harness';
import type { PGlite } from '@electric-sql/pglite';

let db: PGlite;
let aliceId: string;
let bobId: string;

beforeAll(async () => {
  db = await createDb();

  // Test table with RLS: owners see and insert only their own rows.
  await db.exec(`
    CREATE TABLE public.harness_items (
      id serial PRIMARY KEY,
      owner uuid NOT NULL,
      label text NOT NULL
    );
    ALTER TABLE public.harness_items ENABLE ROW LEVEL SECURITY;
    CREATE POLICY owner_select ON public.harness_items FOR SELECT TO authenticated USING (owner = auth.uid());
    CREATE POLICY owner_insert ON public.harness_items FOR INSERT TO authenticated WITH CHECK (owner = auth.uid());
    GRANT SELECT, INSERT ON public.harness_items TO anon, authenticated;
  `);

  aliceId = await addUser(db, { email: 'alice@example.test', name: 'Alice' });
  bobId = await addUser(db, { email: 'bob@example.test', name: 'Bob' });

  await db.query('INSERT INTO public.harness_items (owner, label) VALUES ($1, $2)', [aliceId, 'alice-item']);
  await db.query('INSERT INTO public.harness_items (owner, label) VALUES ($1, $2)', [bobId, 'bob-item']);
});

afterAll(async () => {
  await db.close();
});

describe('database harness', () => {
  it('asUser sees only its own rows', async () => {
    const result = await asUser(db, aliceId, (tx) =>
      tx.query<{ label: string }>('SELECT label FROM public.harness_items ORDER BY id')
    );
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.label).toBe('alice-item');
  });

  it('auth.uid() returns the user id inside asUser', async () => {
    const result = await asUser(db, aliceId, (tx) =>
      tx.query<{ auth_uid: string }>('SELECT auth.uid()::text AS auth_uid')
    );
    expect(result.rows[0]?.auth_uid).toBe(aliceId);
  });

  it('auth.uid() is null outside asUser', async () => {
    const result = await db.query<{ auth_uid: string | null }>('SELECT auth.uid()::text AS auth_uid');
    expect(result.rows[0]?.auth_uid).toBeNull();
  });

  it('anon sees no rows', async () => {
    const result = await asAnon(db, (tx) =>
      tx.query<{ label: string }>('SELECT label FROM public.harness_items')
    );
    expect(result.rows).toHaveLength(0);
  });

  it('anon cannot insert', async () => {
    await expectDenied(
      asAnon(db, (tx) =>
        tx.query("INSERT INTO public.harness_items (owner, label) VALUES (gen_random_uuid(), 'x')")
      )
    );
  });

  it('a user cannot insert a row owned by another user', async () => {
    await expectDenied(
      asUser(db, aliceId, (tx) =>
        tx.query('INSERT INTO public.harness_items (owner, label) VALUES ($1, $2)', [bobId, 'stolen'])
      )
    );
  });

  it('a user can insert its own row', async () => {
    await asUser(db, aliceId, (tx) =>
      tx.query('INSERT INTO public.harness_items (owner, label) VALUES ($1, $2)', [aliceId, 'mine'])
    );
    const result = await asService(db, (d) =>
      d.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM public.harness_items WHERE label = $1', ['mine'])
    );
    expect(result.rows[0]?.count).toBe('1');
  });

  it('the role is reset after asUser', async () => {
    await asUser(db, aliceId, (tx) => tx.query('SELECT 1'));
    const result = await db.query<{ who: string }>('SELECT current_user AS who');
    expect(result.rows[0]?.who).not.toBe('authenticated');
  });

  it('addUser stores the name in auth.users metadata', async () => {
    const result = await asService(db, (d) =>
      d.query<{ full_name: string }>(
        "SELECT raw_user_meta_data->>'full_name' AS full_name FROM auth.users WHERE id = $1",
        [bobId]
      )
    );
    expect(result.rows[0]?.full_name).toBe('Bob');
  });
});
