import type { AttendanceResponse, SummaryRow, VoicePart } from './attendanceApi';

export function presentPercent(present: number, events: number): number {
  if (events === 0) {
    return 0;
  }
  return Math.round((present / events) * 100);
}

export function initialPresent(entry: { response: AttendanceResponse | null; present: boolean | null }): boolean {
  if (entry.present !== null) {
    return entry.present;
  }
  return entry.response === 'yes';
}

export function countResponses(
  entries: { response: AttendanceResponse | null }[]
): { yes: number; no: number; maybe: number; none: number } {
  const counts = { yes: 0, no: 0, maybe: 0, none: 0 };
  for (const entry of entries) counts[entry.response ?? 'none']++;
  return counts;
}

const DEFAULT_ORDER: VoicePart[] = ['T1', 'T2', 'B1', 'B2'];

/**
 * Items grouped by voice part: the choir's parts in `order`, then parts that are
 * no longer in the list (alphabetical), then members without a part. Nobody is left out.
 */
export function groupByVoice<T extends { voicePart: VoicePart | null }>(
  items: T[],
  order: VoicePart[] = DEFAULT_ORDER
): { voicePart: VoicePart | null; entries: T[] }[] {
  const groups = new Map<VoicePart | null, T[]>();
  for (const item of items) {
    const list = groups.get(item.voicePart) ?? [];
    list.push(item);
    groups.set(item.voicePart, list);
  }

  const stray = [...groups.keys()]
    .filter((k): k is VoicePart => k !== null && !order.includes(k))
    .sort();
  const keys: (VoicePart | null)[] = [...order, ...stray, null];

  return keys
    .filter((k) => groups.has(k))
    .map((k) => ({ voicePart: k, entries: groups.get(k) ?? [] }));
}

/** Smallest group whose figures are shown on their own; smaller ones could single someone out. */
export const MIN_GROUP_SIZE = 3;

/**
 * Like groupByVoice, but voice parts with fewer than `min` members and members without a
 * part are pooled into one "others" group (voicePart null). If that pool is itself too
 * small, the smallest voice parts join it, so no shown group, and no difference between
 * the whole choir and the shown groups, describes fewer than `min` people.
 */
export function groupForPrivacy<T extends { voicePart: VoicePart | null }>(
  items: T[],
  order: VoicePart[] = DEFAULT_ORDER,
  min = MIN_GROUP_SIZE
): { voicePart: VoicePart | null; entries: T[] }[] {
  const groups = groupByVoice(items, order);
  const shown = groups.filter((g) => g.voicePart !== null && g.entries.length >= min);
  const others = groups.filter((g) => !shown.includes(g)).flatMap((g) => g.entries);

  while (others.length > 0 && others.length < min && shown.length > 0) {
    const smallest = shown.reduce((a, b) => (b.entries.length <= a.entries.length ? b : a));
    shown.splice(shown.indexOf(smallest), 1);
    others.push(...smallest.entries);
  }

  return others.length > 0 ? [...shown, { voicePart: null, entries: others }] : shown;
}

export type VoiceSummary = {
  voicePart: VoicePart | null;
  members: number;
  /** Member-events: each member counted once for each event in the period. */
  possible: number;
  present: number;
  respondedYes: number;
};

function addUp(voicePart: VoicePart | null, rows: SummaryRow[]): VoiceSummary {
  return {
    voicePart,
    members: rows.length,
    possible: rows.reduce((n, r) => n + r.events, 0),
    present: rows.reduce((n, r) => n + r.present, 0),
    respondedYes: rows.reduce((n, r) => n + r.respondedYes, 0),
  };
}

/** Per-person attendance added up per voice part (small ones pooled) and for the whole choir. */
export function summarizeByVoice(
  rows: SummaryRow[],
  order: VoicePart[] = DEFAULT_ORDER,
  min = MIN_GROUP_SIZE
): { parts: VoiceSummary[]; total: VoiceSummary } {
  return {
    parts: groupForPrivacy(rows, order, min).map((g) => addUp(g.voicePart, g.entries)),
    total: addUp(null, rows),
  };
}

export function defaultSemesterRange(today: Date): { from: string; to: string } {
  const year = today.getFullYear();
  const month = today.getMonth();

  const pad = (n: number): string => String(n).padStart(2, '0');

  if (month >= 0 && month <= 5) {
    return { from: `${year}-${pad(1)}-01`, to: `${year}-${pad(6)}-30` };
  } else {
    return { from: `${year}-${pad(8)}-01`, to: `${year}-${pad(12)}-31` };
  }
}
