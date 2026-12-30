// The limits from the plan: 10,000 entries of one type, among 30,000.

import { monitorEventLoopDelay } from 'node:perf_hooks'
import { sql } from 'kysely'
import { expect, test } from 'vitest'
import { copiesOf } from '../../src/server/data/copies.ts'
import type { Database } from '../../src/server/data/database.ts'
import { newId } from '../../src/server/data/ids.ts'
import { listTypes } from '../../src/server/data/types.ts'
import type { ImportPreview } from '../../src/shared/imports.ts'
import { today } from '../../src/shared/sending.ts'
import { cellPart, emptyShape, type Shape } from '../../src/shared/views.ts'
import { setUpInstall } from './browser.ts'
import { makeChannel } from './channels-tools.ts'
import { mostValuesInOneQuery, onBothEngines } from './engines.ts'
import { asJson, send } from './file-tools.ts'
import { zipOf } from './folder-tools.ts'
import { brought, emptyInstall, sent, unzipped } from './import-tools.ts'

const vocabulary =
  'harbour spring garden letter wooden bright early quiet river copper window paper salt lantern'.split(' ')
const pick = <T>(list: T[], i: number) => list[(i * 7919) % list.length]!
const sentence = (i: number, words: number) =>
  Array.from({ length: words }, (_, at) => `${pick(vocabulary, i + at)}${(i * at) % 97}`).join(' ')

/**
 * Adds entries the way a save stores them, but many at once. Steady ones show the newest value of their log, as a save
 * would, so that their files can be brought in again.
 */
