import { expect, test } from 'vitest'
import type { CalendarItem } from '../../src/shared/calendar.ts'
import { addMonths, byDay, dayOf, isMonth, spanOf, weekStart, weeksOf } from '../../src/web/calendar/days.ts'

const about = { entry: 'e', type: 't', title: 'Hi' }

test('a time falls on the day the clock where someone is says', () => {
  expect(dayOf('2026-12-18T23:30:00.000Z', 'Europe/Paris')).toBe('2026-12-19')
  expect(dayOf('2026-12-18T23:30:00.000Z', 'America/New_York')).toBe('2026-12-18')
  const meeting: CalendarItem = { ...about, kind: 'date', field: 'f', start: '2026-12-18T23:30:00.000Z', zone: 'UTC' }
  expect(spanOf(meeting, 'Asia/Tokyo')).toEqual(['2026-12-19', '2026-12-19'])
  // A plain day stays where it is.
  const birthday: CalendarItem = { ...about, kind: 'date', field: 'f', start: '2026-12-18' }
  expect(spanOf(birthday, 'Asia/Tokyo')).toEqual(['2026-12-18', '2026-12-18'])
  const planned: CalendarItem = { ...about, kind: 'planned', channel: 'c', language: 'en', day: '2026-12-18' }
  expect(spanOf(planned, 'Asia/Tokyo')).toEqual(['2026-12-18', '2026-12-18'])
  expect(spanOf({ ...planned, at: '2026-12-18T20:00:00.000Z' }, 'Asia/Tokyo')).toEqual(['2026-12-19', '2026-12-19'])
})

test('something that lasts is on each of its days that are shown', () => {
  const trip: CalendarItem = { ...about, kind: 'date', field: 'f', start: '2026-11-29', end: '2026-12-02' }
  const days = byDay([trip], '2026-12-01', '2026-12-31', 'UTC')
  expect([...days.keys()]).toEqual(['2026-12-01', '2026-12-02'])
})

test('weeks start where someone is used to', () => {
  expect(weekStart('en-US')).toBe(7)
  expect(weekStart('en-GB')).toBe(1)
  // December 2026 starts on a Tuesday.
  const monday = weeksOf('2026-12', 1)
  expect(monday[0]![0]).toBe('2026-11-30')
  expect(monday.at(-1)!.at(-1)).toBe('2027-01-03')
  expect(weeksOf('2026-12', 7)[0]![0]).toBe('2026-11-29')
  // February 2027 starts on a Monday and fills four weeks exactly.
  expect(weeksOf('2027-02', 1)).toHaveLength(4)
})

test('months', () => {
  expect(addMonths('2026-12', 1)).toBe('2027-01')
  expect(addMonths('2027-01', -1)).toBe('2026-12')
  expect([isMonth('2026-12'), isMonth('2026-13'), isMonth('2026-1'), isMonth(3)]).toEqual([true, false, false, false])
})
