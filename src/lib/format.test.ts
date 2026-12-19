import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import i18n from '../i18n'
import { setLanguage } from '../i18n'
import {
  formatDate,
  formatDateTime,
  formatRelative,
  formatTime,
  formatWeekday,
  fromOsloInput,
  toOsloInput,
} from './format'

describe('format functions', () => {
  const testDate1 = '2025-03-14T17:30:00Z' // Oslo: 14 March 2025, 18:30
  const testDate2 = '2025-03-14T23:30:00Z' // Oslo: 15 March 2025, 00:30
  const nowDate = '2025-03-14T10:00:00Z' // Oslo: 14 March 2025, 11:00

  beforeEach(async () => {
    await setLanguage('nb')
  })

  afterEach(async () => {
    await setLanguage('nb')
  })

  describe('Norwegian', () => {
    beforeEach(async () => {
      await setLanguage('nb')
    })

    it('formats date correctly', () => {
      expect(formatDate(testDate1)).toBe('14. mars 2025')
    })

    it('formats time correctly', () => {
      expect(formatTime(testDate1)).toBe('18:30')
    })

    it('formats datetime correctly', () => {
      expect(formatDateTime(testDate1)).toBe('14. mars 2025, 18:30')
    })

    it('formats weekday correctly', () => {
      expect(formatWeekday(testDate1)).toBe('fredag')
    })

    it('handles date where UTC and Oslo differ', () => {
      expect(formatDate(testDate2)).toBe('15. mars 2025')
      expect(formatTime(testDate2)).toBe('00:30')
    })

    it('formats relative dates correctly', () => {
      expect(formatRelative('2025-03-15T08:00:00Z', nowDate)).toBe('i morgen')
      expect(formatRelative('2025-03-13T12:00:00Z', nowDate)).toBe('i går')
      expect(formatRelative(testDate1, nowDate)).toBe('i dag')
    })

    it('formats relative date with ISO string input', () => {
      expect(formatRelative('2025-03-15T08:00:00Z', '2025-03-14T10:00:00Z')).toBe('i morgen')
    })
  })

  describe('English', () => {
    beforeEach(async () => {
      await setLanguage('en')
    })

    it('formats date correctly', () => {
      expect(formatDate(testDate1)).toBe('14 March 2025')
    })

    it('formats time correctly', () => {
      expect(formatTime(testDate1)).toBe('18:30')
    })

    it('formats datetime correctly', () => {
      expect(formatDateTime(testDate1)).toBe('14 March 2025, 18:30')
    })

    it('formats weekday correctly', () => {
      expect(formatWeekday(testDate1)).toBe('Friday')
    })

    it('handles date where UTC and Oslo differ', () => {
      expect(formatDate(testDate2)).toBe('15 March 2025')
      expect(formatTime(testDate2)).toBe('00:30')
    })

    it('formats relative dates correctly', () => {
      expect(formatRelative('2025-03-15T08:00:00Z', nowDate)).toBe('tomorrow')
      expect(formatRelative('2025-03-13T12:00:00Z', nowDate)).toBe('yesterday')
      expect(formatRelative(testDate1, nowDate)).toBe('today')
    })

    it('formats relative date with ISO string input', () => {
      expect(formatRelative('2025-03-15T08:00:00Z', '2025-03-14T10:00:00Z')).toBe('tomorrow')
    })
  })

  describe('Oslo input conversion', () => {
    beforeEach(async () => {
      await setLanguage('nb')
    })

    it('converts winter time correctly (DST +01:00)', () => {
      // 2027-01-15T19:00 in Oslo is 18:00 UTC
      expect(fromOsloInput('2027-01-15T19:00')).toBe('2027-01-15T18:00:00.000Z')
    })

    it('converts summer time correctly (DST +02:00)', () => {
      // 2027-06-15T19:00 in Oslo is 17:00 UTC
      expect(fromOsloInput('2027-06-15T19:00')).toBe('2027-06-15T17:00:00.000Z')
    })

    it('converts UTC to Oslo input correctly', () => {
      // 2027-06-15T17:00:00.000Z in Oslo is 19:00
      expect(toOsloInput('2027-06-15T17:00:00.000Z')).toBe('2027-06-15T19:00')
    })

    it('round trips correctly for winter date', () => {
      const original = '2027-01-15T19:00'
      const iso = fromOsloInput(original)
      const back = toOsloInput(iso)
      expect(back).toBe(original)
    })

    it('round trips correctly for summer date', () => {
      const original = '2027-06-15T19:00'
      const iso = fromOsloInput(original)
      const back = toOsloInput(iso)
      expect(back).toBe(original)
    })

    it('round trips correctly for DST transition date', () => {
      // 2027-03-28 is when DST starts in Norway (clocks go forward at 02:00 to 03:00)
      const original = '2027-03-28T03:30'
      const iso = fromOsloInput(original)
      const back = toOsloInput(iso)
      expect(back).toBe(original)
    })
  })
})