async function fill(
  db: Database,
  brand: string,
  user: string,
  typeId: string,
  count: number,
  targets: string[],
  { steady = false } = {},
) {
  const [type] = await listTypes(db, brand, typeId)
  const id = (key: string) => type!.fields.find(each => each.key === key)!.id
  const options = type!.fields.find(each => each.key === 'status')!.options!
  const made: string[] = []
  for (let start = 0; start < count; start += 500) {
    const rows = Array.from({ length: 500 }, (_, at) => {
      const i = start + at
      const shared = {
        [id('size')]: (i * 7919) % 1000,
        [id('day')]: `20${String(10 + (i % 17)).padStart(2, '0')}-0${1 + (i % 9)}-1${i % 10}`,
        [id('status')]: pick(options, i).id,
        [id('tags')]: [pick(vocabulary, i), pick(vocabulary, i + 3)],
        [id('place')]: sentence(i, 2),
      }
      const own = { [id('name')]: sentence(i, 4) }
      const texts = { [id('text')]: sentence(i, 150) }
      const copies = copiesOf(type!.fields, { shared, own, texts: {}, extra: [] })
      // Reading this much Markdown would take longer than everything else here.
      Object.assign(copies.words, texts)
      return { entry: newId(), shared, own, texts, i, copies }
    })
    made.push(...rows.map(each => each.entry))
    const at = new Date().toISOString()
    const same = { brand_id: brand, type_id: typeId, marker: 1 }
    const by = { created_by: user, created_at: at, changed_by: user, changed_at: at }
    await db
      .insertInto('entries')
      .values(
        rows.map(({ entry, shared, copies, i }) => ({
          ...same,
          ...by,
          id: entry,
          key: `k${i}`,
          values: JSON.stringify(shared),
          sort: JSON.stringify(copies.sort.shared),
        })),
      )
      .execute()
    await db
      .insertInto('versions')
      .values(
        rows.map(({ entry, own, copies }) => ({
          brand_id: brand,
          entry_id: entry,
          language: 'main',
          values: JSON.stringify(own),
          sort: JSON.stringify(copies.sort.own),
          marker: 1,
        })),
      )
      .execute()
    const language = 'main'
    await db
      .insertInto('texts')
      .values(
        rows.map(({ entry, texts }) => ({ entry_id: entry, language, field_id: id('text'), text: texts[id('text')]! })),
      )
      .execute()
    await db
      .insertInto('words')
      .values(
        rows.flatMap(({ entry, copies }) =>
          Object.entries(copies.words).map(([field_id, text]) => ({ entry_id: entry, language, field_id, text })),
        ),
      )
      .execute()
    // Five things in each log: two notes and three values.
    const log = rows.flatMap(({ entry, i }) =>
      Array.from({ length: 5 }, (_, at) => {
        // Never later than now, which a note brought in can't be.
        const when = new Date(Date.UTC(2010 + ((i + at) % 16), (i * at) % 12, 1 + (i % 28), 9)).toISOString()
        const text = at < 2 ? sentence(i + at, 20) : ''
        const about = { brand_id: brand, entry_id: entry, field_id: at < 2 ? null : id('size') }
        const added = { marker: 1, added_by: user, added_at: when }
        const value = at < 2 ? null : JSON.stringify(steady ? (i * 7919) % 1000 : (i * at) % 1000)
        return { id: newId(), ...about, at: when, day: null, value, text, words: text, once: null, ...added }
      }),
    )
    for (const some of [log.slice(0, 1250), log.slice(1250)])
      await db
        .insertInto('log')
        .values(some.map(each => ({ ...each, removed_by: null, removed_at: null })))
        .execute()
    // Files on most of the entries of the main type: one, two or three each. No bytes behind them.
    if (targets.length) {
      const uses = rows.flatMap(({ entry, i }) =>
        i % 5 < 3 ? Array.from({ length: 1 + (i % 3) }, (_, place) => ({ entry, place })) : [],
      )
      const files = uses.map(each => ({ ...each, file: newId() }))
      await db
        .insertInto('files')
        .values(
          files.map(({ file }, n) => ({
            id: file,
            brand_id: brand,
            name: `photo-${n}.jpg`,
            type: 'image/jpeg',
            size: 1000 + n,
            hash: `h${n}`,
            width: 4,
            height: 2,
            description: '',
            added_by: user,
            added_at: at,
            remove_at: null,
            let_go_by: null,
          })),
        )
        .execute()
      await db
        .insertInto('file_uses')
        .values(
          files.map(({ file, entry, place }) => ({
            brand_id: brand,
            entry_id: entry,
            field_id: id('photos'),
            language,
            file_id: file,
            place,
          })),
        )
        .execute()
    }
    if (targets.length)
      await db
        .insertInto('links')
        .values(
          rows.map(({ entry, i }) => ({
            brand_id: brand,
            from_id: entry,
            field_id: id('about'),
            language,
            to_id: pick(targets, i),
            place: 0,
          })),
        )
        .execute()
  }
  return made
}

/**
 * Plans, sends and "not going" for many songs, stored as planning and marking sent store them:
 * a third planned in French on the first channel, a quarter sent in English, some of them changed since, and
 * fewer on the others.
 */
async function fillCells(
  db: Database,
  brand: string,
  user: string,
  songs: string[],
  [first, second, third, fourth]: string[],
) {
  const at = new Date().toISOString()
  const start = Date.parse(`${today('Europe/Paris')}T00:00:00Z`)
  const day = (days: number) => new Date(start + days * 86_400_000).toISOString().slice(0, 10)
  const rows = songs.flatMap((entry, i) => {
    const cell = { brand_id: brand, entry_id: entry, hold: 0, text: null, marker: 1, changed_by: user, changed_at: at }
    const none = { going: 1, planned_on: null, planned_at: null, sent_times: 0, sent_last: null, sent_print: null }
    return [
      ...(i % 3 === 0
        ? [{ ...cell, ...none, language: 'fr', channel_id: first!, planned_on: day((i % 20) - 5), print: null }]
        : []),
      ...(i % 4 === 0
        ? [
            {
              ...cell,
              ...none,
              language: 'main',
              channel_id: first!,
              sent_times: 1 + (i % 3),
              sent_last: at,
              sent_print: 'a',
              print: i % 8 ? 'a' : 'b',
            },
          ]
        : []),
      ...(i % 7 === 0 ? [{ ...cell, ...none, language: 'main', channel_id: second!, going: 0, print: null }] : []),
      ...(i % 5 === 0
        ? [{ ...cell, ...none, language: 'main', channel_id: third!, planned_on: day((i % 30) - 10), print: null }]
        : []),
      ...(i % 6 === 0
        ? [
            {
              ...cell,
              ...none,
              language: 'fr',
              channel_id: fourth!,
              sent_times: 1,
              sent_last: at,
              sent_print: 'a',
              print: 'a',
            },
          ]
        : []),
    ]
  })
  for (let i = 0; i < rows.length; i += 500)
    await db
      .insertInto('releases')
      .values(rows.slice(i, i + 500))
      .execute()
}

