// Dates and times typed by hand, shown as dd.mm.yyyy and 24-hour hh:mm whatever the
// browser's language. Values are the same strings the native inputs use: yyyy-mm-dd, HH:MM.

const pad = (n: number) => String(n).padStart(2, '0');

function isoDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  const valid = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return valid ? `${year}-${pad(month)}-${pad(day)}` : null;
}

/** '' for empty, yyyy-mm-dd for a real date, null otherwise. Accepts 24.12.2026, 24.12.26,
 *  241226, 24122026 and 2026-12-24. */
export function parseDate(text: string): string | null {
  const value = text.trim();
  if (value === '') return '';
  const iso = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) return isoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const dmy = value.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/) ?? value.match(/^(\d{2})(\d{2})(\d{2}|\d{4})$/);
  if (!dmy) return null;
  const year = Number(dmy[3]) + (dmy[3].length === 2 ? 2000 : 0);
  return isoDate(year, Number(dmy[2]), Number(dmy[1]));
}

/** yyyy-mm-dd as dd.mm.yyyy. */
export function showDate(value: string): string {
  const [year, month, day] = value.split('-');
  return value ? `${day}.${month}.${year}` : '';
}

/** '' for empty, HH:MM for a time of day, null otherwise. Accepts 19:30, 19.30, 1930 and 19. */
export function parseTime(text: string): string | null {
  const value = text.trim();
  if (value === '') return '';
  const match = value.match(/^(\d{1,2})(?:[:.]?(\d{2}))?$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2] ?? 0);
  return hour < 24 && minute < 60 ? `${pad(hour)}:${pad(minute)}` : null;
}
