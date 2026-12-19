import { describe, expect, it } from 'vitest';
import { parseLanguage, pickLanguage } from './language';

describe('parseLanguage', () => {
  it('reads Norwegian and English tags in any case and form', () => {
    expect(parseLanguage('nb-NO')).toBe('nb');
    expect(parseLanguage('nn')).toBe('nb');
    expect(parseLanguage('no')).toBe('nb');
    expect(parseLanguage('EN_gb')).toBe('en');
    expect(parseLanguage(' en ')).toBe('en');
  });

  it('has nothing for other languages and empty values', () => {
    expect(parseLanguage('de-DE')).toBeNull();
    expect(parseLanguage('')).toBeNull();
    expect(parseLanguage(undefined)).toBeNull();
    expect(parseLanguage('english')).toBeNull();
  });
});

describe('pickLanguage', () => {
  it("keeps the person's own choice over the browser", () => {
    expect(pickLanguage('nb', ['en-US'], 'en')).toBe('nb');
    expect(pickLanguage('en', ['nb-NO'], 'nb')).toBe('en');
  });

  it("takes the first of the browser's languages the app has", () => {
    expect(pickLanguage(null, ['de-DE', 'nn-NO', 'en'], 'en')).toBe('nb');
    expect(pickLanguage(null, ['sv', 'en-GB', 'nb'], 'nb')).toBe('en');
  });

  it('falls back to the default when the browser has none of them, or no language at all', () => {
    expect(pickLanguage(null, ['de', 'fr'], 'nb')).toBe('nb');
    expect(pickLanguage(null, [], 'en')).toBe('en');
  });

  it('ignores a stored value that is not a language of the app', () => {
    expect(pickLanguage('de', ['nb-NO'], 'en')).toBe('nb');
  });
});