const french = 'jardin printemps lettre cuivre fenetre papier sel lanterne riviere matin'.split(' ')
const phrase = (i: number, words: number) =>
  Array.from({ length: words }, (_, at) => `${pick(french, i + at)}${(i * at) % 89}`).join(' ')

/** Gives each of the entries a French version, stored the way `fill` stores the first language. */
async function fillFrench(db: Database, brand: string, typeId: string, entries: string[]) {
  const [type] = await listTypes(db, brand, typeId)
  const id = (key: string) => type!.fields.find(each => each.key === key)!.id
  const language = 'fr'
  for (let start = 0; start < entries.length; start += 500) {
    const rows = entries.slice(start, start + 500).map((entry, at) => {
      const i = start + at
      const own = { [id('name')]: phrase(i, 4) }
      const texts = { [id('text')]: phrase(i, 150) }
      const copies = copiesOf(type!.fields, { shared: {}, own, texts: {}, extra: [] })
      Object.assign(copies.words, texts)
      return { entry, own, texts, copies }
    })
    await db
      .insertInto('versions')
      .values(
        rows.map(({ entry, own, copies }) => ({
          brand_id: brand,
          entry_id: entry,
          language,
          values: JSON.stringify(own),
          sort: JSON.stringify(copies.sort.own),
          marker: 1,
        })),
      )
      .execute()
    await db
      .insertInto('texts')
      .values(
        rows.map(({ entry, texts }) => ({ entry_id: entry, language, field_id: id('text'), text: texts[id('text')]! })),
      )
      .execute()
    await db
      .insertInto('words')
      .values(
        rows.flatMap(({ entry, copies }) =>
          Object.entries(copies.words).map(([field_id, text]) => ({ entry_id: entry, language, field_id, text })),
        ),
      )
      .execute()
  }
}

/** GitHub's machines can be half as fast from one run to the next, so there a slow list is only a warning. */
const onGitHub = process.env.GITHUB_ACTIONS === 'true'
const farTooSlow = 3

