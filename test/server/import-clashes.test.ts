// What the cards of an import say of each change, so that every one can be shown and chosen: which file it is in, for
// an entry with a file for each language, and the names of the entries it links to.

import { expect, test } from 'vitest'
import { connect, update } from '../../src/server/data/database.ts'
import { NodeSqliteDialect } from '../../src/server/data/sqlite.ts'
import type { ImportCard } from '../../src/shared/imports.ts'
import { Counting } from './counting.ts'
import { onBothEngines } from './engines.ts'
import { look, make, setUp } from './history-tools.ts'
import { brought, exported, sent, unzipped, zipOf } from './import-tools.ts'
import { setUp as setUpDocs } from './translating-tools.ts'

const at = (cards: ImportCard[], path: string) => cards.find(each => each.path === path)!

onBothEngines('a change in an entry with a file for each language', db => {
  /** A page in two languages, exported, and then changed on both sides, in the file of each language and here. */
  async function clashing() {
    const world = await setUpDocs(db())
    const { owner, make, save } = world
    const doc = await make({ name: 'About', blurb: 'Us' })
    await save(doc.id, { name: 'À propos', blurb: 'Nous' }, 'fr')
    const files = await unzipped(await exported(owner))
    const [en, fr] = ['content/doc/about/en.md', 'content/doc/about/fr.md']
    const change = (path: string, from: string, to: string) => files.set(path, files.get(path)!.replace(from, to))
    return { ...world, doc, files, en, fr, change }
  }
  const blurbs = async ({ read, doc }: Awaited<ReturnType<typeof clashing>>) => [
    (await read(doc.id)).values.blurb,
    (await read(doc.id, 'fr')).values.blurb,
  ]

  test('comes in from both files at once, and goes back', async () => {
    const world = await clashing()
    const { owner, files, en, fr, change } = world
    change(en, 'Us', 'We')
    change(fr, 'Nous', 'On')
    const shown = await sent(world, owner, await zipOf(files))
    expect(at(shown.cards, en).changes).toMatchObject([
      { part: 'value:blurb', becomes: 'We', file: en, language: 'en' },
      { part: 'value:blurb', becomes: 'On', file: fr, language: 'fr' },
    ])
    await brought(owner, shown)
    expect(await blurbs(world)).toEqual(['We', 'On'])
    expect((await owner.ask('POST', `/imports/${shown.id}/undo`)).status).toBe(204)
    expect(await blurbs(world)).toEqual(['Us', 'Nous'])
  })

  for (const [mine, theirs] of [
    ['file', 'here'],
    ['here', 'file'],
    ['file', 'file'],
    ['here', 'here'],
  ] as const)
    test(`can be chosen for each file: ${mine} for the first, ${theirs} for the other`, async () => {
      const world = await clashing()
      const { owner, doc, save, files, en, fr, change } = world
      await save(doc.id, { blurb: 'Us here' })
      await save(doc.id, { blurb: 'Nous ici' }, 'fr')
      change(en, 'Us', 'We')
      change(fr, 'Nous', 'On')
      const shown = await sent(world, owner, await zipOf(files))
      expect(shown.counts.clashes).toBe(1)
      const changes = at(shown.cards, en).changes!
      expect(changes.map(each => [each.file, each.clash])).toEqual([
        [en, true],
        [fr, true],
      ])
      // Each one that waits is named by its file and its part.
      const { marker, id } = shown
      const part = 'value:blurb'
      const one = await owner.ask('POST', `/imports/${id}`, { marker, keep: { [en]: { [part]: mine } } })
      expect(one.codes).toEqual([`required keep.${fr}.${part}`])
      const wrong = { keep: { [en]: { [part]: mine, 'value:name': 'file' }, [fr]: { [part]: theirs } } }
      const refused = await owner.ask('POST', `/imports/${id}`, { marker, ...wrong })
      expect(refused.codes).toEqual([`unknown_name keep.${en}.value:name`])

      await brought(owner, shown, { keep: { [en]: { [part]: mine }, [fr]: { [part]: theirs } } })
      const now = [mine === 'file' ? 'We' : 'Us here', theirs === 'file' ? 'On' : 'Nous ici']
      expect(await blurbs(world)).toEqual(now)
    })

  test('that is the same in every language can be in both files, and the last one stays', async () => {
    const world = await clashing()
    const { owner, doc, save, read, vary, files, en, fr, change } = world
    await vary('code', false)
    await save(doc.id, { code: 'c' })
    change(en, 'blurb:', 'code: a\nblurb:')
    change(fr, 'blurb:', 'code: b\nblurb:')
    const shown = await sent(world, owner, await zipOf(files))
    const clashes = at(shown.cards, en).changes!.filter(each => each.clash)
    // Every language shares it, so only the file says which of the two a choice is about.
    expect(clashes.map(each => [each.file, each.language])).toEqual([
      [en, undefined],
      [fr, undefined],
    ])
    const keep = Object.fromEntries(clashes.map(each => [each.file!, { [each.part]: 'file' }]))
    await brought(owner, shown, { keep })
    expect((await read(doc.id)).values.code).toBe('b')
    expect((await owner.ask('POST', `/imports/${shown.id}/undo`)).status).toBe(204)
    expect((await read(doc.id)).values.code).toBe('c')
  })
})

