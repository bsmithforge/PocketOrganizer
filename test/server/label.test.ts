// What a cell says, and when something is due.

import { describe, expect, test } from 'vitest'
import { isDue, labelOf, takes, today, untouched } from '../../src/shared/sending.ts'

const cell = (change: object = {}) => ({ ...untouched('en', 'c'), ...change })
const at = (iso: string) => new Date(iso)
const paris = { zone: 'Europe/Paris', written: true, now: at('2026-12-18T12:00:00Z') }

describe('the label of a cell', () => {
  test('says not going before anything else, even with a plan or a hold', () => {
    expect(labelOf(cell({ going: false }), paris)).toEqual({ is: 'not_going', hold: false })
    expect(labelOf(cell({ going: false, hold: true, planned: { day: '2026-12-01' } }), paris)).toMatchObject({
      is: 'not_going',
    })
  })

  test('says due once the planned day has started in the time zone of the place', () => {
    const planned = { day: '2026-12-19' }
    // 23:00 UTC on the 18th is already the 19th in Paris, but not yet in Lisbon or New York.
    const late = at('2026-12-18T23:00:00Z')
    expect(labelOf(cell({ planned }), { ...paris, now: late }).is).toBe('due')
    expect(labelOf(cell({ planned }), { ...paris, zone: 'Europe/Lisbon', now: late }).is).toBe('planned')
    expect(labelOf(cell({ planned }), { ...paris, zone: 'America/New_York', now: late }).is).toBe('planned')
    expect(labelOf(cell({ planned }), { ...paris, now: at('2026-12-18T22:59:59Z') }).is).toBe('planned')
    expect(labelOf(cell({ planned }), { ...paris, now: at('2026-12-18T23:00:00Z') }).is).toBe('due')
    expect(labelOf(cell({ planned }), { ...paris, now: at('2026-12-25T00:00:00Z') }).is).toBe('due')
    expect(labelOf(cell({ planned: { day: '2026-12-18' } }), paris).is).toBe('due')
  })

  test('says due when a day is in the past in Tokyo, which is ahead of UTC', () => {
    const now = at('2026-12-18T16:00:00Z')
    expect(labelOf(cell({ planned: { day: '2026-12-19' } }), { ...paris, zone: 'Asia/Tokyo', now }).is).toBe('due')
    expect(labelOf(cell({ planned: { day: '2026-12-19' } }), { ...paris, zone: 'UTC', now }).is).toBe('planned')
  })

  test('says due from the first moment of a day on which the clocks change', () => {
    // In Santiago the clocks go from midnight to 1:00 when summer time starts, so 6 September 2026 starts at 1:00.
    const santiago = { ...paris, zone: 'America/Santiago' }
    const spring = { day: '2026-09-06' }
    expect(labelOf(cell({ planned: spring }), { ...santiago, now: at('2026-09-06T03:59:59Z') }).is).toBe('planned')
    expect(labelOf(cell({ planned: spring }), { ...santiago, now: at('2026-09-06T04:00:00Z') }).is).toBe('due')
    // In Paris, 25 October 2026 has 25 hours, so it starts at 22:00 UTC and the next day at 23:00.
    for (const [day, starts] of [
      ['2026-10-25', '2026-10-24T22:00:00Z'],
      ['2026-10-26', '2026-10-25T23:00:00Z'],
    ] as const) {
      const before = new Date(Date.parse(starts) - 1000)
      expect(labelOf(cell({ planned: { day } }), { ...paris, now: before }).is, day).toBe('planned')
      expect(labelOf(cell({ planned: { day } }), { ...paris, now: at(starts) }).is, day).toBe('due')
    }
  })

  test('says due once a moment is reached, whatever its day says', () => {
    const planned = { day: '2026-12-18', at: '2026-12-18T15:00:00.000Z' }
    expect(labelOf(cell({ planned }), { ...paris, now: at('2026-12-18T14:59:59Z') }).is).toBe('planned')
    expect(labelOf(cell({ planned }), { ...paris, now: at('2026-12-18T15:00:00Z') }).is).toBe('due')
    expect(labelOf(cell({ planned }), { ...paris, now: at('2026-12-18T20:00:00Z') }).is).toBe('due')
    // Its day is today, but the moment is ahead, so it is planned.
    expect(labelOf(cell({ planned: { day: '2026-12-18', at: '2026-12-18T23:00:00.000Z' } }), paris).is).toBe('planned')
  })

  test('says planned with its plan, and keeps the hold beside it', () => {
    const planned = { day: '2026-12-25' }
    expect(labelOf(cell({ planned }), paris)).toEqual({ is: 'planned', planned, hold: false })
    expect(labelOf(cell({ planned, hold: true }), paris)).toEqual({ is: 'planned', planned, hold: true })
  })

  test('never says due for something on hold, but says planned and on hold', () => {
    const planned = { day: '2026-12-01' }
    expect(labelOf(cell({ planned, hold: true }), paris)).toEqual({ is: 'planned', planned, hold: true })
    expect(labelOf(cell({ planned: { day: '2026-12-01', at: '2026-12-01T10:00:00Z' }, hold: true }), paris).is).toBe(
      'planned',
    )
  })

  test('says no text when there is nothing in the language, and to do otherwise', () => {
    expect(labelOf(cell(), { ...paris, written: false })).toEqual({ is: 'no_text', hold: false })
    expect(labelOf(cell(), paris)).toEqual({ is: 'to_do', hold: false })
    expect(labelOf(cell({ text: 'Own text' }), { ...paris, written: false }).is).toBe('to_do')
    expect(labelOf(cell({ hold: true }), paris)).toEqual({ is: 'to_do', hold: true })
  })

  test('says a plan before missing text', () => {
    expect(labelOf(cell({ planned: { day: '2099-01-01' } }), { ...paris, written: false }).is).toBe('planned')
  })

  test('uses the real time when no time is given', () => {
    expect(labelOf(cell({ planned: { day: '2000-01-01' } }), { written: true, zone: 'UTC' }).is).toBe('due')
    expect(labelOf(cell({ planned: { day: '2999-01-01' } }), { written: true, zone: 'UTC' }).is).toBe('planned')
  })
})

describe('days and channels', () => {
  test('give the day in a time zone, and the same moment in two days across the line', () => {
    const now = at('2026-12-18T23:30:00Z')
    expect(today('UTC', now)).toBe('2026-12-18')
    expect(today('Europe/Paris', now)).toBe('2026-12-19')
    expect(today('Pacific/Auckland', now)).toBe('2026-12-19')
    expect(today('America/Los_Angeles', now)).toBe('2026-12-18')
    expect(isDue({ day: '2026-12-19' }, 'Europe/Paris', now)).toBe(true)
    expect(isDue({ day: '2026-12-19' }, 'UTC', now)).toBe(false)
  })

  test('a channel without languages takes all, and one with languages takes only them', () => {
    expect(takes({ languages: [] }, 'fr')).toBe(true)
    expect(takes({ languages: ['fr'] }, 'fr')).toBe(true)
    expect(takes({ languages: ['fr'] }, 'en')).toBe(false)
  })
})
