// Names at the top of a file that its type doesn't have, for entries that are here already: kept as fields of their
// own, taken back by Undo, and found again when the same name comes in once more.

import { expect, test } from 'vitest'
import { collectionsOf } from '../../src/server/data/collections.ts'
import type { Entry } from '../../src/shared/entries.ts'
import type { Channel, Release } from '../../src/shared/sending.ts'
import { bringBack, download, logOf, preview, withLine } from './as-file-tools.ts'
import type { Browser } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { dropped, zipOf as folderOf, personOf } from './folder-tools.ts'
import { edit, look, make, setUp } from './history-tools.ts'
import { brought, exported, sent, unzipped, zipOf } from './import-tools.ts'
import { setUp as setUpSending } from './sends-tools.ts'
import { setUp as setUpDocs } from './translating-tools.ts'

const ownOf = (entry: Entry) => entry.extra.map(({ name, kind, value }) => ({ name, kind, value }))
const horns = (value: number) => ({ name: 'Horns', kind: 'number', value })

/** Everything in a list as files, with a line added at the top of one, or changed there. */
async function withName(who: Browser, path: string, name: string, line: string) {
  const files = await unzipped(await exported(who))
  files.set(path, withLine(files.get(path)!, name, line))
  return zipOf(files)
}

onBothEngines('a name the type doesn’t have, on an entry that is here', db => {
  test('Undo of an import takes away the field that was kept for it', async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    const pip = await make(
      ed,
      goats,
      { name: 'Pip' },
      { extra: [{ name: 'Since', kind: 'date', value: '2025-06-01' }] },
    )
    const shown = await sent(world, ed, await withName(ed, 'content/goat/pip.md', 'horns', 'horns: 2'))
    expect(shown.counts).toMatchObject({ changed: 1 })
    await brought(ed, shown, { unknown: { goat: { horns: 'keep' } } })
    expect(ownOf(await look(ed, pip)).map(each => each.name)).toEqual(['Since', 'horns'])

    expect((await ed.ask('POST', `/imports/${shown.id}/undo`)).status).toBe(204)
    expect(ownOf(await look(ed, pip)).map(each => each.name)).toEqual(['Since'])
  })

  test('Undo of one file takes away the field that was kept for it', async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    const pip = await make(ed, goats, { name: 'Pip' })
    const file = withLine(await download(ed, pip.id), 'horns', 'horns: 2')
    const saved = await bringBack(ed, pip.id, file, { unknown: { horns: 'keep' } })
    expect(ownOf(await look(ed, pip))).toEqual([{ ...horns(2), name: 'horns' }])
    expect((await ed.ask('POST', `/entries/${pip.id}/file/undo`, { undo: saved.json.undo })).status).toBe(200)
    expect(ownOf(await look(ed, pip))).toEqual([])
  })

  test('that it keeps as a field of its own changes that field, or nothing when it says the same', async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    const pip = await make(ed, goats, { name: 'Pip' }, { extra: [{ name: 'Horns', kind: 'number', value: 2 }] })
    const drop = async (line: string) =>
      dropped(world, ed, await folderOf(new Map([['pip.md', `---\nname: Pip\n${line}\n---\n`]]), 'notes'), goats.id)

    const same = await drop('horns: 2')
    expect(same.counts).toMatchObject({ same: 1, changed: 0 })
    expect(same.types[0]!.unknown).toEqual([])

    const shown = await drop('horns: 3')
    expect(shown.types[0]!.unknown).toEqual([])
    expect(shown.cards[0]!.unknown).toBeUndefined()
    expect(shown.cards[0]!.changes).toEqual([
      {
        ...{ about: 'extra', part: 'extra:horns', name: 'Horns', line: 3 },
        ...{ was: horns(2), becomes: horns(3) },
      },
    ])
    await brought(ed, shown)
    expect(ownOf(await look(ed, pip))).toEqual([horns(3)])
    expect((await ed.ask('POST', `/imports/${shown.id}/undo`)).status).toBe(204)
    expect(ownOf(await look(ed, pip))).toEqual([horns(2)])

    // What doesn't suit the field is a mistake on its line, as for a field of the type.
    expect((await drop('horns: long')).cards[0]).toMatchObject({
      is: 'unreadable',
      mistakes: [
        { code: 'invalid_value', line: 3, field: 'horns', message: '"Horns" must be a number, such as 120 or 13.1.' },
      ],
    })
  })

  test('that it keeps as a field of its own waits for a choice when both sides changed it', async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    const pip = await make(ed, goats, { name: 'Pip' })
    const first = await folderOf(new Map([['pip.md', '---\nname: Pip\nhorns: 2\n---\n']]), 'notes')
    await brought(ed, await dropped(world, ed, first, goats.id), { unknown: { goat: { horns: 'keep' } } })
    const [own] = (await look(ed, pip)).extra
    await edit(ed, pip, {}, { extra: [{ id: own!.id, value: 5 }] })
    // The same folder again changes nothing, since only the app's side changed.
    expect((await dropped(world, ed, first, goats.id)).counts).toMatchObject({ same: 1 })

    const second = await folderOf(new Map([['pip.md', '---\nname: Pip\nhorns: 3\n---\n']]), 'notes')
    const shown = await dropped(world, ed, second, goats.id)
    expect(shown.counts).toMatchObject({ changed: 1, clashes: 1 })
    await brought(ed, shown, { keep: { 'notes/pip.md': { 'extra:horns': 'file' } } })
    expect(ownOf(await look(ed, pip))).toEqual([{ ...horns(3), name: 'horns' }])
  })

  test('that it keeps as a field with a log adds a value for today, which Undo takes out again', async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    const pip = await make(ed, goats, { name: 'Pip' }, { extra: [{ name: 'Steps', kind: 'number', running: true }] })
    const steps = pip.extra[0]!.id
    const said = await ed.ask('POST', `/entries/${pip.id}/log`, { field: steps, value: 10, at: '2026-01-02' })
    expect(said.status).toBe(201)
    // The file lists it with its fields of its own too, and says something else there.
    const files = await unzipped(await withName(ed, 'content/goat/pip.md', 'steps', 'steps: 12'))
    const pips = 'content/goat/pip.md'
    files.set(pips, files.get(pips)!.replace('value: 10', 'value: 11'))
    const shown = await sent(world, ed, await zipOf(files))
    expect(shown.cards.find(each => each.path === 'content/goat/pip.md')).toMatchObject({
      is: 'unreadable',
      mistakes: [{ field: 'steps', message: '"Steps" is there twice.' }],
    })
    const file = '---\nname: Pip\nsteps: 12\n---\n'
    const again = await dropped(world, ed, await folderOf(new Map([['pip.md', file]]), 'notes'), goats.id)
    await brought(ed, again)
    const log = async () => (await logOf(ed, pip.id)).filter(each => !each.removed).map(each => each.value)
    expect([ownOf(await look(ed, pip))[0]!.value, await log()]).toEqual([12, [12, 10]])
    expect((await ed.ask('POST', `/imports/${again.id}/undo`)).status).toBe(204)
    expect([ownOf(await look(ed, pip))[0]!.value, await log()]).toEqual([10, [10]])
  })

  test('moved out of the list of its own fields stays that field, and isn’t taken out', async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    const pip = await make(ed, goats, { name: 'Pip' }, { extra: [{ name: 'Horns', kind: 'number', value: 2 }] })
    const file = (await download(ed, pip.id)).replace(/extra:\n(?: .*\n)+/, 'horns: 4\n')
    const shown = await preview(ed, pip.id, file)
    expect(shown.unknown).toEqual([])
    expect(shown.changes).toMatchObject([{ about: 'extra', was: horns(2), becomes: horns(4) }])
    expect((await bringBack(ed, pip.id, file)).status).toBe(200)
    const now = await look(ed, pip)
    expect([now.extra[0]!.id, ownOf(now)]).toEqual([pip.extra[0]!.id, [horns(4)]])
  })

  test('added to the type goes in the type’s field, and Undo leaves the entry as it was', async () => {
    const world = await setUp(db())
    const { sam, goats } = world
    const pip = await make(sam, goats, { name: 'Pip' })
    const shown = await sent(world, sam, await withName(sam, 'content/goat/pip.md', 'horns', 'horns: 2'))
    await brought(sam, shown, { unknown: { goat: { horns: 'type' } } })
    expect((await look(sam, pip)).values.horns).toBe(2)
    expect((await sam.ask('POST', `/imports/${shown.id}/undo`)).status).toBe(204)
    const back = await look(sam, pip)
    expect([back.values.horns, back.extra]).toEqual([undefined, []])
  })
})

