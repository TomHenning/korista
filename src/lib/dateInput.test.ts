import { describe, expect, it } from 'vitest';
import { parseDate, parseTime, showDate } from './dateInput';

describe('parseDate', () => {
  it.each([
    ['24.12.2026', '2026-12-24'],
    ['24.12.26', '2026-12-24'],
    ['1.2.2027', '2027-02-01'],
    ['241226', '2026-12-24'],
    ['24122026', '2026-12-24'],
    ['2026-12-24', '2026-12-24'],
    [' 24/12/2026 ', '2026-12-24'],
    ['', ''],
  ])('reads %s', (text, expected) => {
    expect(parseDate(text)).toBe(expected);
  });

  it.each(['31.02.2026', '24.13.2026', '12/24', 'i morgen', '2026-2-30'])('refuses %s', (text) => {
    expect(parseDate(text)).toBeNull();
  });

  it('shows a value day first', () => {
    expect(showDate('2026-12-24')).toBe('24.12.2026');
    expect(showDate('')).toBe('');
  });
});

describe('parseTime', () => {
  it.each([
    ['19:30', '19:30'],
    ['19.30', '19:30'],
    ['1930', '19:30'],
    ['9:05', '09:05'],
    ['7', '07:00'],
    ['00:00', '00:00'],
    ['', ''],
  ])('reads %s', (text, expected) => {
    expect(parseTime(text)).toBe(expected);
  });

  it.each(['24:00', '7:60', '7pm', '7:30 PM', '19:3'])('refuses %s', (text) => {
    expect(parseTime(text)).toBeNull();
  });
});
