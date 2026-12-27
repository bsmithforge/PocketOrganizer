// New entries of a zip come in 500 at a time, in the same queries for each 500, and Undo takes them out the same way.
// What each batch writes is what one save writes: the words searched, the links both ways, the files used, the first
// point in the story, and the text of each language.

import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vitest'
import { connect, update } from '../../src/server/data/database.ts'
import { NodeSqliteDialect } from '../../src/server/data/sqlite.ts'
import { type Browser, setUpInstall } from './browser.ts'
import { Counting } from './counting.ts'
import { mostValuesInOneQuery, onBothEngines } from './engines.ts'
import { upload } from './file-tools.ts'
import { dropped, zipOf } from './folder-tools.ts'
import { brought, emptyInstall, exported, sent } from './import-tools.ts'

/** A made-up folder of short notes, each linking to the one before. */
const notes = (n: number) =>
  new Map(
    Array.from({ length: n }, (_, i) => [
      `note-${i}.md`,
      `# Note ${i}\n\nAbout otter${i}.${i ? ` See [the one before](note-${i - 1}.md).` : ''}\n`,
    ]),
  )

const notCounted = /^(begin|commit|rollback|savepoint|release)/i

/**
 * A place with plants, each with two notes and a height in its log, as the log's own save writes them. Each note but
 * the first links to the plant before, in its text, and one shows a picture.
 */
async function plants(place: Pick<Awaited<ReturnType<typeof setUpInstall>>, 'app' | 'owner'>, n: number) {
  const who = place.owner
  const made = await who.ask('POST', '/types', {
    ...{ name: 'Plant', plural: 'Plants', icon: 'leaf', color: 'green', private: false },
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Height', kind: 'number', unit: 'cm', running: true },
      { name: 'Text', kind: 'rich_text' },
    ],
  })
  if (made.status !== 201) throw new Error(`Not made: ${made.codes}`)
  const picture = await upload(place, who, 'leaf.txt', 'a leaf')
  const ids: string[] = []
  for (let i = 0; i < n; i++) {
    const { json } = await who.ask('POST', '/entries', { type: made.json.id, values: { name: `Fern ${i}` } })
    const say = async (body: object) => {
      const { status, codes } = await who.ask('POST', `/entries/${json.id}/log`, body)
      if (status !== 201) throw new Error(`Not said: ${status} ${codes}`)
    }
    await say({ text: `Repotted fern${i}`, at: `2026-0${1 + (i % 9)}-1${i % 10}` })
    await say({ field: 'height', value: 10 + i, text: 'Measured', at: '2026-11-01T09:00:00Z' })
    await say({ field: 'height', value: 20 + i, at: '2026-11-01T09:00:00Z' })
    const before = ids.at(-1)
    const link = before ? ` Like [the one before](entry:${before}).` : ''
    const shown = i === 1 ? ` ![A leaf](file:${picture.id})` : ''
    // Notes of two entries at the same moment come in the order they are brought in, which a file can't say.
    await say({ text: `Watered.${link}${shown}`, at: `2026-12-01T08:${String(i % 60).padStart(2, '0')}:00Z` })
    ids.push(json.id)
  }
  return made.json.id as string
}

test('new entries come in, and go again with Undo, in the same queries for each batch of 500', async () => {
  const sqlite = new Counting(':memory:')
  const db = connect(new NodeSqliteDialect(sqlite))
  await update(db)
  const place = await setUpInstall(db)
  const counted = async (work: () => Promise<unknown>) => {
    sqlite.asked = []
    await work()
    return sqlite.asked.filter(each => !notCounted.test(each)).length
  }
  const bring = async (n: number) => {
    const preview = await dropped(place, place.owner, await zipOf(notes(n), `notes-${n}`))
    let done: { status: number; json: { added: number } } | undefined
    const queries = await counted(async () => {
      done = await place.owner.ask('POST', `/imports/${preview.id}`, { marker: preview.marker })
    })
    expect([done!.status, done!.json.added]).toEqual([200, n])
    const undo = await counted(() => place.owner.ask('POST', `/imports/${preview.id}/undo`))
    expect((await place.owner.ask('GET', '/types')).json.items).toEqual([])
    return { queries, undo }
  }
  const [few, one, more, two] = [await bring(100), await bring(500), await bring(600), await bring(1000)]
  expect(one).toEqual(few)
  expect(two).toEqual(more)
  console.info(JSON.stringify({ oneBatch: one, twoBatches: two }))
}, 60_000)