onBothEngines('a name the type doesn’t have, in files of more than one language', db => {
  const both = (en: string, fr: string) =>
    new Map([
      ['about.md', `---\nname: About\n${en}\n---\n`],
      ['about.fr.md', `---\nname: À propos\n${fr}\n---\n`],
    ])

  test('is kept once, with the words of each language', async () => {
    const world = await setUpDocs(db())
    const { owner, type } = world
    const zip = await folderOf(both('motto: Slow\nhorns: 2', 'motto: Lent\nhorns: 2'), 'site')
    const shown = await dropped(world, owner, zip, type.id)
    expect(shown.types[0]!.unknown.map(each => [each.name, each.count])).toEqual([
      ['motto', 1],
      ['horns', 1],
    ])
    await brought(owner, shown, { unknown: { doc: { motto: 'keep', horns: 'keep' } } })
    const [entry] = (await owner.ask('GET', `/entries?type=${type.id}`)).json.items
    const inLanguage = async (language: string) => ownOf(await world.read(entry.id, language))
    expect(await inLanguage('en')).toMatchObject([
      { name: 'motto', value: 'Slow' },
      { name: 'horns', value: 2 },
    ])
    expect(await inLanguage('fr')).toMatchObject([
      { name: 'motto', value: 'Lent' },
      { name: 'horns', value: 2 },
    ])
    expect((await dropped(world, owner, zip, type.id)).counts).toMatchObject({ same: 1 })
  })

  test('is kept in each language, also when it was left out before', async () => {
    const world = await setUpDocs(db())
    const { owner, type } = world
    const files = both('motto: Slow', 'motto: Lent')
    const first = await dropped(world, owner, await folderOf(files, 'site'), type.id)
    await brought(owner, first, { unknown: { doc: { motto: 'leave' } } })
    files.set('about.md', files.get('about.md')!.replace('name: About', 'name: About us'))
    files.set('about.fr.md', files.get('about.fr.md')!.replace('À propos', 'Sur nous'))
    const shown = await dropped(world, owner, await folderOf(files, 'site'), type.id)
    await brought(owner, shown, { unknown: { doc: { motto: 'keep' } } })
    const [entry] = (await owner.ask('GET', `/entries?type=${type.id}`)).json.items
    const words = []
    for (const code of ['en', 'fr']) words.push((await world.read(entry.id, code)).extra[0]!.value)
    expect(words).toEqual(['Slow', 'Lent'])
    expect((await owner.ask('POST', `/imports/${shown.id}/undo`)).status).toBe(204)
    expect((await world.read(entry.id, 'fr')).extra).toEqual([])
  })

  test('is asked about when only another language’s file has it', async () => {
    const world = await setUpDocs(db())
    const { owner, type } = world
    const shown = await dropped(world, owner, await folderOf(both('code: a', 'motto: Lent'), 'site'), type.id)
    expect(shown.types[0]!.unknown).toEqual([{ name: 'motto', kind: 'text', count: 1 }])
    expect(shown.cards[0]!.unknown).toMatchObject([{ name: 'motto', value: 'Lent', file: 'site/about.fr.md' }])
    await brought(owner, shown, { unknown: { doc: { motto: 'keep' } } })
    const [entry] = (await owner.ask('GET', `/entries?type=${type.id}`)).json.items
    expect(ownOf(await world.read(entry.id, 'fr'))).toMatchObject([{ name: 'motto', value: 'Lent' }])
  })
})

