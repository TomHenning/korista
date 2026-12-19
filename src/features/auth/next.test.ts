import { describe, it, expect } from 'vitest';
import { safeNext } from './next';

describe('safeNext', () => {
  it('keeps paths inside the app', () => {
    expect(safeNext('/calendar/abc?x=1')).toBe('/calendar/abc?x=1');
  });

  it('falls back to the home page for anything else', () => {
    for (const bad of [null, undefined, '', 'calendar', 'https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)']) {
      expect(safeNext(bad)).toBe('/');
    }
  });
});
