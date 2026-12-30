// Files the app wrote, dropped on a list by themselves: one taken out of an export, or one downloaded from its page.
// Each is the file of its entry, and what the app writes at its top never becomes a field.

import { expect, test } from 'vitest'
import type { ImportCard } from '../../src/shared/imports.ts'
import { download, fullGoat, withLine } from './as-file-tools.ts'
import { onBothEngines } from './engines.ts'
import { dropped, zipOf as folderOf } from './folder-tools.ts'
import { edit, look, make, setUp } from './history-tools.ts'
import { brought, exported, unzipped, zipOf } from './import-tools.ts'
import { setUp as setUpDocs } from './translating-tools.ts'

const lone = (files: Record<string, string>) => zipOf(new Map(Object.entries(files)))
/** What a card says, without what depends on when and by whom it is looked at. */
const said = ({ path: _, card: __, entry: ___, ...rest }: ImportCard) => rest

onBothEngines('a file the app wrote, dropped on a list by itself', db => {
  test('is the file of its entry, taken out of an export or downloaded', async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    const bo = await make(ed, goats, { name: 'Bo' })
    const pip = await make(ed, goats, { name: 'Pip', friends: [bo.id], weight: 12 })
    const taken = (await unzipped(await exported(ed))).get('content/goat/pip.md')!
    for (const file of [taken, await download(ed, pip.id)]) {
      expect(file).toMatch(/^---\ntype: goat\nid: .+\nkey: pip\n/)
      const same = await dropped(world, ed, await lone({ 'pip.md': file }), goats.id)
      expect(same.counts).toMatchObject({ same: 1, added: 0, changed: 0, unreadable: 0 })
      expect(same.types).toMatchObject([{ key: 'goat', id: goats.id, unknown: [] }])

      // It is found by its ID, whatever the file is called, and also with no list to drop it on.
      const heavier = await lone({ 'pip (1).md': withLine(file, 'weight', 'weight: 13') })
      for (const into of [goats.id, undefined]) {
        const { cards, types } = await dropped(world, ed, heavier, into)
        expect(types).toMatchObject([{ key: 'goat', unknown: [] }])
        expect(cards).toMatchObject([{ is: 'changed', entry: pip.id, changes: [{ field: 'weight', becomes: 13 }] }])
        expect([cards[0]!.unknown, cards[0]!.mistakes]).toEqual([undefined, undefined])
      }
    }
    const shown = await dropped(world, ed, await lone({ 'pip.md': withLine(taken, 'weight', 'weight: 13') }), goats.id)
    await brought(ed, shown)
    const now = await look(ed, pip)
    expect([now.values.weight, now.values.friends, now.extra]).toEqual([13, [bo.id], []])
    expect((await ed.ask('POST', `/imports/${shown.id}/undo`)).status).toBe(204)
    expect((await look(ed, pip)).values.weight).toBe(12)
  })

  test('keeps what changed here since it was downloaded, and asks about what both changed', async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    const pip = await make(ed, goats, { name: 'Pip', weight: 12, nick: 'P' })
    const file = await download(ed, pip.id)
    // One from an export doesn't say which copy it is, and is known while it is just as it was given out.
    const taken = (await unzipped(await exported(ed))).get('content/goat/pip.md')!
    await edit(ed, pip, { nick: 'Pipsqueak', weight: 14 })
    for (const each of [file, taken])
      expect((await dropped(world, ed, await lone({ 'pip.md': each }), goats.id)).counts).toMatchObject({ same: 1 })
    const both = await lone({ 'pip.md': withLine(file, 'weight', 'weight: 13') })
    const shown = await dropped(world, ed, both, goats.id)
    expect(shown.cards[0]!.changes).toMatchObject([{ field: 'weight', was: 14, becomes: 13, clash: true }])
    await brought(ed, shown, { keep: { 'pip.md': { 'value:weight': 'file' } } })
    expect((await look(ed, pip)).values).toMatchObject({ nick: 'Pipsqueak', weight: 13 })
  })

  test('comes in as a new entry when its own isn’t here or can’t be seen, and nothing says which', async () => {
    const world = await setUp(db())
    const { sam, keeper, ed, goats, vault } = world
    const pip = await make(sam, goats, { name: 'Pip' })
    const box = await make(keeper, vault, { name: 'Box' })
    const hidden = (await download(keeper, box.id)).replace('type: vault', 'type: goat')
    const gone = hidden.replace(box.id, '019b0000-0000-7000-8000-000000000001')
    const cards = []
    for (const file of [hidden, gone]) {
      const shown = await dropped(world, ed, await lone({ 'box.md': file }), goats.id)
      expect(JSON.stringify(shown)).not.toContain(vault.id)
      cards.push(shown.cards.map(said))
      expect(shown.cards).toMatchObject([{ is: 'added', title: 'Box' }])
    }
    expect(cards[0]).toEqual(cards[1])

    // Someone who can see it is told that it belongs elsewhere, and so is anyone who drops it on another list.
    const told = await dropped(world, keeper, await lone({ 'box.md': hidden }), goats.id)
    expect(told.cards[0]!.mistakes).toMatchObject([{ message: 'This list holds goats only.' }])
    const other = await dropped(world, keeper, await lone({ 'pip.md': await download(keeper, pip.id) }), vault.id)
    expect(other.cards[0]).toMatchObject({ is: 'unreadable', mistakes: [{ field: 'type' }] })
    expect(other.types.flatMap(each => each.unknown)).toEqual([])
    // A type that is hidden is one that isn't here.
    const [a, b] = [await download(keeper, box.id), gone.replace('type: goat', 'type: nest')]
    const nowhere = []
    for (const file of [a, b]) nowhere.push((await dropped(world, ed, await lone({ 'box.md': file }))).cards.map(said))
    expect(JSON.stringify(nowhere[0])).toBe(JSON.stringify(nowhere[1]).replaceAll('nest', 'vault'))
  })

  test('says the same of a link to an entry that is hidden as of one that isn’t there', async () => {
    const world = await setUp(db())
    const { ed, keeper, goats, vault } = world
    await make(keeper, vault, { name: 'Box' })
    const pip = await make(ed, goats, { name: 'Pip' })
    const file = await download(ed, pip.id)
    const answers = []
    for (const to of ['box', 'nothing'])
      for (const top of [`friends: [../vault/${to}.md]`, `friends: [vault/${to}]`]) {
        const text = `${withLine(file, 'friends', top)}\nSee [it](../vault/${to}.md).\n`
        const { cards } = await dropped(world, ed, await lone({ 'pip.md': text }), goats.id)
        answers.push(JSON.stringify(cards.map(said)).replaceAll(to, '…'))
      }
    expect(answers[0]).toContain("links to something that isn't there")
    expect(answers.slice(0, 2)).toEqual(answers.slice(2))
  })

  test('comes in beside files of one’s own, which keep a field called "type" or "id"', async () => {
    const world = await setUp(db())
    const { sam, goats } = world
    const pip = await make(sam, goats, { name: 'Pip', weight: 12 })
    const own = withLine(await download(sam, pip.id), 'weight', 'weight: 13')
    const theirs = '---\nname: Zoe\ntype: dwarf\nid: 12\n---\nA story.\n'
    const zip = await folderOf(
      new Map([
        ['pip.md', own],
        ['zoe.md', theirs],
      ]),
      'farm',
    )
    const shown = await dropped(world, sam, zip, goats.id)
    expect(shown.types).toHaveLength(1)
    expect(shown.types[0]!.unknown).toEqual([
      { name: 'type', kind: 'text', count: 1 },
      { name: 'id', kind: 'number', count: 1 },
    ])
    const at = (path: string) => shown.cards.find(each => each.path === path)
    expect(at('farm/pip.md')).toMatchObject({ is: 'changed', entry: pip.id, changes: [{ becomes: 13 }] })
    expect(at('farm/pip.md')!.unknown).toBeUndefined()
    await brought(sam, shown, { unknown: { goat: { type: 'keep', id: 'type' } } })
    const all = (await sam.ask('GET', `/entries?type=${goats.id}`)).json.items
    const zoe = await look(
      sam,
      all.find((each: { title: string }) => each.title === 'Zoe'),
    )
    // "id" means something else in the app's own files, so the field that is made for it has another key.
    expect([zoe.values.id_2, zoe.extra.map(({ name, value }) => ({ name, value }))]).toEqual([
      12,
      [{ name: 'type', value: 'dwarf' }],
    ])
    expect((await look(sam, pip)).values.weight).toBe(13)
    // Nothing is left to do when it comes in again.
    expect((await dropped(world, sam, zip, goats.id)).counts).toMatchObject({ added: 0, changed: 0, same: 2 })
    expect((await sam.ask('POST', `/imports/${shown.id}/undo`)).status).toBe(204)
    expect((await look(sam, pip)).values.weight).toBe(12)
  })

  test('says when something in it can’t come in, such as a log without the entry it is of', async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    const file = '---\nname: Kid\nlog:\n  - at: 2026-12-01\n    note: Born today\n---\n'
    const { cards } = await dropped(world, ed, await lone({ 'kid.md': file }), goats.id)
    expect(cards).toMatchObject([
      { is: 'added', title: 'Kid', notices: ['"log" is left out, since it has names of its own inside it.'] },
    ])
  })

  test('has everything an entry can hold, and only what changed is a change', async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    const goat = await fullGoat(world)
    const name = `${(await look(ed, goat)).key}.md`
    const taken = (await unzipped(await exported(ed))).get(`content/goat/${name}`)!
    for (const file of [taken, await download(ed, goat.id)]) {
      expect((await dropped(world, ed, await lone({ [name]: file }), goats.id)).cards).toMatchObject([{ is: 'same' }])
      const heavier = await lone({ [name]: withLine(file, 'weight', 'weight: 99') })
      const { cards } = await dropped(world, ed, heavier, goats.id)
      expect(cards[0]!.mistakes).toBeUndefined()
      expect(cards[0]!.changes).toMatchObject([{ field: 'weight', becomes: 99 }])
    }
  })

  test('is one of two files of an entry when one’s own notes have it too', async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    const pip = await make(ed, goats, { name: 'Pip' })
    const own = withLine(await download(ed, pip.id), 'weight', 'weight: 13')
    const notes = new Map([
      ['old/copy.md', own],
      ['pip.md', '---\nname: Pip\nweight: 14\n---\n'],
    ])
    const { cards } = await dropped(world, ed, await folderOf(notes, 'farm'), goats.id)
    const at = (path: string) => cards.find(each => each.path === path)
    expect(at('farm/old/copy.md')).toMatchObject({ is: 'changed', entry: pip.id })
    expect(at('farm/pip.md')).toMatchObject({ is: 'unreadable', entry: pip.id })
    expect(at('farm/pip.md')!.mistakes![0]!.message).toContain('"farm/old/copy.md" is a file of the same entry.')
  })

  test('is taken once when a drop has the same entry twice', async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    const pip = await make(ed, goats, { name: 'Pip' })
    const file = await download(ed, pip.id)
    const { cards } = await dropped(world, ed, await lone({ 'pip.md': file, 'pip 2.md': file }), goats.id)
    expect(cards).toHaveLength(1)
    expect(cards[0]).toMatchObject({ is: 'unreadable', also: [expect.any(String)] })
    expect(cards[0]!.mistakes![0]!.message).toContain('another file of the same entry')
  })
})

