// Which language the app starts in: the person's own choice on this device, else the first of the
// browser's languages the app has, else the installation's default (VITE_DEFAULT_LANGUAGE).

export type Language = 'nb' | 'en';

/** The app's language for a language tag such as nb-NO, nn or en-US, or null if it has none. */
export function parseLanguage(tag: string | null | undefined): Language | null {
  const primary = tag?.trim().toLowerCase().split(/[-_]/)[0];
  // Nynorsk and plain «no» readers get bokmål, the nearest the app has.
  if (primary === 'nb' || primary === 'nn' || primary === 'no') return 'nb';
  if (primary === 'en') return 'en';
  return null;
}

export function pickLanguage(
  stored: string | null,
  browserLanguages: readonly string[],
  fallback: Language,
): Language {
  if (stored === 'nb' || stored === 'en') return stored;
  for (const tag of browserLanguages) {
    const language = parseLanguage(tag);
    if (language) return language;
  }
  return fallback;
}

/** The browser's preferred languages; some embedded browsers report none. */
export function browserLanguages(): readonly string[] {
  if (typeof navigator === 'undefined') return [];
  if (navigator.languages?.length) return navigator.languages;
  return navigator.language ? [navigator.language] : [];
}