onBothEngines('a name a folder’s files have, added to the type', db => {
  const notes = (files: Record<string, string>) =>
    folderOf(
      new Map(
        Object.entries(files).map(([path, top]) => [path, `---\nname: ${path.replace('.md', '')}\n${top}\n---\n`]),
      ),
      'notes',
    )
  const all = async (who: Browser, type: string): Promise<Record<string, Entry>> => {
    const { items } = (await who.ask('GET', `/entries?type=${type}`)).json
    const found = await Promise.all(items.map((each: Entry) => look(who, each)))
    return Object.fromEntries(found.map(each => [each.title, each]))
  }

  test('has each file’s value, also when the folder came in before, and Undo leaves both as they were', async () => {
    const world = await setUp(db())
    const { sam, goats } = world
    // Left out at first, so that the file hasn't changed there since.
    const first = await dropped(world, sam, await notes({ 'Ada.md': 'horns: 2' }), goats.id)
    await brought(sam, first, { unknown: { goat: { horns: 'leave' } } })
    const { brand } = await personOf(world.db, sam)
    const shapes = async () => (await collectionsOf(world.db, brand.id, goats.id)).map(each => each.shape)
    const before = await shapes()
    const second = await notes({ 'Ada.md': 'nick: A\nhorns: 2', 'Bo.md': 'horns: 3' })
    const shown = await dropped(world, sam, second, goats.id)
    await brought(sam, shown, { unknown: { goat: { horns: 'type' } } })
    const horned = await all(sam, goats.id)
    expect([horned.Ada!.values.horns, horned.Bo!.values.horns]).toEqual([2, 3])
    // The folder knows its new field, so it is the same when it comes in again, and a change to it is a change.
    expect((await dropped(world, sam, second, goats.id)).counts).toMatchObject({ same: 2, changed: 0, added: 0 })
    const third = await dropped(world, sam, await notes({ 'Ada.md': 'nick: A\nhorns: 4' }), goats.id)
    expect([third.types[0]!.unknown, third.cards[0]!.changes]).toMatchObject([[], [{ field: 'horns', becomes: 4 }]])

    expect((await sam.ask('POST', `/imports/${shown.id}/undo`)).status).toBe(204)
    expect(Object.keys(await all(sam, goats.id))).toEqual(['Ada'])
    expect(await shapes()).toEqual(before)
    const asked = await dropped(world, sam, second, goats.id)
    expect(asked.types[0]!.unknown).toEqual([{ name: 'horns', kind: 'number', count: 2 }])
  })

  test('is asked about once, whatever its capitals are, and takes every value it has', async () => {
    const world = await setUp(db())
    const { sam, goats } = world
    const zip = await notes({ 'Ada.md': 'Horns: 2', 'Bo.md': 'horns: two', 'Cy.md': 'horns:' })
    const shown = await dropped(world, sam, zip, goats.id)
    expect(shown.types[0]!.unknown).toEqual([{ name: 'Horns', kind: 'text', count: 3 }])
    expect(shown.cards.map(each => each.unknown?.map(one => one.name))).toEqual([['Horns'], ['Horns'], ['Horns']])
    await brought(sam, shown, { unknown: { goat: { Horns: 'type' } } })
    const now = await all(sam, goats.id)
    expect(['Ada', 'Bo', 'Cy'].map(each => now[each]!.values.horns)).toEqual(['2', 'two', undefined])
  })

  test('can be one that means something else in the app’s own files', async () => {
    const world = await setUp(db())
    const { sam, goats } = world
    const zip = await notes({ 'Ada.md': 'type: dwarf\nkey: C\nmy thing: 1\nmy-thing: 2' })
    const shown = await dropped(world, sam, zip, goats.id)
    const names = shown.types[0]!.unknown.map(each => each.name)
    expect(names).toEqual(['type', 'key', 'my thing', 'my-thing'])
    await brought(sam, shown, { unknown: { goat: Object.fromEntries(names.map(each => [each, 'type'])) } })
    expect((await all(sam, goats.id)).Ada!.values).toMatchObject({
      ...{ type_2: 'dwarf', key_2: 'C', my_thing: 1, my_thing_2: 2 },
    })
  })

  test('stays a field of its own on an entry that keeps it so already', async () => {
    const world = await setUp(db())
    const { sam, goats } = world
    await make(sam, goats, { name: 'Ada' }, { extra: [{ name: 'Horns', kind: 'number', value: 2 }] })
    const shown = await dropped(world, sam, await notes({ 'Ada.md': 'horns: 3', 'Bo.md': 'horns: 4' }), goats.id)
    expect(shown.types[0]!.unknown).toEqual([{ name: 'horns', kind: 'number', count: 1 }])
    await brought(sam, shown, { unknown: { goat: { horns: 'type' } } })
    const now = await all(sam, goats.id)
    expect([ownOf(now.Ada!), now.Ada!.values.horns, now.Bo!.values.horns]).toEqual([[horns(3)], undefined, 4])
  })

  test('varies by language when its files say so', async () => {
    const world = await setUpDocs(db())
    const { owner, type, read } = world
    const files = new Map([
      ['about.md', '---\nname: About\norder: 1\nrank: 1\ntags: [slow]\n---\n'],
      ['about.fr.md', '---\nname: À propos\norder: 1\nrank: 2\ntags: [lent]\n---\n'],
    ])
    const shown = await dropped(world, owner, await folderOf(files, 'site'), type.id)
    await brought(owner, shown, { unknown: { doc: { order: 'type', rank: 'type', tags: 'type' } } })
    const [entry] = (await owner.ask('GET', `/entries?type=${type.id}`)).json.items
    const inLanguage = async (code: string) => (await read(entry.id, code)).values
    expect([await inLanguage('en'), await inLanguage('fr')]).toMatchObject([
      { order: 1, rank: 1, tags: ['slow'] },
      { order: 1, rank: 2, tags: ['lent'] },
    ])
  })
})

