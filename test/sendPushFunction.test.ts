import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The Edge Function imports @pushforge/builder from npm by version, outside package.json, so a
// Dependabot update of the package must also move that version (and is tested with it).
describe('send-push Edge Function', () => {
  it('imports the @pushforge/builder version that package-lock.json installs', () => {
    const lock = JSON.parse(readFileSync('package-lock.json', 'utf-8')) as {
      packages: Record<string, { version?: string }>;
    };
    const installed = lock.packages['node_modules/@pushforge/builder']?.version;
    const source = readFileSync('supabase/functions/send-push/index.ts', 'utf-8');
    expect(source).toContain(`'npm:@pushforge/builder@${installed}'`);
  });
});
