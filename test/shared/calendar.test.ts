import { describe, expect, test } from 'vitest'
import { inYear, monthDays, occurrences } from '../../src/shared/calendar.ts'

describe('days on the calendar', () => {
  test('29 February is 28 February in a year without one', () => {
    expect(inYear('2000-02-29', 2027)).toBe('2027-02-28')
    expect(inYear('2000-02-29', 2028)).toBe('2028-02-29')
    expect(inYear('1990-05-14', 2026)).toBe('2026-05-14')
  })

  test('the months and days of a range include 29 February when its 28 February stands in for it', () => {
    expect(monthDays('2026-12-30', '2027-01-02')).toEqual(['12-30', '12-31', '01-01', '01-02'])
    expect(monthDays('2027-02-27', '2027-03-01')).toEqual(['02-27', '02-28', '02-29', '03-01'])
    expect(monthDays('2028-02-27', '2028-03-01')).toEqual(['02-27', '02-28', '02-29', '03-01'])
  })

  test('a date that comes once falls on the days it covers', () => {
    const event = { start: '2026-11-30', end: '2026-12-02', yearly: false }
    expect(occurrences(event, '2026-12-01', '2026-12-31')).toEqual([{ start: '2026-11-30', end: '2026-12-02' }])
    expect(occurrences(event, '2026-12-03', '2026-12-31')).toEqual([])
    expect(occurrences(event, '2026-11-01', '2026-11-29')).toEqual([])
  })

  test('one that comes every year starts in its own year, and can cross the end of a year', () => {
    const birthday = { start: '1990-05-14', yearly: true }
    expect(occurrences(birthday, '2026-05-01', '2026-05-31')).toEqual([{ start: '2026-05-14' }])
    expect(occurrences(birthday, '1989-05-01', '1989-05-31')).toEqual([])
    const holidays = { start: '2020-12-30', end: '2021-01-02', yearly: true }
    expect(occurrences(holidays, '2027-01-01', '2027-01-31')).toEqual([{ start: '2026-12-30', end: '2027-01-02' }])
    // The one that ends early in the year, and the one that starts at its end.
    expect(occurrences(holidays, '2026-01-01', '2026-12-31')).toEqual([
      { start: '2025-12-30', end: '2026-01-02' },
      { start: '2026-12-30', end: '2027-01-02' },
    ])
  })

  test('a time that comes every year keeps its own clock, across a change of clocks', () => {
    // 9:00 in Paris, in winter time in 2025 and in summer time in 2026, which began that night.
    const meeting = {
      start: '2025-03-29T08:00:00.000Z',
      end: '2025-03-29T09:00:00.000Z',
      zone: 'Europe/Paris',
      yearly: true,
    }
    expect(occurrences(meeting, '2026-03-01', '2026-03-31')).toEqual([
      { start: '2026-03-29T07:00:00.000Z', end: '2026-03-29T08:00:00.000Z' },
    ])
  })

  test('a time falls on the day its own clock says', () => {
    const late = { start: '2026-12-15T23:30:00.000Z', zone: 'Asia/Tokyo', yearly: false }
    expect(occurrences(late, '2026-12-16', '2026-12-16')).toEqual([{ start: late.start }])
    expect(occurrences(late, '2026-12-15', '2026-12-15')).toEqual([])
  })
})
