import i18next from 'i18next'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import type { CalendarDate } from '../../src/shared/calendar.ts'
import type { EntryType, Field, Kind } from '../../src/shared/types.ts'
import { datesSaid } from '../../src/web/card/dates.ts'
import en from '../../src/web/text/en.json' with { type: 'json' }

beforeAll(async () => {
  vi.stubGlobal('navigator', { languages: ['en-US'] })
  await i18next.init({ lng: 'en', resources: { en: { translation: en } }, interpolation: { escapeValue: false } })
})

const field = (name: string, kind: Kind): Field =>
  ({ id: name.toLowerCase(), key: name.toLowerCase(), name, kind, inList: true }) as Field
const fields = [
  field('Start', 'date_time'),
  field('End', 'date_time'),
  field('Deadline', 'date'),
  field('Birthday', 'date'),
  field('Note', 'text'),
]
const pairs: CalendarDate[] = [
  { field: 'start', end: 'end', yearly: false },
  { field: 'birthday', yearly: true },
]
const type = { fields, dates: pairs, language: 'en' } as Pick<EntryType, 'dates' | 'fields' | 'language'>
const paris = (at: string) => ({ at, zone: 'Europe/Paris' })
const tokyo = (at: string) => ({ at, zone: 'Asia/Tokyo' })

/** What the line says, with the spaces that keep a date together made plain. */
function said(values: Record<string, unknown>, shown = Object.keys(values)) {
  const all = datesSaid(type, values, shown, { t: i18next.t, zone: 'Europe/Paris', year: '2026' })
  return Object.fromEntries([...all].map(([id, text]) => [id, text.replace(/[\u00a0\u2009\u202f]/g, ' ')]))
}

describe('the line under the name', () => {
  test('a start and its end read as one span, saying once what they share', () => {
    expect(said({ start: paris('2026-12-26T18:00:00Z'), end: paris('2026-12-26T22:30:00Z') })).toEqual({
      start: 'Dec 26, 7:00 – 11:30 PM',
      end: '',
    })
    expect(said({ start: '2026-12-23', end: '2026-12-25' })).toEqual({ start: 'Dec 23 – 25', end: '' })
    // An event of one day is that day.
    expect(said({ start: '2026-12-23', end: '2026-12-23' }).start).toBe('Dec 23')
    expect(said({ start: paris('2026-12-26T18:00:00Z'), end: paris('2026-12-27T01:00:00Z') }).start).toBe(
      'Dec 26, 7:00 PM – Dec 27, 2:00 AM',
    )
    // A day and a time can be a pair too.
    expect(said({ start: paris('2026-12-26T18:00:00Z'), end: '2026-12-28' }).start).toBe('Dec 26, 7:00 PM – Dec 28')
  })

  test('the year is only said when it is not this one', () => {
    expect(said({ start: '2026-12-30', end: '2027-01-02' }).start).toBe('Dec 30, 2026 – Jan 2, 2027')
    expect(said({ start: '2027-03-01', end: '2027-03-04' }).start).toBe('Mar 1 – 4, 2027')
    expect(said({ deadline: '2027-01-08' }).deadline).toBe('Deadline Jan 8, 2027')
  })

  test('a date on its own says what it is, unless it is when the entry is', () => {
    expect(said({ deadline: '2026-12-24', birthday: '2026-03-03' })).toEqual({
      deadline: 'Deadline Dec 24',
      birthday: 'Birthday Mar 3',
    })
    // A start without its end is still when it is.
    expect(said({ start: paris('2026-12-26T18:00:00Z') }).start).toBe('Dec 26, 7:00 PM')
    // When the end isn't shown, the start is said alone.
    expect(said({ start: '2026-12-23', end: '2026-12-25' }, ['start'])).toEqual({ start: 'Dec 23' })
    // An end without its start says it is one.
    expect(said({ end: '2026-12-25' })).toEqual({ end: 'End Dec 25' })
    expect(said({ start: '', end: '2026-12-25' }, ['start', 'end'])).toEqual({ end: 'End Dec 25' })
  })

  test('a time in another zone says which', () => {
    expect(said({ start: tokyo('2026-12-26T10:00:00Z'), end: tokyo('2026-12-26T14:30:00Z') }).start).toBe(
      'Dec 26, 7:00 – 11:30 PM (Tokyo time)',
    )
    // Two zones: each names its own, so neither is taken for the other.
    expect(said({ start: paris('2026-12-26T18:00:00Z'), end: tokyo('2026-12-27T06:00:00Z') }).start).toBe(
      'Dec 26, 7:00 PM (Paris time) – Dec 27, 3:00 PM (Tokyo time)',
    )
  })

  test('only dates are said here, and an end before its start is said as it is', () => {
    expect(said({ note: '2026-12-24' })).toEqual({})
    expect(said({ start: '2026-12-25', end: '2026-12-23' }).start).toBe('Dec 25 – Dec 23')
  })
})
