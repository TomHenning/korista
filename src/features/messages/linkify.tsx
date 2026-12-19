import { type ReactNode } from 'react';

const URL_REGEX = /https?:\/\/[^\s<>"]+/g;
// Punctuation that ends a sentence rather than the link: 'Se https://x.no.' links https://x.no
const TRAILING = /[.,;:!?)\]}'»]+$/;

/**
 * Turns http(s) URLs into links that open in a new tab and keeps line breaks.
 * Everything else is plain text: React escapes it, and no HTML is ever parsed.
 */
export function linkify(text: string): ReactNode[] {
  const result: ReactNode[] = [];
  text.split('\n').forEach((line, lineIndex) => {
    if (lineIndex > 0) {
      result.push(<br key={`br-${lineIndex}`} />);
    }
    let last = 0;
    for (const match of line.matchAll(URL_REGEX)) {
      const start = match.index ?? 0;
      const url = match[0].replace(TRAILING, '');
      if (start > last) {
        result.push(<span key={`t-${lineIndex}-${last}`}>{line.slice(last, start)}</span>);
      }
      result.push(
        <a key={`a-${lineIndex}-${start}`} href={url} target="_blank" rel="noopener noreferrer">
          {url}
        </a>,
      );
      last = start + url.length;
    }
    if (last < line.length) {
      result.push(<span key={`t-${lineIndex}-${last}`}>{line.slice(last)}</span>);
    }
  });
  return result;
}
