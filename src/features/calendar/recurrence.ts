export const MAX_WEEKLY_OCCURRENCES = 104;

export function weeklyLocalStarts(firstLocal: string, untilDate: string): string[] {
  const [firstDatePart, timePart] = firstLocal.split('T');
  const [year, month, day] = firstDatePart.split('-').map(n => parseInt(n, 10));
  const [hour, minute] = timePart.split(':').map(n => parseInt(n, 10));

  const [untilYear, untilMonth, untilDay] = untilDate.split('-').map(n => parseInt(n, 10));
  const untilUTC = Date.UTC(untilYear, untilMonth - 1, untilDay);

  const firstUTC = Date.UTC(year, month - 1, day, hour, minute);
  const firstDateUTC = Date.UTC(year, month - 1, day);

  if (firstDateUTC > untilUTC) {
    return [];
  }

  const results: string[] = [];
  let currentUTC = firstUTC;
  let count = 0;

  while (count < MAX_WEEKLY_OCCURRENCES) {
    const currentDateUTC = currentUTC - (currentUTC % (1000 * 60 * 60 * 24));
    if (currentDateUTC > untilUTC) {
      break;
    }

    const date = new Date(currentUTC);
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, '0');
    const d = String(date.getUTCDate()).padStart(2, '0');
    const hh = String(date.getUTCHours()).padStart(2, '0');
    const mm = String(date.getUTCMinutes()).padStart(2, '0');
    results.push(`${y}-${m}-${d}T${hh}:${mm}`);

    currentUTC += 7 * 24 * 60 * 60 * 1000; // Add 7 days in milliseconds
    count++;
  }

  return results;
}
