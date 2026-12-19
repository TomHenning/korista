/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { applyTheme, darkMediaQuery, getThemePref, setThemePref } from './theme';

describe('theme preference', () => {
  beforeEach(() => {
    setThemePref('system');
  });

  it('defaults to following the device', () => {
    expect(getThemePref()).toBe('system');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('stores and applies an explicit choice', () => {
    setThemePref('dark');
    expect(localStorage.getItem('korista-theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    setThemePref('system');
    expect(localStorage.getItem('korista-theme')).toBeNull();
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('applies to another root element', () => {
    const el = document.createElement('div');
    applyTheme('light', el);
    expect(el.getAttribute('data-theme')).toBe('light');
  });

  it('maps the choice to a media query for the dark logo', () => {
    expect(darkMediaQuery('system')).toBe('(prefers-color-scheme: dark)');
    expect(darkMediaQuery('dark')).toBe('all');
    expect(darkMediaQuery('light')).toBe('not all');
  });
});
