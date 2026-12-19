import { CHOIR_NAME } from '../../config';

export interface IcsEvent {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  location: string | null;
  description: string | null;
}

export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

// RFC 5545: lines longer than 75 octets (UTF-8 bytes, so æøå count twice) are folded,
// and continuation lines start with one space. Never split inside a character.
const encoder = new TextEncoder();

function foldLine(line: string): string[] {
  const maxOctets = 75;
  const lines: string[] = [];
  let current = '';
  let octets = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (octets + size > maxOctets) {
      lines.push(current);
      current = ' ';
      octets = 1;
    }
    current += char;
    octets += size;
  }
  lines.push(current);
  return lines;
}

// Accepts any ISO instant (Supabase sends '2027-01-15T18:00:00+00:00') -> 20270115T180000Z.
function toUtcFormat(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function buildIcs(event: IcsEvent, now: Date = new Date()): string {
  const lines: string[] = [];

  const addLine = (line: string) => {
    lines.push(...foldLine(line));
  };

  addLine('BEGIN:VCALENDAR');
  addLine('VERSION:2.0');
  addLine(`PRODID:-//${escapeIcsText(CHOIR_NAME)}//Kalender//NO`);
  addLine('CALSCALE:GREGORIAN');
  addLine('BEGIN:VEVENT');
  addLine(`UID:${event.id}@choir-app`);
  addLine(`DTSTAMP:${toUtcFormat(now.toISOString())}`);
  addLine(`DTSTART:${toUtcFormat(event.startsAt)}`);
  if (event.endsAt) {
    addLine(`DTEND:${toUtcFormat(event.endsAt)}`);
  }
  addLine(`SUMMARY:${escapeIcsText(event.title)}`);
  if (event.location) {
    addLine(`LOCATION:${escapeIcsText(event.location)}`);
  }
  if (event.description) {
    addLine(`DESCRIPTION:${escapeIcsText(event.description)}`);
  }
  addLine('END:VEVENT');
  addLine('END:VCALENDAR');
  addLine(''); // Trailing CRLF

  return lines.join('\r\n');
}
