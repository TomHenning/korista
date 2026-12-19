import { toOsloInput } from '../../lib/format';

export interface MonthGroup<T> {
  key: string;
  label: string;
  events: T[];
}

export function groupByMonth<T extends { starts_at: string }>(events: T[], language: string): MonthGroup<T>[] {
  const groups: MonthGroup<T>[] = [];
  const seenKeys = new Set<string>();

  for (const event of events) {
    const key = toOsloInput(event.starts_at).slice(0, 7); // YYYY-MM
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      const date = new Date(event.starts_at);
      const locale = language === 'en' ? 'en-GB' : 'nb-NO';
      const label = new Intl.DateTimeFormat(locale, {
        timeZone: 'Europe/Oslo',
        month: 'long',
        year: 'numeric',
      }).format(date);
      // Capitalize first character
      const capitalizedLabel = label.charAt(0).toUpperCase() + label.slice(1);
      groups.push({ key, label: capitalizedLabel, events: [] });
    }
    // Find the group and add the event
    const group = groups.find(g => g.key === key);
    if (group) {
      group.events.push(event);
    }
  }

  return groups;
}
