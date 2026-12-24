import i18next, { type TFunction } from 'i18next'
import { beforeAll, expect, test, vi } from 'vitest'
import { plannedOf, soonDays } from '../../src/web/sending/days.ts'

beforeAll(async () => {
  vi.stubGlobal('navigator', { languages: ['en-GB'] })
  await i18next.init({ lng: 'en', resources: {} })
})

const t = ((key: string) => key.split('.').at(-1)) as unknown as TFunction
const days = (now: string, zone = 'Europe/Paris') => soonDays(zone, t, new Date(now)).map(each => each.name)

test('a plan offers today, tomorrow, and the next Friday and Monday, in order and once each', () => {
  // A Wednesday.
  expect(days('2026-12-23T10:00:00Z')).toEqual(['today', 'tomorrow', 'Fri 25', 'Mon 28'])
  // On a Thursday, tomorrow is Friday.
  expect(days('2026-12-24T10:00:00Z')).toEqual(['today', 'tomorrow', 'Mon 28'])
  // On a Friday, the next Friday is a week later, after Monday.
  expect(days('2026-12-25T10:00:00Z')).toEqual(['today', 'tomorrow', 'Mon 28', 'Fri 1'])
  // On a Sunday, tomorrow is Monday.
  expect(days('2026-12-27T10:00:00Z')).toEqual(['today', 'tomorrow', 'Fri 1'])
})

test('the days are those of the place, not of whoever looks', () => {
  // Late on Thursday in New York is already Friday in Paris.
  const late = '2026-12-25T03:00:00Z'
  expect(soonDays('Europe/Paris', t, new Date(late))[0]!.day).toBe('2026-12-25')
  expect(soonDays('America/New_York', t, new Date(late))[0]!.day).toBe('2026-12-24')
})

test('a plan goes back as it was: its moment, or its day', () => {
  expect(plannedOf({ day: '2026-12-25' })).toBe('2026-12-25')
  expect(plannedOf({ day: '2026-12-25', at: '2026-12-25T08:00:00.000Z' })).toBe('2026-12-25T08:00:00.000Z')
  expect(plannedOf(null)).toBe(null)
})
