// The calendar: which dates of a type are on it, and what falls on some days, for whoever asks.

import { expect, test } from 'vitest'
import { addDays, type CalendarItem } from '../../src/shared/calendar.ts'
import { today } from '../../src/shared/sending.ts'
import type { EntryType } from '../../src/shared/types.ts'
import { type Browser, setUpInstall } from './browser.ts'
import { setUp as setUpChannels } from './channels-tools.ts'
import { onBothEngines } from './engines.ts'
import { makeType } from './history-tools.ts'
import { viewerWith } from './sends-tools.ts'

const name = { name: 'Name', kind: 'text', title: true }
const idOf = (type: EntryType, label: string) => type.fields.find(each => each.name === label)!.id

async function setUp(db: Parameters<typeof setUpInstall>[0]) {
  const install = await setUpInstall(db)
  const { owner } = install
  const person = await makeType(owner, {
    ...{ name: 'Person', plural: 'People', calendar: true },
    fields: [name, { name: 'Birthday', kind: 'date' }],
    dates: [{ field: 'Birthday', yearly: true }],
  })
  const event = await makeType(owner, {
    ...{ name: 'Event', plural: 'Events', calendar: true },
    fields: [name, { name: 'Starts', kind: 'date' }, { name: 'Ends', kind: 'date' }, { name: 'Venue', kind: 'text' }],
    dates: [{ field: 'Starts', end: 'Ends', place: 'Venue' }],
  })
  const meeting = await makeType(owner, {
    ...{ name: 'Meeting', plural: 'Meetings', calendar: true },
    fields: [name, { name: 'At', kind: 'date_time' }],
    dates: [{ field: 'At' }],
  })
  const vault = await makeType(owner, {
    ...{ name: 'Vault', plural: 'Vaults', private: true, calendar: true },
    fields: [name, { name: 'Opens', kind: 'date' }],
    dates: [{ field: 'Opens' }],
  })
  const make = async (type: EntryType, values: object) => {
    const { status, json, codes } = await owner.ask('POST', '/entries', { type: type.id, values })
    if (status !== 201) throw new Error(`Not added: ${status} ${codes}`)
    return json as { id: string; marker: string }
  }
  return { ...install, person, event, meeting, vault, make }
}

const calendar = async (who: Browser, from: string, to: string) => {
  const { status, json, codes } = await who.ask('GET', `/calendar?from=${from}&to=${to}`)
  if (status !== 200) throw new Error(`No calendar: ${status} ${codes}`)
  return json.items as CalendarItem[]
}
/** What is on it, in short. */
const said = (items: CalendarItem[]) =>
  items.map(each =>
    each.kind === 'date'
      ? [each.title, each.start, ...(each.end ? [each.end] : []), ...(each.place ? [each.place] : [])]
      : [each.title, each.kind],
  )