onBothEngines('a channel named after the ID of another', db => {
  test('never stands in for it: the preview shows both, and both come in', async () => {
    const world = await setUpSending(db())
    const { owner, blog, mole, url } = world
    const digger = await world.make({ name: 'Digger' }, mole)
    const planned = { marker: 0, planned: '2099-05-05', text: 'Only for the blog' }
    expect((await owner.ask('PATCH', url(digger.id, 'en', blog.id), planned)).status).toBe(200)
    const files = await unzipped(await exported(owner))
    const change = (path: string, from: string, to: string) => {
      expect(files.get(path)).toContain(from)
      files.set(path, files.get(path)!.replace(from, to))
    }
    change('settings.md', '\nchannels:\n', `\nchannels:\n  - { name: "${blog.id}", formatted: true }\n`)
    const same = `\nreleases:\n  "${blog.id}":\n    planned: 2099-05-05\n    text: Only for the blog\n`
    change('content/mole/digger.md', '\nreleases:\n', same)

    const shown = await sent(world, owner, await zipOf(files))
    expect(shown.cards.flatMap(each => each.changes ?? []).map(each => each.part)).toEqual([`release:new:${blog.id}`])
    await brought(owner, shown)
    const channels: Channel[] = (await owner.ask('GET', '/channels')).json.items
    const added = channels.find(each => each.name === blog.id)!
    const { releases } = (await owner.ask('GET', `/entries/${digger.id}/releases`)).json as { releases: Release[] }
    const plans = releases.filter(each => each.planned).map(each => [each.channel, each.text])
    expect(new Map(plans as [string, string][])).toEqual(
      new Map([blog.id, added.id].map(each => [each, 'Only for the blog'])),
    )
  })
})