onBothEngines('with 10,000 entries', db => {
  /** Someone who changes 100 at once waits for it, but not long. */
  const mostForHundred = 1000
  /** An export of everything is a wait, as a download is. */
  const mostForExport = 10_000

  test('lists and searches stay quick', { timeout: 240_000 }, async () => {
    const { owner } = await setUpInstall(db())
    const { id: brand } = await db().selectFrom('brands').select('id').executeTakeFirstOrThrow()
    const { id: user } = await db().selectFrom('users').select('id').executeTakeFirstOrThrow()
    const fields = [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Text', kind: 'rich_text' },
      { name: 'Size', kind: 'number', running: true },
      { name: 'Day', kind: 'date' },
      { name: 'Status', kind: 'choice', options: [{ name: 'To do' }, { name: 'Doing' }, { name: 'Done' }] },
      { name: 'Tags', kind: 'tags' },
      { name: 'Place', kind: 'text' },
      { name: 'About', kind: 'link', many: true },
      { name: 'Photos', kind: 'file', many: true },
    ]
    const look = { icon: 'music', color: 'purple', private: false, fields }
    const make = async (name: string) => (await owner.ask('POST', '/types', { name, plural: `${name}s`, ...look })).json
    const [main, other] = [await make('Song'), await make('Place')]
    const targets = await fill(db(), brand, user, other.id, 20_000, [])
    const songs = await fill(db(), brand, user, main.id, 10_000, targets.slice(0, 200))
    // Two languages: every song is also written in French, and only the French words are searched for below.
    expect((await owner.ask('PUT', '/languages', { languages: ['en', 'fr'], language: 'en' })).status).toBe(200)
    const turnedOn = await owner.ask('PATCH', `/types/${main.id}`, { marker: main.marker, languages: true })
    expect(turnedOn.status, String(turnedOn.codes)).toBe(200)
    expect(
      turnedOn.json.fields
        .filter((each: { perLanguage: boolean }) => each.perLanguage)
        .map((each: { key: string }) => each.key),
    ).toEqual(['name', 'text'])
    await fillFrench(db(), brand, main.id, songs)
    // Songs are sent to four channels, and a list shows each song's grid.
    const channels: string[] = []
    for (const name of ['Radio', 'Stream', 'Podcast', 'Newsletter'])
      channels.push((await owner.ask('POST', '/channels', { name })).json.id)
    const sends = await owner.ask('PATCH', `/types/${main.id}`, {
      marker: turnedOn.json.marker,
      sending: true,
      channels: channels.map(id => ({ id, since: null })),
    })
    expect(sends.status, String(sends.codes)).toBe(200)
    await fillCells(db(), brand, user, songs, channels)
    // Every song's day comes back each year, and each place's day is there once.
    const yearly = { calendar: true, dates: [{ field: 'day', yearly: true }] }
    const dated = await owner.ask('PATCH', `/types/${main.id}`, { marker: sends.json.marker, ...yearly })
    expect(dated.status, String(dated.codes)).toBe(200)
    const once = { calendar: true, dates: [{ field: 'day' }] }
    expect((await owner.ask('PATCH', `/types/${other.id}`, { marker: other.marker, ...once })).status).toBe(200)
    // PostgreSQL does this by itself after a while. Without it, it has to guess how much there is.
    await sql`analyze`.execute(db())

    const option = main.fields.find((each: { key: string }) => each.key === 'status').options[1].id
    const shape = (part: Partial<Shape>) =>
      `/entries?type=${main.id}&shape=${encodeURIComponent(JSON.stringify({ ...emptyShape, ...part }))}`
    const board = (part: Partial<Shape>, more = '') =>
      `/board?type=${main.id}&shape=${encodeURIComponent(JSON.stringify({ ...emptyShape, lanes: 'status', ...part }))}${more}`
    // The board holds every song, in a lane of each status, and goes on in each lane.
    const lanes = (await owner.ask('GET', board({ sort: [{ field: 'name' }] }))).json.lanes
    expect(lanes.map((each: { entries: number }) => each.entries).reduce((a: number, b: number) => a + b)).toBe(10_000)
    expect(
      lanes.slice(1).every((each: { items: unknown[]; next: string }) => each.items.length === 20 && each.next),
    ).toBe(true)
    const goesOn = `&lane=${lanes[2].value}&after=${lanes[2].next}`
    const limits: [string, string, number][] = [
      ['a board', board({}), 150],
      [
        'a board, filtered and sorted',
        board({ conditions: [{ field: 'size', is: 'above', value: 500 }], sort: [{ field: 'size', down: true }] }),
        150,
      ],
      ['a board sorted by name, in French', `${board({ sort: [{ field: 'name' }] })}&language=fr`, 150],
      ['more of one lane of a board', board({ sort: [{ field: 'name' }] }, goesOn), 150],
      ['a board searched', board({}, '&text=lantern42'), 600],
      ['plain', shape({}), 150],
      ['sorted by name', shape({ sort: [{ field: 'name' }] }), 150],
      ['sorted by a link', shape({ sort: [{ field: 'about' }] }), 150],
      [
        'filtered',
        shape({
          conditions: [
            { field: 'size', is: 'above', value: 500 },
            { field: 'status', is: 'any_of', value: [option] },
            { field: 'day', is: 'after', value: '2015-01-01' },
          ],
          sort: [{ field: 'size', down: true }],
        }),
        150,
      ],
      [
        'filtered by tags and words',
        shape({
          match: 'any',
          conditions: [
            { field: 'tags', is: 'any_of', value: ['salt'] },
            { field: 'place', is: 'contains', value: 'copper1' },
          ],
        }),
        150,
      ],
      ['filtered by a link', shape({ conditions: [{ field: 'about', is: 'any_of', value: [targets[3]] }] }), 150],
      ['filtered by having no link', shape({ conditions: [{ field: 'about', is: 'empty' }] }), 150],
      ['grouped by a choice', shape({ group: { field: 'status' }, sort: [{ field: 'name' }] }), 150],
      ['grouped by month', shape({ group: { field: 'day' } }), 150],
      ['grouped by tags', shape({ group: { field: 'tags' } }), 150],
      ['grouped by a link', shape({ group: { field: 'about' } }), 150],
      ['filtered by having a file', shape({ conditions: [{ field: 'photos', is: 'not_empty' }] }), 150],
      ['filtered by having no file', shape({ conditions: [{ field: 'photos', is: 'empty' }] }), 150],
      [
        'with a file, sorted',
        shape({ conditions: [{ field: 'photos', is: 'not_empty' }], sort: [{ field: 'size', down: true }] }),
        150,
      ],
      ['without a new note', shape({ conditions: [{ field: 'entry:noted', is: 'not_last_days', value: 365 }] }), 150],
      [
        'without a new value or a new note',
        shape({
          match: 'any',
          conditions: [
            { field: 'entry:noted', is: 'not_last_days', value: 365 },
            { field: 'log:size', is: 'not_last_days', value: 30 },
          ],
          sort: [{ field: 'log:size' }],
        }),
        150,
      ],
      ['grouped by the last value', shape({ group: { field: 'log:size' } }), 150],
      ['searched in one list', `${shape({})}&text=lantern42`, 600],
      ['searched everywhere', '/search?text=lantern42+spring', 600],
      ['listed in French, by the title', `${shape({ sort: [{ field: 'name' }] })}&language=fr`, 150],
      [
        'listed in French, not written in French',
        `${shape({ conditions: [{ field: 'entry:written', is: 'none_of', value: ['fr'] }] })}&language=fr`,
        150,
      ],
      [
        'listed in French, written in French',
        `${shape({ conditions: [{ field: 'entry:written', is: 'any_of', value: ['fr'] }] })}&language=fr`,
        150,
      ],
      ['one entry in French', `/entries/${songs[4321]}?language=fr`, 150],
      [
        'planned in French on one channel in the next days',
        `${shape({ conditions: [{ field: cellPart(channels[0]!, 'fr'), is: 'next_days', value: 7 }] })}&language=fr`,
        150,
      ],
      [
        'filtered by what a cell says',
        shape({ conditions: [{ field: cellPart(channels[0]!, 'en'), is: 'any_of', value: ['changed', 'to_do'] }] }),
        150,
      ],
      [
        'grouped by what a cell says, sorted by when another is planned',
        shape({ group: { field: cellPart(channels[0]!, 'en') }, sort: [{ field: cellPart(channels[0]!, 'fr') }] }),
        150,
      ],
      ['a month of the calendar', '/calendar?from=2027-03-01&to=2027-03-31', 150],
      ['a month of the calendar long ago', '/calendar?from=2020-03-01&to=2020-04-11', 150],
      ['what is to send', '/to-send', 150],
      ['searched in French everywhere', '/search?text=lanterne42', 600],
      ['searched for nothing that is there', '/search?text=elephant', 600],
    ]
    // The files are really there, and a list shows them.
    const withFiles = (await owner.ask('GET', shape({ conditions: [{ field: 'photos', is: 'not_empty' }] }))).json
    expect(withFiles.items.length).toBeGreaterThan(0)
    for (const item of withFiles.items) expect(item.values.photos?.length).toBeGreaterThan(0)
    const without = (await owner.ask('GET', shape({ conditions: [{ field: 'photos', is: 'empty' }] }))).json
    expect(without.items.length).toBeGreaterThan(0)

    // The cells are really there: some songs are planned this week, and a list has each song's grid.
    const planned = shape({ conditions: [{ field: cellPart(channels[0]!, 'fr'), is: 'next_days', value: 7 }] })
    const soon = (await owner.ask('GET', `${planned}&language=fr`)).json
    expect(soon.items.length).toBeGreaterThan(0)
    expect(soon.items[0].grid.releases.length).toBeGreaterThan(0)

    // The French is really there: one entry reads in French, and the search finds songs by a French word.
    const inFrench = (await owner.ask('GET', `/entries/${songs[4321]}?language=fr`)).json
    expect(inFrench).toMatchObject({ language: 'fr', title: phrase(4321, 4) })
    // The first language is shown, so only the finds say it is French: six words of the French text, and the song is there.
    const six = phrase(4321, 150).split(' ').slice(100, 106).join(' ')
    const byTitle = (await owner.ask('GET', `/search?text=${encodeURIComponent(six)}`)).json
    expect(byTitle.items.map((each: { id: string }) => each.id)).toContain(songs[4321])
    expect((await owner.ask('GET', '/search?text=lanterne42')).json.items.length).toBeGreaterThan(0)

    // The calendar is full: more songs than one request gives, and places on the days they happened.
    const march = (await owner.ask('GET', '/calendar?from=2027-03-01&to=2027-03-31')).json
    expect([march.items.length, march.until]).toEqual([expect.any(Number), expect.any(String)])
    const longAgo = (await owner.ask('GET', '/calendar?from=2020-03-01&to=2020-04-11')).json.items
    expect(longAgo.some((each: { type: string }) => each.type === other.id)).toBe(true)
    expect((await owner.ask('GET', '/to-send')).json.items.length).toBeGreaterThan(0)

    const slow: string[] = []
    const warnings: string[] = []
    const measured: string[] = []
    for (const [name, path, limit] of limits) {
      const times: number[] = []
      for (let i = 0; i < 4; i++) {
        const start = performance.now()
        expect((await owner.ask('GET', path)).status, name).toBe(200)
        times.push(performance.now() - start)
      }
      // The quickest says the most about the code, because other work only ever adds to it.
      const best = Math.round(Math.min(...times))
      measured.push(`${best} ms ${name}`)
      const isWarning = onGitHub && best <= limit * farTooSlow
      if (best > limit) (isWarning ? warnings : slow).push(`${name} took ${best} ms, and the limit is ${limit}`)
    }
    // Changing 100 at once, each saved on its own as if alone: twice, with what each list says then.
    const statuses = main.fields.find((each: { key: string }) => each.key === 'status').options
    const times: number[] = []
    for (const status of statuses.slice(1, 3)) {
      const { items } = (await owner.ask('GET', `${shape({})}&limit=100`)).json
      const entries = items.map(({ id, marker }: { id: string; marker: string }) => ({ id, marker }))
      const start = performance.now()
      const answer = await owner.ask('POST', '/several/change', { entries, values: { status: status.id } })
      times.push(performance.now() - start)
      expect(answer.json.done).toHaveLength(100)
    }
    const best = Math.round(Math.min(...times))
    measured.push(`${best} ms changing 100 entries`)
    if (best > mostForHundred) slow.push(`changing 100 entries took ${best} ms, and the limit is ${mostForHundred}`)

    // Every song in both languages as a zip, and the longest that anyone else would have waited meanwhile.
    const paused = monitorEventLoopDelay({ resolution: 10 })
    paused.enable()
    const start = performance.now()
    const exported = await owner.ask('GET', `/export?type=${main.id}`)
    const took = Math.round(performance.now() - start)
    paused.disable()
    expect(exported.status).toBe(200)
    const size = (exported.bytes.length / 1024 / 1024).toFixed(1)
    const longest = Math.round(paused.max / 1e6)
    measured.push(`${took} ms exporting 10,000 entries in two languages, ${size} MB, pausing up to ${longest} ms`)
    if (took > mostForExport)
      (onGitHub && took <= mostForExport * farTooSlow ? warnings : slow).push(
        `exporting took ${took} ms, and the limit is ${mostForExport}`,
      )
    if (process.env.SHOW_SPEED) console.info(measured.join('\n'))
    // GitHub shows these beside the run. Each has to start its own line, so the first one can't follow a color code.
    if (warnings.length) console.info(['', ...warnings.map(each => `::warning title=Slow::${each}`)].join('\n'))
    expect(slow).toEqual([])
  })

  /** Bringing in is a wait, as an export is, but in one save, so everyone else waits too. */
  const mostForPreview = 10_000
  const mostForBringing = 30_000

  test('bringing in 10,000 entries with notes stays quick', { timeout: 600_000 }, async () => {
    const { owner } = await setUpInstall(db())
    const { id: brand } = await db().selectFrom('brands').select('id').executeTakeFirstOrThrow()
    const { id: user } = await db().selectFrom('users').select('id').executeTakeFirstOrThrow()
    const fields = [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Text', kind: 'rich_text' },
      { name: 'Size', kind: 'number', running: true },
      { name: 'Day', kind: 'date' },
      { name: 'Status', kind: 'choice', options: [{ name: 'To do' }, { name: 'Doing' }, { name: 'Done' }] },
      { name: 'Tags', kind: 'tags' },
      { name: 'Place', kind: 'text' },
    ]
    const look = { icon: 'music', color: 'purple', private: false, fields }
    const song = (await owner.ask('POST', '/types', { name: 'Song', plural: 'Songs', ...look })).json
    await fill(db(), brand, user, song.id, 10_000, [], { steady: true })
    const zip = Buffer.from((await owner.ask('GET', `/export?type=${song.id}`)).bytes)

    const empty = await emptyInstall(db())
    // A test install takes less at once than a real one does, which this export is more than.
    Object.assign(empty.tools, { mostUpload: 25 * 1024 * 1024, mostImport: 500 * 1024 * 1024 })
    const timed = async <T>(work: () => Promise<T>) => {
      const paused = monitorEventLoopDelay({ resolution: 10 })
      paused.enable()
      const start = performance.now()
      const done = await work()
      paused.disable()
      return { done, took: Math.round(performance.now() - start), longest: Math.round(paused.max / 1e6) }
    }
    const listed = (await unzipped(zip)).get('.pocketorganizer/export.json')!.length
    const read = await timed(() => sent(empty, empty.owner, zip))
    expect(read.done.counts.added).toBe(10_000)
    const bringing = await timed(() => brought(empty.owner, read.done))
    expect(bringing.done.added).toBe(10_000)
    const notes = await empty.db
      .selectFrom('log')
      .select(eb => eb.fn.countAll<number>().as('n'))
      .executeTakeFirst()
    expect(Number(notes?.n)).toBe(50_000)
    const undoing = await timed(() => empty.owner.ask('POST', `/imports/${read.done.id}/undo`))
    expect(undoing.done.status).toBe(204)

    const measured = [
      `${read.took} ms reading 10,000 entries with five notes and values each, pausing up to ${read.longest} ms`,
      `${bringing.took} ms bringing them in, pausing up to ${bringing.longest} ms`,
      `${undoing.took} ms undoing it`,
      `${(zip.length / 1024 / 1024).toFixed(1)} MB zipped, of which the list of its files is ${(listed / 1024 / 1024).toFixed(1)} MB`,
    ]
    if (process.env.SHOW_SPEED) console.info(measured.join('\n'))
    const over = (
      [
        ['reading', read.took, mostForPreview],
        ['bringing in', bringing.took, mostForBringing],
      ] as const
    ).filter(([, took, limit]) => took > limit)
    const said = (list: typeof over) =>
      list.map(([what, took, limit]) => `${what} took ${took} ms, and the limit is ${limit}`)
    if (onGitHub && over.length)
      console.info(['', ...said(over).map(each => `::warning title=Slow::${each}`)].join('\n'))
    expect(said(over.filter(([, took, limit]) => !onGitHub || took > limit * farTooSlow))).toEqual([])
  })

  test('bringing in a folder of 10,000 posts that were sent before stays quick', { timeout: 600_000 }, async () => {
    const place = await setUpInstall(db())
    const { owner } = place
    const site = await makeChannel(owner, { name: 'Site' })
    const fields = [
      { name: 'Title', kind: 'text', title: true },
      { name: 'Date', kind: 'date' },
      { name: 'Text', kind: 'rich_text' },
    ]
    const look = { icon: 'star', color: 'blue', private: false, sending: true, channels: [{ id: site.id }] }
    const post = (await owner.ask('POST', '/types', { name: 'Post', plural: 'Posts', ...look, fields })).json
    // As a blog keeps them: the day each went out is in its file's name.
    const files = new Map<string, string>()
    for (let i = 0; i < 10_000; i++) {
      const day = new Date(Date.UTC(2016, 0, 1) + i * 8 * 60 * 60 * 1000).toISOString().slice(0, 10)
      files.set(`${day}-post-${i}.md`, `---\ntitle: ${sentence(i, 4)}\n---\n\n${sentence(i + 1, 40)}\n`)
    }
    const zip = await zipOf(files, '_posts')
    mostValuesInOneQuery()
    const start = performance.now()
    const answer = await send(place, owner, 'POST', `/imports?into=${post.id}`, new Uint8Array(zip))
    const preview = (await asJson(answer)) as ImportPreview
    const reading = Math.round(performance.now() - start)
    expect([answer.status, preview.counts.added, preview.types[0]!.past]).toEqual([
      201,
      10_000,
      [{ id: site.id, name: 'Site' }],
    ])
    const past = { [preview.types[0]!.key]: { [site.id]: 'sent' } }
    const started = performance.now()
    expect((await brought(owner, preview, { past })).added).toBe(10_000)
    const bringing = Math.round(performance.now() - started)
    // A query that took a value for each would be refused by SQLite past about 32,000 of them.
    expect(mostValuesInOneQuery()).toBeLessThan(10_000)
    const sends = await db()
      .selectFrom('sends')
      .select(eb => eb.fn.countAll<number>().as('n'))
      .executeTakeFirst()
    expect(Number(sends?.n)).toBe(10_000)
    if (process.env.SHOW_SPEED)
      console.info(`${reading} ms reading a folder of 10,000 posts\n${bringing} ms bringing them in as sent`)
    const over = (
      [
        ['reading', reading, mostForPreview],
        ['bringing in', bringing, mostForBringing],
      ] as const
    ).filter(([, took, limit]) => took > limit)
    const said = (list: typeof over) =>
      list.map(([what, took, limit]) => `${what} a folder took ${took} ms, and the limit is ${limit}`)
    if (onGitHub && over.length)
      console.info(['', ...said(over).map(each => `::warning title=Slow::${each}`)].join('\n'))
    expect(said(over.filter(([, took, limit]) => !onGitHub || took > limit * farTooSlow))).toEqual([])
  })
})
