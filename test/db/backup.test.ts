// @vitest-environment node
import { readFile } from 'node:fs/promises';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from './harness';

// Read as text: importing the Worker would bring its Cloudflare types into the app's build.
async function backupTables(): Promise<string[]> {
  const source = await readFile('worker/src/cron.ts', 'utf-8');
  const list = /const BACKUP_TABLES = \[([^\]]*)\]/.exec(source)?.[1] ?? '';
  return [...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]!);
}

let db: PGlite;

beforeAll(async () => {
  db = await createDb();
});

afterAll(async () => {
  await db.close();
});

describe('nightly backup', () => {
  it('covers every table in the database', async () => {
    const r = await db.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
    );
    expect((await backupTables()).sort()).toEqual(r.rows.map((row) => row.tablename));
  });
});
