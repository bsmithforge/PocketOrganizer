// A date and time can be a day alone, which is the whole day. Where a date ends can't come before where it starts.

import { expect, test } from 'vitest'
import type { CalendarItem } from '../../src/shared/calendar.ts'
import type { Entry } from '../../src/shared/entries.ts'
import type { EntryType } from '../../src/shared/types.ts'
import { emptyShape, type Shape } from '../../src/shared/views.ts'
import { type Browser, setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { makeType } from './history-tools.ts'

const name = { name: 'Name', kind: 'text', title: true }
const tokyo = (at: string) => ({ at, zone: 'Asia/Tokyo' })

async function setUp(db: Parameters<typeof setUpInstall>[0]) {
  const install = await setUpInstall(db)
  const event = await makeType(install.owner, {
    ...{ name: 'Event', plural: 'Events', calendar: true },
    fields: [name, { name: 'Start', kind: 'date_time' }, { name: 'End', kind: 'date_time' }],
    dates: [{ field: 'Start', end: 'End' }],
  })
  return { ...install, event }
}

const add = (who: Browser, type: EntryType, values: object) => who.ask('POST', '/entries', { type: type.id, values })
async function made(who: Browser, type: EntryType, values: object): Promise<Entry> {
  const { status, json, codes } = await add(who, type, values)
  if (status !== 201) throw new Error(`Not added: ${status} ${codes}`)
  return json
}
async function titles(who: Browser, type: EntryType, shape: Partial<Shape>) {
  const query = encodeURIComponent(JSON.stringify({ ...emptyShape, ...shape }))
  const { status, json, codes } = await who.ask('GET', `/entries?type=${type.id}&shape=${query}`)
  if (status !== 200) throw new Error(`Refused: ${codes}`)
  return (json.items as Entry[]).map(each => each.title).join(' ')
}
async function calendar(who: Browser, from: string, to: string) {
  const { status, json, codes } = await who.ask('GET', `/calendar?from=${from}&to=${to}`)
  if (status !== 200) throw new Error(`No calendar: ${status} ${codes}`)
  return (json.items as CalendarItem[]).map(each =>
    each.kind === 'date' ? [each.title, each.start, each.end ?? '', each.zone ?? ''] : [each.title],
  )
}

onBothEngines('a date and time', db => {
  test('can be a day alone, which stays as it was written', async () => {
    const { owner, event } = await setUp(db())
    const party = await made(owner, event, { name: 'Party', start: '2026-12-31' })
    expect(party.values.start).toBe('2026-12-31')
    expect((await owner.ask('GET', `/entries/${party.id}`)).json.values.start).toBe('2026-12-31')
    const timed = await owner.ask('PATCH', `/entries/${party.id}`, {
      marker: party.marker,
      values: { start: tokyo('2026-12-31T20:00:00+09:00') },
    })
    expect(timed.json.values.start).toEqual(tokyo('2026-12-31T11:00:00.000Z'))
    expect((await add(owner, event, { name: 'Odd', start: '2026-02-30' })).codes).toEqual([
      'invalid_value values.start',
    ])
  })

  test('sorts a day before the times of that day, and is found and grouped by its day', async () => {
    const { owner, event } = await setUp(db())
    await made(owner, event, { name: 'Evening', start: '2026-12-15T19:00:00+01:00' })
    await made(owner, event, { name: 'Allday', start: '2026-12-15' })
    await made(owner, event, { name: 'Morning', start: '2026-12-15T08:00:00+01:00' })
    await made(owner, event, { name: 'Before', start: '2026-12-14T23:00:00+01:00' })
    await made(owner, event, { name: 'Later', start: '2027-01-02' })
    await made(owner, event, { name: 'Never' })
    expect(await titles(owner, event, { sort: [{ field: 'start' }] })).toBe('Before Allday Morning Evening Later Never')
    expect(await titles(owner, event, { sort: [{ field: 'start', down: true }] })).toBe(
      'Later Evening Morning Allday Before Never',
    )
    const on = (value: unknown, is = 'on') => ({
      conditions: [{ field: 'start', is, value } as never],
      sort: [{ field: 'start' }],
    })
    expect(await titles(owner, event, on('2026-12-15'))).toBe('Allday Morning Evening')
    expect(await titles(owner, event, on('2026-12-15', 'after'))).toBe('Later')
    const query = encodeURIComponent(JSON.stringify({ ...emptyShape, group: { field: 'start' } }))
    const grouped = (await owner.ask('GET', `/entries?type=${event.id}&shape=${query}`)).json.items as {
      group: string | null
      title: string
    }[]
    expect(grouped.map(each => `${each.group} ${each.title}`).sort()).toEqual([
      '2026-12 Allday',
      '2026-12 Before',
      '2026-12 Evening',
      '2026-12 Morning',
      '2027-01 Later',
      'null Never',
    ])
  })

  test('is on the calendar on its day, without a zone, when it or its end is a day alone', async () => {
    const { owner, event } = await setUp(db())
    await made(owner, event, { name: 'Allday', start: '2026-12-15' })
    await made(owner, event, { name: 'Fair', start: tokyo('2026-12-16T10:00:00+09:00'), end: '2026-12-18' })
    await made(owner, event, {
      name: 'Talk',
      start: tokyo('2026-12-17T10:00:00+09:00'),
      end: tokyo('2026-12-17T11:00:00+09:00'),
    })
    expect(await calendar(owner, '2026-12-15', '2026-12-31')).toEqual([
      ['Allday', '2026-12-15', '', ''],
      ['Fair', '2026-12-16', '2026-12-18', ''],
      ['Talk', '2026-12-17T01:00:00.000Z', '2026-12-17T02:00:00.000Z', 'Asia/Tokyo'],
    ])
    // A day alone isn't looked for on the days to spare that a time has.
    expect((await calendar(owner, '2026-12-16', '2026-12-16')).map(each => each[0])).toEqual(['Fair', 'Talk'])
    expect(await calendar(owner, '2026-12-13', '2026-12-14')).toEqual([])
  })

  test('refuses an end before its start, by the moment or by the day', async () => {
    const { owner, event } = await setUp(db())
    const refused = async (values: object) => (await add(owner, event, { name: 'X', ...values })).codes
    expect(await refused({ start: '2026-12-15T14:00:00+01:00', end: '2026-12-15T13:00:00+01:00' })).toEqual([
      'before_start values.end',
    ])
    expect(await refused({ start: '2026-12-15', end: '2026-12-14T23:00:00+01:00' })).toEqual([
      'before_start values.end',
    ])
    // A day alone lasts all of that day, and an end at the same time is fine.
    for (const fine of [
      { start: '2026-12-15T14:00:00+01:00', end: '2026-12-15' },
      { start: '2026-12-15', end: '2026-12-15T00:30:00+01:00' },
      { start: '2026-12-15T14:00:00+01:00', end: '2026-12-15T14:00:00+01:00' },
      // 9:00 in Tokyo is 1:00 in Paris, after midnight there.
      { start: '2026-12-15T00:00:00+01:00', end: '2026-12-15T09:00:00+09:00' },
    ])
      expect(await refused(fine)).toEqual([])

    const party = await made(owner, event, { name: 'Party', start: '2026-12-15', end: '2026-12-16' })
    const moved = (values: object) => owner.ask('PATCH', `/entries/${party.id}`, { marker: party.marker, values })
    // Moving only the start past the end is about the start.
    expect((await moved({ start: '2026-12-17' })).codes).toEqual(['before_start values.start'])
    expect((await moved({ end: '2026-12-14' })).codes).toEqual(['before_start values.end'])
    expect((await moved({ start: '2026-12-17', end: '2026-12-18' })).status).toBe(200)
  })

  test('changing something else never fails because of an end that was before its start already', async () => {
    const { owner, event } = await setUp(db())
    const party = await made(owner, event, { name: 'Party', start: '2026-12-15', end: '2026-12-16' })
    // Once the type pairs them the other way round, the entry has an end before its start.
    const swapped = await owner.ask('PATCH', `/types/${event.id}`, {
      marker: event.marker,
      dates: [{ field: 'end', end: 'start' }],
    })
    expect(swapped.codes).toEqual([])
    const renamed = await owner.ask('PATCH', `/entries/${party.id}`, {
      marker: party.marker,
      values: { name: 'Feast' },
    })
    expect(renamed.status).toBe(200)
  })
})
