// @vitest-environment node
import { readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

// Installations run these files in name order, and an upgrade runs the new ones, so a gap,
// a duplicate number or an odd name would make choirs skip or misorder a change.
it('migrations are numbered 0001, 0002, … without gaps, each with a short name', () => {
  const files = readdirSync(new URL('../../supabase/migrations/', import.meta.url))
    .filter((name) => name.endsWith('.sql'))
    .sort();

  expect(files.length).toBeGreaterThan(0);
  files.forEach((name, i) => {
    expect(name).toMatch(/^\d{4}_[a-z0-9_]+\.sql$/);
    expect(name.slice(0, 4)).toBe(String(i + 1).padStart(4, '0'));
  });
});