onBothEngines('a file of one language, dropped on a list by itself', db => {
  test('changes that language of its entry, which it says without its short name', async () => {
    const { owner, type, make, save, read, retype, ...world } = await setUpDocs(db())
    const place = { ...world, owner }
    const doc = await make({ name: 'About', blurb: 'Us' })
    await save(doc.id, { name: 'À propos', blurb: 'Nous' }, 'fr')
    const files = await unzipped(await exported(owner))
    const fr = files.get('content/doc/about/fr.md')!
    expect(fr).not.toMatch(/^key:/m)
    for (const file of [fr, await download(owner, doc.id, 'fr')]) {
      const same = await dropped(place, owner, await lone({ 'fr.md': file }), type.id)
      expect([same.counts.same, same.types[0]!.unknown]).toEqual([1, []])
      const shown = await dropped(place, owner, await lone({ 'fr.md': file.replace('Nous', 'Chez nous') }), type.id)
      expect(shown.cards).toMatchObject([{ is: 'changed', entry: doc.id, changes: [{ field: 'blurb' }] }])
      expect(shown.place.languages).toEqual([])
      await brought(owner, shown)
      expect([(await read(doc.id)).values.blurb, (await read(doc.id, 'fr')).values.blurb]).toEqual(['Us', 'Chez nous'])
      expect((await owner.ask('POST', `/imports/${shown.id}/undo`)).status).toBe(204)
    }
    // One file that holds every language is known too.
    expect((await retype({ languageFiles: 'first_language_first' })).status).toBe(200)
    const whole = await download(owner, doc.id)
    expect(whole).toContain('Nous')
    const same = await dropped(place, owner, await lone({ 'about.md': whole }), type.id)
    expect([same.counts.same, same.types[0]!.unknown]).toEqual([1, []])
    const changed = await dropped(place, owner, await lone({ 'about.md': whole.replace('Nous', 'On') }), type.id)
    expect(changed.cards).toMatchObject([{ is: 'changed', changes: [{ field: 'blurb', language: 'fr' }] }])
    expect((await retype({ languageFiles: 'each_language' })).status).toBe(200)
    // Both languages together are one entry.
    const both = { 'en.md': files.get('content/doc/about/en.md')!, 'fr.md': fr.replace('Nous', 'Chez nous') }
    const { cards } = await dropped(place, owner, await lone(both), type.id)
    expect(cards).toMatchObject([{ is: 'changed', also: ['fr.md'], changes: [{ field: 'blurb', file: 'fr.md' }] }])
  })
})
