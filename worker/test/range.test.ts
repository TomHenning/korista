import { describe, it, expect } from 'vitest';
import { parseRange } from '../src/range';

describe('parseRange', () => {
  describe('null or empty header', () => {
    it('returns null for null header', () => {
      expect(parseRange(null, 1000)).toBe(null);
    });

    it('returns null for empty string header', () => {
      expect(parseRange('', 1000)).toBe(null);
    });

    it('returns null for whitespace-only header', () => {
      expect(parseRange('   ', 1000)).toBe(null);
    });
  });

  describe('normal range bytes=a-b', () => {
    it('parses bytes=0-499 with size 1000', () => {
      expect(parseRange('bytes=0-499', 1000)).toEqual({ offset: 0, length: 500 });
    });

    it('parses bytes=500-999 with size 1000', () => {
      expect(parseRange('bytes=500-999', 1000)).toEqual({ offset: 500, length: 500 });
    });

    it('clamps b to size-1 when b >= size', () => {
      expect(parseRange('bytes=0-9999', 1000)).toEqual({ offset: 0, length: 1000 });
    });

    it('handles single byte range', () => {
      expect(parseRange('bytes=500-500', 1000)).toEqual({ offset: 500, length: 1 });
    });
  });

  describe('open-ended range bytes=a-', () => {
    it('parses bytes=500- with size 1000', () => {
      expect(parseRange('bytes=500-', 1000)).toEqual({ offset: 500, length: 500 });
    });

    it('parses bytes=0- with size 1000', () => {
      expect(parseRange('bytes=0-', 1000)).toEqual({ offset: 0, length: 1000 });
    });

    it('parses bytes=999- with size 1000', () => {
      expect(parseRange('bytes=999-', 1000)).toEqual({ offset: 999, length: 1 });
    });
  });

  describe('suffix range bytes=-n', () => {
    it('parses bytes=-100 with size 1000', () => {
      expect(parseRange('bytes=-100', 1000)).toEqual({ offset: 900, length: 100 });
    });

    it('parses bytes=-1 with size 1000', () => {
      expect(parseRange('bytes=-1', 1000)).toEqual({ offset: 999, length: 1 });
    });

    it('returns full body when n >= size', () => {
      expect(parseRange('bytes=-2000', 1000)).toEqual({ offset: 0, length: 1000 });
    });

    it('returns full body when n == size', () => {
      expect(parseRange('bytes=-1000', 1000)).toEqual({ offset: 0, length: 1000 });
    });
  });

  describe('multiple ranges (uses first)', () => {
    it('uses first range from bytes=0-1,5-6', () => {
      expect(parseRange('bytes=0-1,5-6', 1000)).toEqual({ offset: 0, length: 2 });
    });

    it('uses first range from bytes=100-199,200-299', () => {
      expect(parseRange('bytes=100-199,200-299', 1000)).toEqual({ offset: 100, length: 100 });
    });
  });

  describe('whitespace handling', () => {
    it('trims whitespace around spec', () => {
      expect(parseRange('  bytes=0-499  ', 1000)).toEqual({ offset: 0, length: 500 });
    });

    it('trims whitespace in suffix range', () => {
      expect(parseRange('bytes=  -100', 1000)).toEqual({ offset: 900, length: 100 });
    });

    it('trims whitespace in open-ended range', () => {
      expect(parseRange('bytes=500  -', 1000)).toEqual({ offset: 500, length: 500 });
    });
  });

  describe('invalid cases', () => {
    it('returns invalid for bytes=1000- (a >= size)', () => {
      expect(parseRange('bytes=1000-', 1000)).toBe('invalid');
    });

    it('returns invalid for bytes=5-2 (a > b)', () => {
      expect(parseRange('bytes=5-2', 1000)).toBe('invalid');
    });

    it('returns invalid for bytes=abc', () => {
      expect(parseRange('bytes=abc', 1000)).toBe('invalid');
    });

    it('returns invalid for items=0-1 (wrong prefix)', () => {
      expect(parseRange('items=0-1', 1000)).toBe('invalid');
    });

    it('returns invalid for bytes=-0 (n = 0)', () => {
      expect(parseRange('bytes=-0', 1000)).toBe('invalid');
    });

    it('returns invalid for bytes= (empty spec)', () => {
      expect(parseRange('bytes=', 1000)).toBe('invalid');
    });

    it('returns invalid for bytes=0-1 with size 0', () => {
      expect(parseRange('bytes=0-1', 0)).toBe('invalid');
    });

    it('returns invalid for bytes=-100 (size 0)', () => {
      expect(parseRange('bytes=-100', 0)).toBe('invalid');
    });

    it('returns invalid for bytes=abc-def', () => {
      expect(parseRange('bytes=abc-def', 1000)).toBe('invalid');
    });

    it('returns invalid for bytes=-abc', () => {
      expect(parseRange('bytes=-abc', 1000)).toBe('invalid');
    });

    it('returns invalid for bytes=abc-', () => {
      expect(parseRange('bytes=abc-', 1000)).toBe('invalid');
    });

    it('returns invalid for bytes=-', () => {
      expect(parseRange('bytes=-', 1000)).toBe('invalid');
    });

    it('returns invalid for bytes=--', () => {
      expect(parseRange('bytes=--', 1000)).toBe('invalid');
    });

    it('returns invalid for negative a', () => {
      expect(parseRange('bytes=-1-100', 1000)).toBe('invalid');
    });

    it('returns invalid for negative b', () => {
      expect(parseRange('bytes=0--100', 1000)).toBe('invalid');
    });

    it('returns invalid for bytes=0--100', () => {
      expect(parseRange('bytes=0--100', 1000)).toBe('invalid');
    });

    it('returns invalid for bytes=0- (size 0)', () => {
      expect(parseRange('bytes=0-', 0)).toBe('invalid');
    });

    it('returns invalid for bytes=-100 (size 0)', () => {
      expect(parseRange('bytes=-100', 0)).toBe('invalid');
    });
  });

  describe('edge cases', () => {
    it('handles size 1 correctly', () => {
      expect(parseRange('bytes=0-0', 1)).toEqual({ offset: 0, length: 1 });
    });

    it('handles bytes=0- with size 1', () => {
      expect(parseRange('bytes=0-', 1)).toEqual({ offset: 0, length: 1 });
    });

    it('handles bytes=-1 with size 1', () => {
      expect(parseRange('bytes=-1', 1)).toEqual({ offset: 0, length: 1 });
    });

    it('returns invalid for bytes=1- with size 1', () => {
      expect(parseRange('bytes=1-', 1)).toBe('invalid');
    });

    it('returns invalid for bytes=-0 with size 1', () => {
      expect(parseRange('bytes=-0', 1)).toBe('invalid');
    });
  });
});
