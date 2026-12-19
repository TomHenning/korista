import type { CSSProperties, ReactNode } from 'react';
import type { VoiceTag } from '../../lib/voiceParts';
import styles from './markdown.module.css';

export type VoiceOptions = {
  /** Resolves the codes of a tag such as {T1+B}; null when none of them is a known part. */
  resolve: (tokens: string[]) => VoiceTag | null;
  /** A voice part code: passages for other parts are dimmed. */
  highlight?: string | null;
};

type Format = { bold?: boolean; italic?: boolean };

const VOICE_CODE = '[A-Z][A-Z0-9]{0,5}';
const VOICE_TAG = `\\[([^\\]\\n]+)\\]\\{(${VOICE_CODE}(?:\\+${VOICE_CODE})*)\\}`;
// A passage for someone outside the choir's parts, by name: [text]{@Per}, [text]{@publikum}
const NAMED_TAG = `\\[([^\\]\\n]+)\\]\\{@([^{}\\[\\]\\n]{1,40})\\}`;
// At each position: a voice tag [text]{T1+B}, a named tag, then **bold**, then *italic*.
const INLINE = new RegExp(`${VOICE_TAG}|${NAMED_TAG}|\\*\\*([^*]+)\\*\\*|\\*([^*]+)\\*`, 'g');

/** The name of the last named passage in a paragraph, so lines after it for the same name skip it. */
type Run = { name: string | null };

/** The codes of every voice tag in the source, e.g. '[a]{T} [b]{B1+B2}' -> [['T'], ['B1', 'B2']]. */
export function voiceTagTokens(source: string): string[][] {
  const results: string[][] = [];
  for (const match of source.matchAll(new RegExp(VOICE_TAG, 'g'))) {
    results.push(match[2].split('+'));
  }
  return results;
}

function leaf(text: string, format: Format, key: number): ReactNode {
  let content: ReactNode = text;
  if (format.italic) content = <em key={key}>{content}</em>;
  if (format.bold) content = <strong key={key}>{content}</strong>;
  return typeof content === 'string' ? <span key={key}>{content}</span> : content;
}

function voiceSpan(children: ReactNode[], tokens: string[], key: number, voices?: VoiceOptions): ReactNode {
  const voice = voices?.resolve(tokens);
  // Unknown codes: the text shows as plain text and the tag stays hidden
  if (!voice) return <span key={key}>{children}</span>;

  const highlight = voices?.highlight;
  const dimmed = highlight && !voice.codes.includes(highlight);
  // A passage for several voices gets the first colour and an underline in the second;
  // a passage in one colour needs no underline
  const classes = [styles.voice];
  if (voice.colors.length > 1) classes.push(styles.mixed);
  if (dimmed) classes.push(styles.dimmed);
  const colors = {
    '--voice-color': `var(--voice-${voice.colors[0]})`,
    '--voice-second': `var(--voice-${voice.colors[1] ?? voice.colors[0]})`,
  } as CSSProperties;
  return (
    <span
      key={key}
      className={classes.join(' ')}
      style={colors}
      data-voice={voice.codes.join(' ')}
    >
      <span className={styles.srOnly}>{voice.label}: </span>
      {children}
    </span>
  );
}

/** A passage the choir does not sing: in italics, after the name of whoever it is for. */
function namedSpan(children: ReactNode[], name: string, key: number, run: Run, voices?: VoiceOptions): ReactNode {
  const showName = run.name !== name;
  run.name = name;
  const classes = [styles.named];
  if (voices?.highlight) classes.push(styles.dimmed);
  return (
    <span key={key} className={classes.join(' ')} data-name={name}>
      <span className={showName ? styles.name : styles.srOnly}>{name}: </span>
      {children}
    </span>
  );
}

function inline(text: string, voices?: VoiceOptions, format: Format = {}, run: Run = { name: null }): ReactNode[] {
  const nodes: ReactNode[] = [];
  let pos = 0;
  for (const match of text.matchAll(INLINE)) {
    const at = match.index;
    const [full, voiceText, codes, namedText, name, bold, italic] = match;
    if (at > pos) {
      if (text.slice(pos, at).trim()) run.name = null;
      nodes.push(leaf(text.slice(pos, at), format, pos));
    }
    if (voiceText !== undefined) {
      run.name = null;
      nodes.push(voiceSpan(inline(voiceText, voices, format), codes.split('+'), at, voices));
    } else if (namedText !== undefined) {
      const children = inline(namedText, voices, format);
      nodes.push(name.trim() ? namedSpan(children, name.trim(), at, run, voices) : <span key={at}>{children}</span>);
    } else if (bold !== undefined) {
      nodes.push(<span key={at}>{inline(bold, voices, { ...format, bold: true })}</span>);
    } else {
      nodes.push(<span key={at}>{inline(italic, voices, { ...format, italic: true })}</span>);
    }
    pos = at + full.length;
  }
  if (pos < text.length) {
    if (text.slice(pos).trim()) run.name = null;
    nodes.push(leaf(text.slice(pos), format, pos));
  }
  return nodes;
}

function isHeading(line: string): boolean {
  return line.startsWith('# ') || line.startsWith('## ');
}

function isListItem(line: string): boolean {
  return line.startsWith('- ') || line.startsWith('* ');
}

export function renderMarkdown(source: string, voices?: VoiceOptions): ReactNode {
  const lines = source.split('\n');
  const nodes: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const key = i;

    if (isHeading(line)) {
      const level = line.startsWith('## ') ? 2 : 1;
      const children = inline(line.slice(level + 1), voices);
      nodes.push(level === 1 ? <h1 key={key}>{children}</h1> : <h2 key={key}>{children}</h2>);
    } else if (isListItem(line)) {
      const items: ReactNode[] = [];
      while (i < lines.length && isListItem(lines[i])) {
        items.push(<li key={i}>{inline(lines[i].slice(2), voices)}</li>);
        i++;
      }
      nodes.push(<ul key={key}>{items}</ul>);
      continue;
    } else if (line.trim() === '') {
      nodes.push(<br key={key} />);
    } else {
      // A paragraph runs until a blank line, a heading or a list; its lines are kept apart by <br>
      const children: ReactNode[] = [];
      const run: Run = { name: null };
      while (i < lines.length && lines[i].trim() !== '' && !isHeading(lines[i]) && !isListItem(lines[i])) {
        if (children.length > 0) children.push(<br key={`br-${i}`} />);
        children.push(<span key={i}>{inline(lines[i], voices, {}, run)}</span>);
        i++;
      }
      nodes.push(<p key={key}>{children}</p>);
      continue;
    }

    i++;
  }

  return <div>{nodes}</div>;
}
