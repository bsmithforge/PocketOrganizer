// New entries of a zip come in 500 at a time, in the same queries for each 500, and Undo takes them out the same way.
// What each batch writes is what one save writes: the words searched, the links both ways, the files used, the first
// point in the story, and the text of each language.

import { expect, test } from 'vitest'
import { connect, update } from '../../src/server/data/database.ts'
import { NodeSqliteDialect } from '../../src/server/data/sqlite.ts'
import { type Browser, setUpInstall } from './browser.ts'
import { Counting } from './counting.ts'
import { onBothEngines } from './engines.ts'
import { dropped, zipOf } from './folder-tools.ts'

/** A made-up folder of short notes, each linking to the one before. */
const notes = (n: number) =>
  new Map(
    Array.from({ length: n }, (_, i) => [
      `note-${i}.md`,
      `# Note ${i}\n\nAbout otter${i}.${i ? ` See [the one before](note-${i - 1}.md).` : ''}\n`,
    ]),
  )

const notCounted = /^(begin|commit|rollback|savepoint|release)/i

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

onBothEngines('new entries many at a time', db => {
  const search = async (who: Browser, text: string) =>
    (await who.ask('GET', `/search?text=${text}`)).json.items.map((each: { title: string }) => each.title)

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
