// The rules of a folder brought as it is, each with a real sample folder where one shows it: links and wikilinks,
// links to headings, pictures, TOML, the suggested type changed before it is made, a folder dropped on a list, who may
// do what, and Undo.

import { join } from 'node:path'
import { expect, test } from 'vitest'
import type { ImportPreview } from '../../src/shared/imports.ts'
import { type Browser, setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { dropped, filesIn, samples, zipOf } from './folder-tools.ts'
import { make, setUp } from './history-tools.ts'

const sample = async (folder: string, drop = '', name = folder) =>
  zipOf(filesIn(folder === 'docs' ? 'docs' : join(samples, folder, 'files', drop)), name)

async function brought(who: Browser, preview: ImportPreview, choices: object = {}) {
  const done = await who.ask('POST', `/imports/${preview.id}`, { marker: preview.marker, ...choices })
  if (done.status !== 200) throw new Error(`Not brought in: ${done.status} ${done.codes}`)
  return done.json
}

/** Each entry of the one type there is, by its title. */
async function entriesOf(who: Browser) {
  const [type] = (await who.ask('GET', '/types')).json.items
  const listed = (await who.ask('GET', `/entries?type=${type.id}&limit=100`)).json.items as {
    id: string
    title: string
  }[]
  const all = new Map<string, { id: string; values: Record<string, unknown> }>()
  for (const each of listed) all.set(each.title, (await who.ask('GET', `/entries/${each.id}`)).json)
  return { type, all }
}

onBothEngines('a folder brought as it is', db => {
  test('wikilinks, in a field or in the text, become links to entries', async () => {
    const place = await setUpInstall(db())
    const preview = await dropped(place, place.owner, await sample('notes-para-vault'))
    await brought(place.owner, preview)
    const { all } = await entriesOf(place.owner)
    const trip = all.get('Japan Trip June 2026')!
    const packing = all.get('Japan Packing List')!
    expect(packing.values.project).toEqual([trip.id])
    expect(packing.values.text).toContain(`](entry:${trip.id})`)
    const linked = (await place.owner.ask('GET', `/entries/${trip.id}/linked-from`)).json.items
    expect(linked.map((each: { title: string }) => each.title)).toContain('Japan Packing List')
  })

  test("links between this project's docs lead to entries, and to headings in them", async () => {
    const place = await setUpInstall(db())
    const preview = await dropped(place, place.owner, await sample('docs'))
    await brought(place.owner, preview)
    const { all } = await entriesOf(place.owner)
    const three = all.get('Phase 3 plan: Markdown collections')!
    const four = [...all.values()].find(each => String(each.values.text).includes('split from [phase 3]'))
    expect(four?.values.text).toContain(`](entry:${three.id}#the-collection)`)
  })

  test('a picture inside a link comes in, and a long row of brackets holds nothing up', async () => {
    const place = await setUpInstall(db())
    const picture = filesIn(join(samples, 'recipes-cookbook', 'files')).entries()
    const [name, png] = [...picture].find(([path]) => /\.(png|jpe?g)$/.test(path))!
    const shown = `cat${name.slice(name.lastIndexOf('.'))}`
    const files = new Map<string, Buffer | string>([
      ['cats.md', `# Cats\n\n[![A cat](${shown})](dogs.md)\n`],
      ['dogs.md', `# Dogs\n\n${'['.repeat(200_000)}\n`],
      [shown, png],
    ])
    const started = performance.now()
    const preview = await dropped(place, place.owner, await zipOf(files, 'pets'))
    // It took minutes when each bracket was looked at to the end of its line.
    expect(performance.now() - started).toBeLessThan(15_000)
    expect(preview.counts.added).toBe(2)
    expect(preview.brings).toEqual([`pets/${shown}`])
  })

  test('pictures come in once, and the same folder again uses those that are here', async () => {
    const place = await setUpInstall(db())
    const zip = await sample('recipes-cookbook', '', 'cookbook')
    const preview = await dropped(place, place.owner, zip)
    expect(preview.files).toBe(3)
    expect(preview.brings).toHaveLength(3)
    expect(preview.brings.every(each => each.startsWith('cookbook/'))).toBe(true)
    await brought(place.owner, preview)
    const { type, all } = await entriesOf(place.owner)
    const muffins = [...all.values()].find(each => String(each.values.text).includes('Banana Muffins'))!
    expect(muffins.values.text).toMatch(/!\[Image of Quick & Easy Banana Muffins\]\(file:[0-9a-f-]{36}\)/)
    const again = await dropped(place, place.owner, zip, type.id)
    expect([again.files, again.brings]).toEqual([0, []])
  })

  test('TOML at the top is read, with its dates as moments', async () => {
    const place = await setUpInstall(db())
    const zip = await sample('frontmatter-hugo', 'create/skeletons/theme/content', 'content')
    const preview = await dropped(place, place.owner, zip)
    await brought(place.owner, preview)
    const { all } = await entriesOf(place.owner)
    // An offset says the moment, but not the zone, so the place's own is taken, as for one file.
    expect(all.get('Post 1')!.values).toMatchObject({
      date: { at: '2023-01-15T16:00:00.000Z', zone: 'Europe/Paris' },
      draft: false,
      tags: ['red'],
    })
  })

  test('the suggested type can be renamed, and its fields changed or left out, before it is made', async () => {
    const place = await setUpInstall(db())
    const { owner } = place
    const preview = await dropped(place, owner, await sample('blog-minima', '_posts', '_posts'))
    const { key } = preview.types[0]!
    const shape = {
      name: 'Post',
      plural: 'Posts',
      fields: { layout: { leave: true }, meta: { name: 'Notes', kind: 'long_text' } },
    }
    const looked = await owner.ask('POST', `/imports/${preview.id}/choices`, { shape: { [key]: shape } })
    expect(looked.status).toBe(200)
    const fields = looked.json.types[0].suggested.fields as { key: string; name: string; kind: string; left?: true }[]
    expect(fields.find(each => each.key === 'layout')).toMatchObject({ left: true })
    expect(fields.find(each => each.key === 'meta')).toMatchObject({ name: 'Notes', kind: 'long_text' })
    await brought(owner, looked.json, { shape: { [key]: shape } })
    const [type] = (await owner.ask('GET', '/types')).json.items
    expect([type.name, type.plural]).toEqual(['Post', 'Posts'])
    const names = type.fields.map((each: { name: string }) => each.name)
    expect(names).toContain('Notes')
    expect(names).not.toContain('layout')
  })

  test('a folder inside can be left out, and names can come from the files', async () => {
    const place = await setUpInstall(db())
    const { owner } = place
    const preview = await dropped(place, owner, await sample('docs'))
    const { key, suggested } = preview.types[0]!
    expect(suggested?.folders).toContain('reference')
    const shape = { title: 'file', leave: ['reference'] }
    const looked = await owner.ask('POST', `/imports/${preview.id}/choices`, { shape: { [key]: shape } })
    expect(looked.json.counts.added).toBeLessThan(preview.counts.added)
    await brought(owner, looked.json, { shape: { [key]: shape } })
    const { all } = await entriesOf(owner)
    expect(all.has('Phase 3')).toBe(true)
    expect(all.size).toBe(looked.json.counts.added)
  })

  test('changes that make no sense are refused, each with why', async () => {
    const place = await setUpInstall(db())
    const { owner } = place
    const preview = await dropped(place, owner, await sample('docs'))
    const [{ key, suggested }] = preview.types as [ImportPreview['types'][number] & { suggested: object }]
    const title = suggested.fields.find(each => each.title)!.key
    const shapes = {
      [key]: {
        name: ' ',
        fields: { [title]: { leave: true }, nothing: { name: 'Nothing' }, text: { name: '' } },
        leave: ['nowhere'],
      },
      other: { name: 'Other' },
    }
    const refused = await owner.ask('POST', `/imports/${preview.id}/choices`, { shape: shapes })
    expect(refused.codes.sort()).toEqual(
      [
        `required shape.${key}.name`,
        `invalid_value shape.${key}.fields.${title}.leave`,
        `unknown_name shape.${key}.fields.nothing`,
        `required shape.${key}.fields.text.name`,
        `unknown_name shape.${key}.leave`,
        'unknown_name shape.other',
      ].sort(),
    )
    const kind = await owner.ask('POST', `/imports/${preview.id}/choices`, {
      shape: { [key]: { fields: { [title]: { kind: 'number' } } } },
    })
    expect(kind.codes).toEqual([`invalid_value shape.${key}.fields.${title}.kind`])
    const bring = await owner.ask('POST', `/imports/${preview.id}`, { marker: preview.marker, shape: shapes })
    expect(bring.status).toBe(400)
    expect((await owner.ask('GET', '/types')).json.items).toEqual([])
  })

  test('never makes a type with more than a type can have, which its own page would refuse to save', async () => {
    const place = await setUpInstall(db())
    const { owner } = place
    const names = (count: number) => Array.from({ length: count }, (_, i) => `n${i}: a${i}\n`).join('')
    // With the name and the text, two too many. The first is in the fewest files.
    const wide = await zipOf(
      new Map([
        ['one.md', `---\nonce: 1\n${names(99)}---\n\nHello\n`],
        ['two.md', `---\n${names(99)}---\n\nHello\n`],
      ]),
      'wide',
    )
    const preview = await dropped(place, owner, wide)
    const { key } = preview.types[0]!
    const out = ({ types }: ImportPreview) =>
      types[0]!.suggested!.fields.filter(each => each.left).map(each => each.key)
    expect(out(preview)).toEqual(['once', 'n98'])
    expect(preview.place.refused?.map(each => each.message)).toEqual([
      'A type can have up to 100 fields, so the 2 names that the fewest files use are left out.',
    ])
    // One brought back takes the place of another, and one left out makes room.
    const fields = { once: { leave: false }, n0: { leave: true } }
    const shape = { [key]: { fields } }
    const looked = await owner.ask('POST', `/imports/${preview.id}/choices`, { shape })
    expect([looked.status, looked.codes]).toEqual([200, []])
    expect(out(looked.json)).toEqual(['n0', 'n98'])
    await brought(owner, looked.json, { shape })
    // Nor does a name from another folder make it one too many later.
    const [made] = (await owner.ask('GET', '/types')).json.items
    const more = await dropped(place, owner, await zipOf(new Map([['two.md', '---\nmore: 1\n---\n']]), 'more'), made.id)
    const unknown = { [more.types[0]!.key]: { more: 'type' } }
    const refused = await owner.ask('POST', `/imports/${more.id}`, { marker: more.marker, unknown })
    expect(refused.codes).toEqual([`invalid_value unknown.${more.types[0]!.key}`])

    // A choice of folders with more than it can have is words.
    const folders = Array.from({ length: 301 }, (_, i) => [`f${i}/note.md`, `# Note ${i}\n`] as const)
    const deep = await dropped(place, owner, await zipOf(new Map(folders), 'deep'))
    expect(deep.types[0]!.suggested!.fields.find(each => each.key === 'folder')).toMatchObject({ kind: 'text' })
    await brought(owner, deep)
  })

  test('Undo takes back a folder with its type and the shape it was kept in', async () => {
    const place = await setUpInstall(db())
    const preview = await dropped(place, place.owner, await sample('messy-generated', '', 'messy'))
    await brought(place.owner, preview)
    expect(await db().selectFrom('collections').select('id').execute()).toHaveLength(1)
    expect((await place.owner.ask('POST', `/imports/${preview.id}/undo`)).status).toBe(204)
    expect(await db().selectFrom('collections').select('id').execute()).toEqual([])
    expect(await db().selectFrom('collection_files').select('entry_id').execute()).toEqual([])
    expect((await place.owner.ask('GET', '/types')).json.items).toEqual([])
  })
})

onBothEngines('a folder dropped on a list', db => {
  test('only a list someone may change takes one, and nothing is kept for any other', async () => {
    const world = await setUp(db())
    const { ed, vi, goats, vault } = world
    const zip = await sample('messy-generated', '', 'messy')
    const held = () => world.tools.held.size
    for (const [who, into] of [
      [ed, 'not-a-type'],
      [ed, vault.id],
      [vi, goats.id],
    ] as const) {
      const answer = await who.ask('POST', `/imports?into=${into}`, new Uint8Array(zip))
      expect(answer.status).toBe(404)
    }
    expect(held()).toBe(0)
  })

  test('comes into that type, with each name the type lacks to choose for', async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    const preview = await dropped(world, ed, await sample('messy-generated', '', 'messy'), goats.id)
    expect(preview.types).toHaveLength(1)
    expect(preview.types[0]).toMatchObject({ id: goats.id, canAdd: false })
    expect(preview.types[0]!.suggested).toBeUndefined()
    expect(preview.types[0]!.unknown.map(each => each.name)).toEqual(['title', 'categories', 'tags'])
    expect(preview.counts.added).toBe(4)
  })

  test('an export of one list comes back into its type, and one with two types brings only that one', async () => {
    const world = await setUp(db())
    const { sam, goats, vault } = world
    await make(sam, goats, { name: 'Juniper' })
    await make(sam, vault, { name: 'Gold' })
    const all = Buffer.from((await sam.ask('GET', '/export')).bytes)
    const preview = await dropped(world, sam, all, goats.id)
    const refused = preview.types.find(each => each.key === 'vault')
    expect(refused?.refused?.[0]?.message).toBe('This list holds goats only.')
    expect(preview.counts).toMatchObject({ same: 1, added: 0 })
  })

  test('someone who may not change types sees why the suggested type can’t be made', async () => {
    const world = await setUp(db())
    const preview = await dropped(world, world.ed, await sample('messy-generated', '', 'messy'))
    expect(preview.types[0]!.refused?.length).toBeGreaterThan(0)
    expect(preview.counts).toMatchObject({ added: 0, unreadable: 4 })
  })
})
