import i18n from '../i18n'

const TIME_ZONE = 'Europe/Oslo'

const getLocale = (): string => {
  const lang = i18n.language
  return lang === 'en' ? 'en-GB' : 'nb-NO'
}

const toDate = (d: Date | string): Date => {
  return d instanceof Date ? d : new Date(d)
}

const osloFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** Returns the Oslo wall-clock components of an instant, as if they were UTC milliseconds. */
const osloWallMs = (ms: number): number => {
  const parts = osloFormatter.formatToParts(new Date(ms))
  const get = (type: string): number =>
    Number(parts.find(p => p.type === type)?.value ?? '0')
  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'))
}

export const formatDate = (d: Date | string): string => {
  const date = toDate(d)
  const locale = getLocale()
  return new Intl.DateTimeFormat(locale, {
    timeZone: TIME_ZONE,
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date)
}

export const formatTime = (d: Date | string): string => {
  const date = toDate(d)
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)
}

export const formatDateTime = (d: Date | string): string => {
  return `${formatDate(d)}, ${formatTime(d)}`
}

export const formatWeekday = (d: Date | string): string => {
  const date = toDate(d)
  const locale = getLocale()
  return new Intl.DateTimeFormat(locale, {
    timeZone: TIME_ZONE,
    weekday: 'long',
  }).format(date)
}

export const formatRelative = (d: Date | string, now: Date | string = new Date()): string => {
  const date = toDate(d)
  const nowDate = toDate(now)

  // Get Oslo calendar dates as YYYY-MM-DD strings
  const dateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)

  const nowStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(nowDate)

  // Parse to compare
  const [dateYear, dateMonth, dateDay] = dateStr.split('-').map(Number)
  const [nowYear, nowMonth, nowDay] = nowStr.split('-').map(Number)

  const dateUTC = Date.UTC(dateYear, dateMonth - 1, dateDay)
  const nowUTC = Date.UTC(nowYear, nowMonth - 1, nowDay)

  const diffDays = Math.round((dateUTC - nowUTC) / (1000 * 60 * 60 * 24))

  if (diffDays === 0) {
    return i18n.t('relative.today', { ns: 'common' })
  } else if (diffDays === 1) {
    return i18n.t('relative.tomorrow', { ns: 'common' })
  } else if (diffDays === -1) {
    return i18n.t('relative.yesterday', { ns: 'common' })
  } else {
    return formatDate(date)
  }
}

/**
 * Converts an Oslo-local datetime string (YYYY-MM-DDTHH:mm) to an ISO instant string.
 * The offset is computed for the instant itself (DST-aware), independent of the
 * machine's own time zone. Returns an ISO 8601 string with milliseconds and Z suffix.
 */
export const fromOsloInput = (value: string): string => {
  const [datePart, timePart] = value.split('T')
  const [year, month, day] = datePart.split('-').map(n => parseInt(n, 10))
  const [hour, minute] = timePart.split(':').map(n => parseInt(n, 10))

  const wallMs = Date.UTC(year, month - 1, day, hour, minute)
  // offset = Oslo wall clock minus the instant; instant = wall - offset
  const firstGuess = wallMs - (osloWallMs(wallMs) - wallMs)
  const instant = wallMs - (osloWallMs(firstGuess) - firstGuess)
  return new Date(instant).toISOString()
}

/**
 * Converts an ISO instant string to an Oslo-local datetime string (YYYY-MM-DDTHH:mm).
 */
export const toOsloInput = (iso: string): string => {
  const date = new Date(iso)

  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })

  const parts = formatter.formatToParts(date)
  const getPart = (type: string): string => {
    const part = parts.find(p => p.type === type)
    return part?.value ?? ''
  }

  const year = getPart('year')
  const month = getPart('month')
  const day = getPart('day')
  const hour = getPart('hour')
  const minute = getPart('minute')

  return `${year}-${month}-${day}T${hour}:${minute}`
}

/** Day of month, short month and short weekday in Oslo time, for date tiles: { day: '16', month: 'des.', weekday: 'ons.' } */
export const formatDayParts = (d: Date | string): { day: string; month: string; weekday: string } => {
  const date = toDate(d)
  const locale = getLocale()
  const part = (options: Intl.DateTimeFormatOptions): string =>
    new Intl.DateTimeFormat(locale, { timeZone: TIME_ZONE, ...options }).format(date)
  return { day: part({ day: 'numeric' }).replace('.', ''), month: part({ month: 'short' }), weekday: part({ weekday: 'short' }) }
}
