import { afterEach, describe, expect, it } from 'vitest';
import { effectiveRole, readViewAs, storeViewAs, viewableRoles } from './viewAs';

afterEach(() => storeViewAs(null));

describe('view as a lower role', () => {
  it('defaults to the real role', () => {
    expect(effectiveRole('admin', null)).toBe('admin');
  });

  it('can lower the role', () => {
    expect(effectiveRole('admin', 'member')).toBe('member');
    expect(effectiveRole('admin', 'editor')).toBe('editor');
    expect(effectiveRole('editor', 'member')).toBe('member');
  });

  it('can never raise the role', () => {
    expect(effectiveRole('member', 'admin')).toBe('member');
    expect(effectiveRole('editor', 'admin')).toBe('editor');
  });

  it('offers the own role and every lower one, highest first', () => {
    expect(viewableRoles('admin')).toEqual(['admin', 'editor', 'member']);
    expect(viewableRoles('editor')).toEqual(['editor', 'member']);
    expect(viewableRoles('member')).toEqual(['member']);
  });

  it('is kept in session storage only, and ignores junk', () => {
    storeViewAs('member');
    expect(sessionStorage.getItem('korista-view-as')).toBe('member');
    expect(localStorage.getItem('korista-view-as')).toBeNull();
    expect(readViewAs()).toBe('member');
    sessionStorage.setItem('korista-view-as', 'superuser');
    expect(readViewAs()).toBeNull();
    storeViewAs(null);
    expect(readViewAs()).toBeNull();
  });
});
