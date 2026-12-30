// A folder brought into a type that sends: its files never say where their entries went, so whoever may send says it
// once for each channel, and only for the entries that are new.

import { join } from 'node:path'
import { expect, test } from 'vitest'
import type { ImportPreview } from '../../src/shared/imports.ts'
import type { Grid } from '../../src/shared/sending.ts'
import { setUpInstall } from './browser.ts'
import { changeType, makeChannel } from './channels-tools.ts'
import { onBothEngines } from './engines.ts'
import { dropped, filesIn, samples, zipOf } from './folder-tools.ts'
import { makeType } from './history-tools.ts'
import { editorWith } from './sends-tools.ts'

const blog = () => zipOf(filesIn(join(samples, 'blog-minima', 'files', '_posts')), '_posts')

/** Leaves out each name at the top that the type lacks, such as layout and author. */
const leaving = ({ types: [type] }: ImportPreview) => ({
  unknown: { [type!.key]: Object.fromEntries(type!.unknown.map(each => [each.name, 'leave'])) },
})

async function setUp(db: Parameters<typeof setUpInstall>[0]) {
  const install = await setUpInstall(db)
  const { owner } = install
  const site = await makeChannel(owner, { name: 'Site' })
  const letter = await makeChannel(owner, { name: 'Letter', formatted: false })
  const posts = await makeType(owner, {
    ...{ name: 'Post', plural: 'Posts', sending: true },
    channels: [{ id: site.id }, { id: letter.id }],
    fields: [
      { name: 'Title', kind: 'text', title: true },
      { name: 'Date', kind: 'date' },
      { name: 'Text', kind: 'rich_text' },
    ],
  })
  return { ...install, site, letter, posts }
}

onBothEngines('where the entries of a folder went before', db => {
  test('is asked once for each channel, and already sent records a send at the day of each', async () => {
    const place = await setUp(db())
    const { owner, site, letter, posts } = place
    const preview = await dropped(place, owner, await blog(), posts.id)
    expect(preview.types[0]!.past).toEqual([
      { id: site.id, name: 'Site' },
      { id: letter.id, name: 'Letter' },
    ])
    const past = { [preview.types[0]!.key]: { [site.id]: 'sent', [letter.id]: 'not_going' } }
    const done = await owner.ask('POST', `/imports/${preview.id}`, {
      marker: preview.marker,
      ...leaving(preview),
      past,
    })
    expect([done.status, done.json.added]).toEqual([200, 6])
    const listed = (await owner.ask('GET', `/entries?type=${posts.id}&limit=100`)).json.items as { id: string }[]
    for (const { id } of listed) {
      const entry = (await owner.ask('GET', `/entries/${id}`)).json
      const grid = (await owner.ask('GET', `/entries/${id}/releases`)).json as Grid
      const sent = grid.releases.find(each => each.channel === site.id)
      expect(sent?.sent?.times).toBe(1)
      // At noon of its own day, which its file's name gives.
      expect(sent?.sent?.last.slice(0, 10)).toBe(entry.values.date)
      expect(grid.releases.find(each => each.channel === letter.id)).toMatchObject({ going: false })
    }
    // Undo takes the sends away with the entries.
    expect((await owner.ask('POST', `/imports/${preview.id}/undo`)).status).toBe(204)
    expect(await db().selectFrom('sends').select('id').execute()).toEqual([])
    expect(await db().selectFrom('releases').select('entry_id').execute()).toEqual([])
  })

  test('not planned, the default, leaves them as new entries are', async () => {
    const place = await setUp(db())
    const preview = await dropped(place, place.owner, await blog(), place.posts.id)
    const done = await place.owner.ask('POST', `/imports/${preview.id}`, {
      marker: preview.marker,
      ...leaving(preview),
    })
    expect(done.status).toBe(200)
    expect(await db().selectFrom('releases').select('entry_id').execute()).toEqual([])
  })

  test('only someone who may send is asked, and only of the channels the type has', async () => {
    const place = await setUp(db())
    const { owner, add, site, posts } = place
    const ed = await add('Ed', editorWith(['types']))
    const asked = await dropped(place, ed, await blog(), posts.id)
    expect(asked.types[0]!.past).toBeUndefined()
    const key = asked.types[0]!.key
    const refused = await ed.ask('POST', `/imports/${asked.id}`, {
      marker: asked.marker,
      ...leaving(asked),
      past: { [key]: { [site.id]: 'sent' } },
    })
    expect([refused.status, refused.codes]).toEqual([400, [`unknown_name past.${key}`]])

    const preview = await dropped(place, owner, await blog(), posts.id)
    const other = await makeChannel(owner, { name: 'Radio' })
    for (const [past, field] of [
      [{ [key]: { [other.id]: 'sent' } }, `past.${key}.${other.id}`],
      [{ nope: { [site.id]: 'sent' } }, 'past.nope'],
    ] as const) {
      const wrong = await owner.ask('POST', `/imports/${preview.id}`, {
        marker: preview.marker,
        ...leaving(preview),
        past,
      })
      expect([wrong.status, wrong.codes]).toEqual([400, [`unknown_name ${field}`]])
    }
    const bad = await owner.ask('POST', `/imports/${preview.id}`, {
      marker: preview.marker,
      ...leaving(preview),
      past: { [key]: { [site.id]: 'maybe' } },
    })
    expect(bad.status).toBe(400)
    expect(await db().selectFrom('sends').select('id').execute()).toEqual([])
  })

  test('is not asked of a type that keeps its channels but has stopped sending', async () => {
    const place = await setUp(db())
    const { owner, site, posts } = place
    expect((await changeType(owner, posts.id, { sending: false })).json.channels).toHaveLength(2)
    const preview = await dropped(place, owner, await blog(), posts.id)
    expect(preview.types[0]!.past).toBeUndefined()
    const key = preview.types[0]!.key
    const refused = await owner.ask('POST', `/imports/${preview.id}`, {
      marker: preview.marker,
      ...leaving(preview),
      past: { [key]: { [site.id]: 'sent' } },
    })
    expect([refused.status, refused.codes]).toEqual([400, [`unknown_name past.${key}`]])
    const done = await owner.ask('POST', `/imports/${preview.id}`, { marker: preview.marker, ...leaving(preview) })
    expect([done.status, done.json.added]).toEqual([200, 6])
  })
})