onBothEngines('what the changes of an import link to', db => {
  test('has its name on the card, also when it comes in with it, and none when it is hidden', async () => {
    const world = await setUp(db())
    const { ed, keeper, goats, vault } = world
    const bo = await make(ed, goats, { name: 'Bo' })
    const box = await make(keeper, vault, { name: 'Box' })
    const pip = await make(keeper, goats, { name: 'Pip', friends: [bo.id, box.id] })
    const files = await unzipped(await exported(ed))
    const path = 'content/goat/pip.md'
    files.set('content/goat/zoe.md', '---\nname: Zoe\nfriends: [bo.md]\n---\n')
    files.set(path, files.get(path)!.replace(/friends:.*\n(?: .*\n|- .*\n)*/, 'friends: [zoe.md]\n'))
    expect(files.get(path)).toContain('zoe.md')
    const { cards } = await sent(world, ed, await zipOf(files))
    const card = at(cards, path)
    expect(card.entry).toBe(pip.id)
    const [zoe] = card.changes!.map(each => (each.becomes as string[]).find(id => ![bo.id, box.id].includes(id)))
    expect(card.linked!.toSorted((a, b) => a.title.localeCompare(b.title))).toEqual([
      { id: bo.id, type: goats.id, title: 'Bo', trashed: false },
      { id: zoe, type: goats.id, title: 'Zoe', trashed: false },
    ])
    expect(JSON.stringify(cards)).not.toMatch(/"Box"/)
  })
})

onBothEngines('a change that links to what stays out', db => {
  test('is shown without that link, as it then comes in', async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    const pip = await make(ed, goats, { name: 'Pip' })
    const files = await unzipped(await exported(ed))
    const path = 'content/goat/pip.md'
    files.set('content/goat/zoe.md', '---\nname: Zoe\nweight: heavy\n---\n')
    files.set(path, files.get(path)!.replace(/^(name: .*)$/m, '$1\nweight: 3\nfriends: [zoe.md]'))
    const shown = await sent(world, ed, await zipOf(files))
    expect(at(shown.cards, 'content/goat/zoe.md').is).toBe('unreadable')
    expect(at(shown.cards, path).changes).toMatchObject([{ field: 'weight' }])
    expect(at(shown.cards, path).notices).toContain('Its links to entries that stay out are left out.')
    await brought(ed, shown)
    const { values } = await look(ed, pip)
    expect([values.weight, values.friends]).toEqual([3, undefined])
  })
})

test('the names on a page of cards take the same few queries, however many there are', async () => {
  const sqlite = new Counting(':memory:')
  const db = connect(new NodeSqliteDialect(sqlite))
  await update(db)
  const world = await setUp(db)
  const { sam, goats } = world
  const friends = []
  for (let i = 0; i < 12; i++) friends.push(await make(sam, goats, { name: `Goat ${i}` }))
  const files = await unzipped(await exported(sam))
  const counts = []
  for (const many of [2, 12]) {
    const some = new Map(files)
    for (let i = 0; i < many; i++) {
      const path = `content/goat/goat-${i}.md`
      some.set(path, some.get(path)!.replace(/^(name: .*)$/m, `$1\nfriends: [goat-${(i + 1) % 12}.md]`))
    }
    const shown = await sent(world, sam, await zipOf(some))
    expect(shown.counts.changed).toBe(many)
    expect(shown.cards.filter(each => each.linked?.length === 1)).toHaveLength(many)
    sqlite.asked = []
    await sam.ask('GET', `/imports/${shown.id}/cards?after=0`)
    counts.push(sqlite.asked.length)
  }
  expect(counts[1]).toBe(counts[0])
})
