import { PGlite } from '@electric-sql/pglite';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
// Resolved from the project root (vitest runs there), so it works in every test environment.
const migrationsDir = path.resolve(process.cwd(), 'supabase/migrations');

/**
 * Transaction type passed to the callbacks of asUser / asAnon.
 */
export type Tx = Parameters<Parameters<PGlite['transaction']>[0]>[0];

/**
 * Creates a new PGlite database with a minimal Supabase stub (roles, auth schema,
 * auth.uid(), auth.role(), supabase_realtime publication) and applies every
 * supabase/migrations/*.sql file in file name order.
 * Call it once per test file in beforeAll(). With `before`, it stops before the first file
 * whose name sorts at or after it, so an upgrade test can add data an older release had.
 */
export async function createDb(before?: string): Promise<PGlite> {
  const db = new PGlite();

  await db.exec(`
    DO $$ BEGIN
      CREATE ROLE anon NOLOGIN;
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;

    DO $$ BEGIN
      CREATE ROLE authenticated NOLOGIN;
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;

    DO $$ BEGIN
      CREATE ROLE service_role NOLOGIN BYPASSRLS;
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;

    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

    -- Like a new Supabase project: tables get only REFERENCES, TRIGGER and TRUNCATE by
    -- default, so the migrations must grant row access explicitly.
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT REFERENCES, TRIGGER, TRUNCATE ON TABLES TO anon, authenticated, service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;

    CREATE SCHEMA IF NOT EXISTS auth;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;

    CREATE TABLE IF NOT EXISTS auth.users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      email text,
      raw_user_meta_data jsonb,
      created_at timestamptz DEFAULT now()
    );

    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;

    CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.role', true), '');
    $$;

    DO $$ BEGIN
      CREATE PUBLICATION supabase_realtime;
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  `);

  let files: string[];
  try {
    files = await readdir(migrationsDir);
  } catch (err: unknown) {
    // A missing migrations folder means there is nothing to apply yet.
    if (isNodeError(err) && err.code === 'ENOENT') {
      return db;
    }
    throw err;
  }

  const sqlFiles = files.filter((f) => f.endsWith('.sql') && (before === undefined || f < before)).sort();
  for (const file of sqlFiles) {
    const sql = await readFile(path.join(migrationsDir, file), 'utf-8');
    try {
      await db.exec(sql);
    } catch (err: unknown) {
      throw new Error(describeMigrationError(file, sql, err));
    }
  }

  return db;
}

function isNodeError(err: unknown): err is NodeJS.ErrnoException {
  return err instanceof Error && 'code' in err;
}

/**
 * Inserts a user into auth.users (full_name in raw_user_meta_data) and returns its id.
 * Use the returned id as the `id` argument of asUser().
 */
export async function addUser(db: PGlite, opts: { email: string; name: string }): Promise<string> {
  const result = await db.query<{ id: string }>(
    'INSERT INTO auth.users (email, raw_user_meta_data) VALUES ($1, $2::jsonb) RETURNING id::text AS id',
    [opts.email, JSON.stringify({ full_name: opts.name })]
  );
  const row = result.rows[0];
  if (!row) {
    throw new Error('addUser: insert returned no row');
  }
  return row.id;
}

/**
 * Runs fn inside a transaction as the authenticated role with auth.uid() = id.
 * The role and JWT claims are local to the transaction and reset afterwards.
 */
export async function asUser<T>(db: PGlite, id: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec('SET LOCAL role authenticated');
    await tx.query(
      "SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', 'authenticated', true)",
      [id]
    );
    return fn(tx);
  });
}

/**
 * Runs fn inside a transaction as the anon role with no user id (auth.uid() is null).
 */
export async function asAnon<T>(db: PGlite, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec('SET LOCAL role anon');
    await tx.query(
      "SELECT set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', 'anon', true)"
    );
    return fn(tx);
  });
}

/**
 * Runs fn with the default superuser connection, which bypasses RLS.
 * Use it for setup and for checking what was actually stored.
 */
export async function asService<T>(db: PGlite, fn: (db: PGlite) => Promise<T>): Promise<T> {
  return fn(db);
}

/**
 * Fails the test if p resolves. Any rejection (permission denied or row-level
 * security violation) counts as denied.
 * Note: for SELECTs, RLS usually returns zero rows instead of an error, so
 * tests must check row counts for reads.
 */
export async function expectDenied(p: Promise<unknown>): Promise<void> {
  let succeeded = false;
  try {
    await p;
    succeeded = true;
  } catch {
    // Rejection means denied.
    return;
  }
  if (succeeded) {
    throw new Error('expected the operation to be denied, but it succeeded');
  }
}

/**
 * Turns a Postgres error from a migration into "file:line: message", with the offending line
 * and the PL/pgSQL context, so the failing statement is easy to find.
 */
function describeMigrationError(file: string, sql: string, err: unknown): string {
  const e = err as { message?: string; position?: string; where?: string; hint?: string; detail?: string };
  const parts = [`migration ${file} failed: ${e.message ?? String(err)}`];
  const pos = Number(e.position);
  if (Number.isFinite(pos) && pos > 0) {
    const before = sql.slice(0, pos - 1);
    const line = before.split('\n').length;
    parts[0] = `supabase/migrations/${file}:${line}: ${e.message}`;
    parts.push(`  line ${line}: ${sql.split('\n')[line - 1]?.trim() ?? ''}`);
  }
  if (e.where) parts.push(`  context: ${e.where}`);
  if (e.detail) parts.push(`  detail: ${e.detail}`);
  if (e.hint) parts.push(`  hint: ${e.hint}`);
  return parts.join('\n');
}
