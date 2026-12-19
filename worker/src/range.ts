/**
 * Parse HTTP Range header for Cloudflare Worker file downloads.
 * Supports single-range requests with bytes=a-b, bytes=a-, bytes=-n formats.
 */

export type RangeResult = { offset: number; length: number } | null | 'invalid';

const SUFFIX_RANGE = /^-\s*(\d+)$/;
const OPEN_RANGE = /^(\d+)\s*-$/;
const NORMAL_RANGE = /^(\d+)\s*-\s*(\d+)$/;

/**
 * Parse a Range header and return the offset and length for the first range.
 * @param header - The Range header value (e.g., "bytes=0-499") or null
 * @param size - The total size of the resource in bytes
 * @returns { offset, length } for valid ranges, null for no header, 'invalid' for malformed/unsatisfiable ranges
 */
export function parseRange(header: string | null, size: number): RangeResult {
  if (!header || header.trim() === '') {
    return null;
  }

  const trimmed = header.trim();
  if (!trimmed.startsWith('bytes=')) {
    return 'invalid';
  }

  // An empty resource cannot satisfy any range
  if (!Number.isFinite(size) || size <= 0) {
    return 'invalid';
  }

  // Only the first range of a multi-range request is used
  const spec = (trimmed.slice('bytes='.length).split(',')[0] ?? '').trim();
  if (spec === '') {
    return 'invalid';
  }

  // Suffix range: bytes=-n (last n bytes)
  const suffix = SUFFIX_RANGE.exec(spec);
  if (suffix) {
    const n = Number(suffix[1]);
    if (n <= 0) {
      return 'invalid';
    }
    if (n >= size) {
      return { offset: 0, length: size };
    }
    return { offset: size - n, length: n };
  }

  // Open-ended range: bytes=a- (from a to the end)
  const open = OPEN_RANGE.exec(spec);
  if (open) {
    const a = Number(open[1]);
    if (a >= size) {
      return 'invalid';
    }
    return { offset: a, length: size - a };
  }

  // Normal range: bytes=a-b
  const normal = NORMAL_RANGE.exec(spec);
  if (normal) {
    const a = Number(normal[1]);
    const b = Number(normal[2]);
    if (a > b || a >= size) {
      return 'invalid';
    }
    const end = Math.min(b, size - 1);
    return { offset: a, length: end - a + 1 };
  }

  return 'invalid';
}
