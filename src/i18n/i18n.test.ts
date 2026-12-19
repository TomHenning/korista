import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import i18n from './index'
import { setLanguage } from './index'
import nbCommon from './locales/nb/common.json'
import enCommon from './locales/en/common.json'

// Helper to collect all keys from a JSON object
const collectKeys = (obj: Record<string, unknown>, prefix = ''): string[] => {
  const keys: string[] = []
  for (const key in obj) {
    const fullKey = prefix ? `${prefix}.${key}` : key
    if (typeof obj[key] === 'object' && obj[key] !== null) {
      keys.push(...collectKeys(obj[key] as Record<string, unknown>, fullKey))
    } else {
      keys.push(fullKey)
    }
  }
  return keys
}

describe('i18n', () => {
  beforeEach(async () => {
    await setLanguage('nb')
  })

  afterEach(async () => {
    await setLanguage('nb')
  })

  it('has identical key sets in nb and en common.json', () => {
    const nbKeys = collectKeys(nbCommon).sort()
    const enKeys = collectKeys(enCommon).sort()
    expect(nbKeys).toEqual(enKeys)
  })

  it('setLanguage changes i18n.language and localStorage', async () => {
    await setLanguage('en')
    expect(i18n.language).toBe('en')
    expect(localStorage.getItem('lang')).toBe('en')
    expect(document.documentElement.lang).toBe('en')

    await setLanguage('nb')
    expect(i18n.language).toBe('nb')
    expect(localStorage.getItem('lang')).toBe('nb')
    expect(document.documentElement.lang).toBe('nb')
  })

  it('t() returns correct translations', () => {
    expect(i18n.t('nav.songs')).toBe('Repertoar')
  })

  it('t() returns English translation when language is en', async () => {
    await setLanguage('en')
    expect(i18n.t('nav.songs')).toBe('Repertoire')
  })
})
