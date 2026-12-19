export type Locale = 'nb' | 'en';

export interface PushTexts {
  reminderTitle: string;
  reminderBody(title: string, day: 'today' | 'tomorrow', time: string): string;
  unknownAuthor: string;
}

export const PUSH_TEXTS: Record<Locale, PushTexts> = {
  nb: {
    reminderTitle: 'Påminnelse',
    reminderBody: (title, day, time) => `Påminnelse: ${title} ${day === 'today' ? 'i dag' : 'i morgen'} kl. ${time}`,
    unknownAuthor: 'Ukjent',
  },
  en: {
    reminderTitle: 'Reminder',
    reminderBody: (title, day, time) => `Reminder: ${title} ${day} at ${time}`,
    unknownAuthor: 'Unknown',
  },
};

function normalizeLocale(value: unknown): Locale {
  return value === 'en' ? 'en' : 'nb';
}

/** Splits subscriptions by their owner's language, so each language gets one payload. */
export function byLocale<T extends { user_id: string }>(
  subscriptions: T[],
  members: Array<{ id: string; locale: string | null }>,
): Map<Locale, T[]> {
  const localeOf = new Map(members.map((m) => [m.id, normalizeLocale(m.locale)]));
  const groups = new Map<Locale, T[]>();
  for (const s of subscriptions) {
    const locale = localeOf.get(s.user_id) ?? 'nb';
    groups.set(locale, [...(groups.get(locale) ?? []), s]);
  }
  return groups;
}