test('new entries with notes come in many at a time too, in the same queries for 10 as for 40', async () => {
  const counted = async (n: number) => {
    const source = await emptyInstall(connect(new NodeSqliteDialect(new DatabaseSync(':memory:'))))
    await plants(source, n)
    const zip = await exported(source.owner)
    const sqlite = new Counting(':memory:')
    const db = connect(new NodeSqliteDialect(sqlite))
    await update(db)
    const place = await setUpInstall(db)
    const preview = await sent(place, place.owner, zip)
    sqlite.asked = []
    const done = await brought(place.owner, preview)
    expect(done.added).toBe(n)
    return sqlite.asked.filter(each => !notCounted.test(each)).length
  }
  expect(await counted(40)).toBe(await counted(10))
}, 60_000)

onBothEngines('new entries many at a time', db => {
  const search = async (who: Browser, text: string) =>
    (await who.ask('GET', `/search?text=${text}`)).json.items.map((each: { title: string }) => each.title)

  test('a folder of 2,500 files is found again when it is brought into its type, a thousand at a time', async () => {
    const place = await setUpInstall(db())
    const { owner } = place
    const zip = await zipOf(notes(2500), 'notes')
    expect((await brought(owner, await dropped(place, owner, zip))).added).toBe(2500)
    const [type] = (await owner.ask('GET', '/types')).json.items
    mostValuesInOneQuery()
    const again = await dropped(place, owner, zip, type.id)
    expect([again.counts.same, again.counts.added]).toEqual([2500, 0])
    // A query that took a value for each would be refused by SQLite past about 32,000 of them.
    expect(mostValuesInOneQuery()).toBeLessThan(2500)
  }, 120_000)

  test('are written as one save writes each', async () => {
    const place = await setUpInstall(db())
    const { owner } = place
    const picture = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    )
    const files = new Map<string, Buffer | string>([
      ...notes(3),
      ['otter.png', picture],
      ['with-picture.md', '# With a picture\n\n![An otter](otter.png)\n'],
    ])
    const preview = await dropped(place, owner, await zipOf(files, 'notes'))
    const done = await owner.ask('POST', `/imports/${preview.id}`, { marker: preview.marker })
    expect([done.status, done.json.added]).toEqual([200, 4])
    const [type] = (await owner.ask('GET', '/types')).json.items
    const entries = (await owner.ask('GET', `/entries?type=${type.id}`)).json.items as { id: string; title: string }[]
    const id = (title: string) => entries.find(each => each.title === title)!.id

    expect(await search(owner, 'otter1')).toEqual(['Note 1'])
    const linkedFrom = (await owner.ask('GET', `/entries/${id('Note 0')}/linked-from`)).json.items
    expect(linkedFrom.map((each: { title: string }) => each.title)).toEqual(['Note 1'])
    const shown = (await owner.ask('GET', `/entries/${id('With a picture')}`)).json
    const [file] = shown.files as { id: string }[]
    // A file that something uses is kept, and isn't waiting to be removed.
    const kept = await db().selectFrom('files').select('remove_at').where('id', '=', file!.id).executeTakeFirst()
    expect(kept).toEqual({ remove_at: null })
    const history = (await owner.ask('GET', `/entries/${id('Note 1')}/history`)).json.items
    expect(history.map((each: { kind: string }) => each.kind)).toEqual(['added'])
    const told = await db()
      .selectFrom('activity')
      .select('subject')
      .where('action', '=', 'entry_added')
      .where('subject', 'in', [id('Note 0'), id('Note 1')])
      .execute()
    expect(told).toHaveLength(2)
  })

  test('with notes are written as the log’s own save writes each', async () => {
    const source = await setUpInstall(db())
    await plants(source, 3)
    const empty = await emptyInstall(db())
    const done = await brought(empty.owner, await sent(empty, empty.owner, await exported(source.owner)))
    expect(done.added).toBe(3)
    /** Each plant, with what its page and its log say, its links and files named as they are in that place. */
    async function each(who: Browser) {
      const [type] = (await who.ask('GET', '/types')).json.items
      const listed = (await who.ask('GET', `/entries?type=${type.id}`)).json.items as { id: string; title: string }[]
      const titles = new Map(listed.map(each => [each.id, each.title]))
      const named = (text: string) => text.replace(/entry:([0-9a-f-]{36})/g, (_, id) => `entry:${titles.get(id)}`)
      const all = []
      for (const { id, title } of listed.sort((a, b) => a.title.localeCompare(b.title))) {
        const entry = (await who.ask('GET', `/entries/${id}`)).json
        const log = (await who.ask('GET', `/entries/${id}/log`)).json.items as {
          at: string
          field?: string
          value?: unknown
          text: string
          links: string[]
          added: { by: { name: string } }
        }[]
        const history = (await who.ask('GET', `/entries/${id}/history`)).json.items
        const from = (await who.ask('GET', `/entries/${id}/linked-from`)).json.items
        all.push({
          title,
          height: entry.values.height,
          log: log.map(({ at, field, value, text, links }) => ({
            ...{
              at,
              field,
              value,
              text: named(text).replace(/file:[0-9a-f-]{36}/g, 'file:'),
              links: links.map(each => titles.get(each)),
            },
          })),
          story: history.map((item: { kind: string }) => item.kind),
          from: from.map((item: { title: string }) => item.title),
        })
      }
      return all
    }
    const [was, now] = [await each(source.owner), await each(empty.owner)]
    expect(now).toEqual(was)
    expect(now.map(plant => plant.height)).toEqual([20, 21, 22])
    // Each note says it was added, and the words of each are found.
    const told = await empty.db
      .selectFrom('activity')
      .select(eb => eb.fn.countAll<number>().as('n'))
      .where('action', '=', 'log_added')
      .executeTakeFirst()
    expect(Number(told?.n)).toBe(12)
    expect(await search(empty.owner, 'fern1')).toEqual(['Fern 1'])
  })

  test('with a folder for each language, each language has its own text', async () => {
    const place = await setUpInstall(db())
    const { owner } = place
    const files = new Map([
      ['en/otter.md', '---\ntitle: Otter\n---\n\nOtters swim in rivers.\n'],
      ['fr/otter.md', '---\ntitle: Loutre\n---\n\nLes loutres nagent dans les rivières.\n'],
    ])
    const preview = await dropped(place, owner, await zipOf(files, 'content'))
    expect(preview.counts.added).toBe(1)
    const done = await owner.ask('POST', `/imports/${preview.id}`, { marker: preview.marker, languages: true })
    expect(done.status).toBe(200)
    const [type] = (await owner.ask('GET', '/types')).json.items
    const [entry] = (await owner.ask('GET', `/entries?type=${type.id}`)).json.items
    expect((await owner.ask('GET', `/entries/${entry.id}?language=fr`)).json.title).toBe('Loutre')
    expect(await search(owner, 'loutres')).toHaveLength(1)
    const again = await dropped(place, owner, await zipOf(files, 'content'), type.id)
    expect(again.counts).toMatchObject({ same: 1, changed: 0, added: 0 })
  })
})
