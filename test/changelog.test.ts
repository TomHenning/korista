import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const changelog = readFileSync('CHANGELOG.md', 'utf-8');
const { version } = JSON.parse(readFileSync('package.json', 'utf-8')) as { version: string };

// CI publishes a release from the CHANGELOG section of the version in package.json.
const sections = changelog.split(/^## /m).slice(1);

describe('CHANGELOG.md', () => {
  it('starts with the version in package.json', () => {
    expect(sections[0]?.split('\n')[0]).toBe(version);
  });

  it('gives every version upgrade steps', () => {
    for (const section of sections) {
      expect(section, section.split('\n')[0]).toContain('### Upgrade steps');
    }
  });
});