onBothEngines('the calendar', db => {
  test('a type names its dates by ID, key or name, and keeps them by ID', async () => {
    const { event, person, owner } = await setUp(db())
    expect(event.dates).toEqual([
      { field: idOf(event, 'Starts'), end: idOf(event, 'Ends'), place: idOf(event, 'Venue'), yearly: false },
    ])
    expect(person).toMatchObject({ calendar: true, dates: [{ field: idOf(person, 'Birthday'), yearly: true }] })
    const changed = await owner.ask('PATCH', `/types/${event.id}`, {
      marker: event.marker,
      dates: [{ field: 'starts', yearly: true }],
    })
    expect(changed.json.dates).toEqual([{ field: idOf(event, 'Starts'), yearly: true }])
  })

  test('refuses dates that are not dates, ends of another kind, and places that are not short text', async () => {
    const { owner } = await setUp(db())
    const fields = [
      name,
      { name: 'Day', kind: 'date' },
      { name: 'At', kind: 'date_time' },
      { name: 'Long', kind: 'long_text' },
    ]
    const tries: [object, string][] = [
      [{ field: 'Name' }, 'dates.0.field'],
      [{ field: 'Nothing' }, 'dates.0.field'],
      [{ field: 'Day', end: 'At' }, 'dates.0.end'],
      [{ field: 'Day', end: 'Day' }, 'dates.0.end'],
      [{ field: 'Day', place: 'Long' }, 'dates.0.place'],
    ]
    for (const [date, where] of tries) {
      const { status, json } = await owner.ask('POST', '/types', {
        ...{ name: 'Odd', plural: 'Odds', icon: 'star', color: 'blue', private: false, calendar: true },
        fields,
        dates: [date],
      })
      expect([date, status, json.errors.map((each: { field: string }) => each.field)]).toEqual([date, 400, [where]])
    }
    const twice = await owner.ask('POST', '/types', {
      ...{ name: 'Odd', plural: 'Odds', icon: 'star', color: 'blue', private: false },
      fields,
      dates: [{ field: 'Day' }, { field: 'day', yearly: true }],
    })
    expect(twice.codes).toEqual(['invalid_value dates.1.field'])
  })

  test('a birthday comes every year from its own, and 29 February on 28 February when there is none', async () => {
    const { owner, person, make } = await setUp(db())
    await make(person, { name: 'Ada', birthday: '1990-05-14' })
    await make(person, { name: 'Leap', birthday: '2000-02-29' })
    await make(person, { name: 'Nobody' })
    expect(said(await calendar(owner, '2026-05-01', '2026-05-31'))).toEqual([['Ada', '2026-05-14']])
    expect(said(await calendar(owner, '1989-05-01', '1989-05-31'))).toEqual([])
    expect(said(await calendar(owner, '2027-02-01', '2027-02-28'))).toEqual([['Leap', '2027-02-28']])
    expect(said(await calendar(owner, '2028-02-01', '2028-02-29'))).toEqual([['Leap', '2028-02-29']])
    expect((await calendar(owner, '2026-05-01', '2026-05-31'))[0]).toMatchObject({ kind: 'date', yearly: true })
  })

  test('an event of three days is there on each of them, with its place', async () => {
    const { owner, event, make } = await setUp(db())
    await make(event, { name: 'Fair', starts: '2026-11-30', ends: '2026-12-02', venue: 'Harbour' })
    await make(event, { name: 'Talk', starts: '2026-12-10' })
    expect(said(await calendar(owner, '2026-12-01', '2026-12-31'))).toEqual([
      ['Fair', '2026-11-30', '2026-12-02', 'Harbour'],
      ['Talk', '2026-12-10'],
    ])
    expect(said(await calendar(owner, '2026-12-03', '2026-12-31'))).toEqual([['Talk', '2026-12-10']])
    expect(said(await calendar(owner, '2026-11-01', '2026-11-29'))).toEqual([])

    // While its place or its end is removed, it is still there, on the day it starts, and the type keeps both.
    const hide = async (names: string[]) => {
      const now = (await owner.ask('GET', `/types/${event.id}`)).json
      const fields = now.fields.map((each: { name: string }) => ({ ...each, hidden: names.includes(each.name) }))
      const { status, json } = await owner.ask('PATCH', `/types/${event.id}`, { marker: now.marker, fields })
      expect(status).toBe(200)
      return json.dates
    }
    expect(await hide(['Venue'])).toEqual(event.dates)
    expect(said(await calendar(owner, '2026-12-01', '2026-12-31'))[0]).toEqual(['Fair', '2026-11-30', '2026-12-02'])
    expect(await hide(['Venue', 'Ends'])).toEqual(event.dates)
    expect(said(await calendar(owner, '2026-11-30', '2026-12-31'))[0]).toEqual(['Fair', '2026-11-30'])
    expect(await hide([])).toEqual(event.dates)
    expect(said(await calendar(owner, '2026-11-30', '2026-12-31'))[0]).toEqual([
      'Fair',
      '2026-11-30',
      '2026-12-02',
      'Harbour',
    ])
  })

  test('something every year with an end is there while it goes on, also across the end of a year', async () => {
    const { owner, make } = await setUp(db())
    const season = await makeType(owner, {
      ...{ name: 'Season', plural: 'Seasons', calendar: true },
      fields: [name, { name: 'From', kind: 'date' }, { name: 'To', kind: 'date' }],
      dates: [{ field: 'From', end: 'To', yearly: true }],
    })
    await make(season, { name: 'Holidays', from: '2020-12-20', to: '2021-01-06' })
    await make(season, { name: 'Summer', from: '2020-06-01', to: '2020-08-31' })
    await make(season, { name: 'Ages', from: '2020-03-01', to: '2023-03-01' })
    // Three years long, so the times that started in each of the last three years are all still going.
    expect(said(await calendar(owner, '2027-01-03', '2027-01-31'))).toEqual([
      ['Ages', '2024-03-01', '2027-03-01'],
      ['Ages', '2025-03-01', '2028-02-29'],
      ['Ages', '2026-03-01', '2029-02-28'],
      ['Holidays', '2026-12-20', '2027-01-06'],
    ])
    expect(said(await calendar(owner, '2026-07-10', '2026-07-20')).map(each => each[0])).toEqual([
      'Ages',
      'Ages',
      'Ages',
      'Summer',
    ])
  })

  test('a time keeps its own zone, and comes with days to spare for other clocks', async () => {
    const { owner, meeting, make } = await setUp(db())
    await make(meeting, { name: 'Late', at: { at: '2026-12-16T08:30:00+09:00', zone: 'Asia/Tokyo' } })
    const [found] = await calendar(owner, '2026-12-15', '2026-12-15')
    expect(found).toMatchObject({ kind: 'date', start: '2026-12-15T23:30:00.000Z', zone: 'Asia/Tokyo' })
    expect(await calendar(owner, '2026-12-19', '2026-12-31')).toEqual([])
  })

  test('shows only what someone can see, and nothing of a type with the calendar off', async () => {
    const { owner, add, person, vault, make } = await setUp(db())
    const viewer = await add('Vi', viewerWith([]))
    await make(person, { name: 'Ada', birthday: '1990-05-14' })
    await make(vault, { name: 'Gold', opens: '2026-05-20' })
    const gone = await make(person, { name: 'Gone', birthday: '1990-05-15' })
    expect((await owner.ask('DELETE', `/entries/${gone.id}`)).status).toBe(204)
    expect(said(await calendar(owner, '2026-05-01', '2026-05-31'))).toEqual([
      ['Ada', '2026-05-14'],
      ['Gold', '2026-05-20'],
    ])
    expect(said(await calendar(viewer, '2026-05-01', '2026-05-31'))).toEqual([['Ada', '2026-05-14']])
    // Turned off, it keeps its dates for when it comes back.
    const off = await owner.ask('PATCH', `/types/${person.id}`, { marker: person.marker, calendar: false })
    expect(off.json.dates).toEqual(person.dates)
    expect(said(await calendar(viewer, '2026-05-01', '2026-05-31'))).toEqual([])
    // A removed field takes its date off the calendar, and brings it back when it comes back itself.
    const hiding = (type: { fields: { name: string }[] }, hidden: boolean) =>
      type.fields.map(each => ({ ...each, hidden: hidden && each.name === 'Birthday' }))
    const back = await owner.ask('PATCH', `/types/${person.id}`, {
      marker: off.json.marker,
      calendar: true,
      fields: hiding(off.json, true),
    })
    expect([back.status, back.json.dates]).toEqual([200, person.dates])
    // Someone who may not change types doesn't learn from them that a removed field is there.
    expect((await viewer.ask('GET', `/types/${person.id}`)).json.dates).toEqual([])
    expect(said(await calendar(owner, '2026-05-01', '2026-05-31'))).toEqual([['Gold', '2026-05-20']])
    const shown = await owner.ask('PATCH', `/types/${person.id}`, {
      marker: back.json.marker,
      fields: hiding(back.json, false),
    })
    expect(shown.status).toBe(200)
    expect(said(await calendar(viewer, '2026-05-01', '2026-05-31'))).toEqual([['Ada', '2026-05-14']])
  })

  test('refuses more than about two months at once, and days in the wrong order', async () => {
    const { owner } = await setUp(db())
    for (const [from, to] of [
      ['2026-01-01', '2026-03-04'],
      ['2026-02-01', '2026-01-01'],
      ['2026-02-30', '2026-03-01'],
    ]) {
      const { status, codes } = await owner.ask('GET', `/calendar?from=${from}&to=${to}`)
      expect([from, to, status, codes]).toEqual([from, to, 400, ['invalid_value to']])
    }
    expect((await owner.ask('GET', '/calendar?from=2026-01-01&to=2026-03-03')).status).toBe(200)
  })

  test('has what is planned and what was sent, for types that send, in the languages and channels of the grid', async () => {
    const { owner, add, blog, social, type, make, plan } = await setUpChannels(db())
    const day = today((await owner.ask('GET', '/brand')).json.timeZone)
    const post = await make({ name: 'Tide' })
    const expectOk = async (answer: Promise<{ status: number; codes: string[] }>) =>
      expect((await answer).status).toBe(200)
    await expectOk(plan(owner, post.id, 'en', blog.id, { planned: addDays(day, 3) }))
    await expectOk(plan(owner, post.id, 'fr', blog.id, { planned: addDays(day, -2) }))
    await expectOk(plan(owner, post.id, 'en', social.id, { planned: addDays(day, 4), hold: true }))
    const sent = await owner.ask('POST', `/entries/${post.id}/releases/fr/${social.id}/sends`, {
      marker: 0,
      at: `${addDays(day, -5)}T10:00:00Z`,
      anyway: true,
    })
    expect(sent.status).toBe(201)
    const items = await calendar(owner, addDays(day, -20), addDays(day, 20))
    expect(
      items.map(each =>
        each.kind === 'planned'
          ? [each.kind, each.language, each.channel, each.day, each.due ?? false, each.hold ?? false]
          : each.kind === 'sent'
            ? [each.kind, each.language, each.channel, each.at]
            : [each.kind],
      ),
    ).toEqual([
      ['sent', 'fr', social.id, `${addDays(day, -5)}T10:00:00.000Z`],
      ['planned', 'fr', blog.id, addDays(day, -2), true, false],
      ['planned', 'en', blog.id, addDays(day, 3), false, false],
      ['planned', 'en', social.id, addDays(day, 4), false, true],
    ])
    expect(items.every(each => each.entry === post.id && each.type === type.id && each.title === 'Tide')).toBe(true)

    // Not French once the place writes only in English, and nothing on a channel that was removed.
    expect((await owner.ask('PUT', '/languages', { languages: ['en'], language: 'en' })).status).toBe(200)
    const channels = (await owner.ask('GET', '/channels')).json.items as { id: string; marker: number }[]
    const blogNow = channels.find(each => each.id === blog.id)!
    expect((await owner.ask('PATCH', `/channels/${blog.id}`, { marker: blogNow.marker, removed: true })).status).toBe(
      200,
    )
    const left = await calendar(owner, addDays(day, -20), addDays(day, 20))
    expect(left.map(each => (each.kind === 'date' ? [] : [each.kind, each.channel]))).toEqual([['planned', social.id]])
    // Someone who can't see the type sees none of it.
    const outsider = await add('Out', { role: 'viewer', usual: 'none', permissions: [], types: {} })
    expect(await calendar(outsider, addDays(day, -20), addDays(day, 20))).toEqual([])
  })

  test('says what is still to send: what is due first, then the rest by when, and not what went out', async () => {
    const { owner, add, blog, social, make, plan } = await setUpChannels(db())
    const day = today((await owner.ask('GET', '/brand')).json.timeZone)
    const [tide, moon, star] = [
      await make({ name: 'Tide' }),
      await make({ name: 'Moon' }),
      await make({ name: 'Star' }),
    ]
    const planned = async (entry: string, language: string, channel: string, more: object) =>
      expect((await plan(owner, entry, language, channel, more)).status).toBe(200)
    await planned(tide.id, 'en', blog.id, { planned: addDays(day, 30) })
    await planned(tide.id, 'en', social.id, { planned: addDays(day, -1), hold: true })
    await planned(moon.id, 'en', blog.id, { planned: addDays(day, -40) })
    await planned(moon.id, 'fr', blog.id, { planned: addDays(day, 2) })
    await planned(star.id, 'en', blog.id, { planned: day })
    await planned(star.id, 'en', social.id, { planned: addDays(day, -3) })
    const sent = await owner.ask('POST', `/entries/${star.id}/releases/en/${social.id}/sends`, {
      // Planning it changed it once.
      marker: 1,
      anyway: true,
    })
    expect(sent.status).toBe(201)

    const toSend = async (who = owner, limit = 8) => {
      const { status, json } = await who.ask('GET', `/to-send?limit=${limit}`)
      expect(status).toBe(200)
      return json as { items: CalendarItem[]; more: number }
    }
    const said = ({ items, more }: { items: CalendarItem[]; more: number }) => [
      ...items.map(each => (each.kind === 'planned' ? `${each.title} ${each.language} ${each.day}` : each.kind)),
      more,
    ]
    expect(said(await toSend())).toEqual([
      `Moon en ${addDays(day, -40)}`,
      `Star en ${day}`,
      `Tide en ${addDays(day, -1)}`,
      `Moon fr ${addDays(day, 2)}`,
      `Tide en ${addDays(day, 30)}`,
      0,
    ])
    expect(said(await toSend(owner, 2))).toEqual([`Moon en ${addDays(day, -40)}`, `Star en ${day}`, 3])

    // Nothing that is in the trash, and nothing for someone who can't see the type.
    expect((await owner.ask('DELETE', `/entries/${moon.id}`)).status).toBe(204)
    expect(said(await toSend()).slice(0, 1)).toEqual([`Star en ${day}`])
    const outsider = await add('Out', { role: 'viewer', usual: 'none', permissions: [], types: {} })
    expect(await toSend(outsider)).toEqual({ items: [], more: 0 })
  })

  test('names what goes out in a language by its name there, when it has one', async () => {
    const { owner, blog, social, make, plan } = await setUpChannels(db())
    const day = today((await owner.ask('GET', '/brand')).json.timeZone)
    const own = await makeType(owner, {
      ...{ name: 'Story', plural: 'Stories', languages: true, sending: true },
      channels: [{ id: blog.id }, { id: social.id }],
      fields: [{ name: 'Name', kind: 'text', title: true, perLanguage: true }],
    })
    const [tide, moon] = [await make({ name: 'Tide' }, own), await make({ name: 'Moon' }, own)]
    const french = await owner.ask('GET', `/entries/${tide.id}?language=fr`)
    const named = await owner.ask('PATCH', `/entries/${tide.id}?language=fr`, {
      marker: french.json.marker,
      values: { name: 'Marée' },
    })
    expect(named.status).toBe(200)
    for (const [entry, language] of [
      [tide.id, 'en'],
      [tide.id, 'fr'],
      [moon.id, 'fr'],
    ] as const)
      expect((await plan(owner, entry, language, blog.id, { planned: addDays(day, 1) })).status).toBe(200)
    const sent = await owner.ask('POST', `/entries/${tide.id}/releases/fr/${social.id}/sends`, {
      marker: 0,
      at: `${addDays(day, -1)}T10:00:00Z`,
      anyway: true,
    })
    expect(sent.status).toBe(201)

    const said = (items: CalendarItem[]) =>
      items.flatMap(each => (each.kind === 'date' ? [] : [`${each.kind} ${each.language} ${each.title}`])).toSorted()
    // Moon has no French name yet, so it keeps its first one.
    const planned = ['planned en Tide', 'planned fr Marée', 'planned fr Moon']
    const toSend = await owner.ask('GET', '/to-send?limit=10')
    expect(said(toSend.json.items)).toEqual(planned)
    expect(said(await calendar(owner, addDays(day, -3), addDays(day, 3)))).toEqual(
      [...planned, 'sent fr Marée'].toSorted(),
    )
  })
})
