// What the preview of an import says is what bringing it in then does. One file that can't come in is a card of its
// own, with why, and never refuses the rest once someone has chosen.

import { expect, test } from 'vitest'
import { bringBack, download, logOf } from './as-file-tools.ts'
import { onBothEngines } from './engines.ts'
import { dropped, zipOf as folderOf } from './folder-tools.ts'
import { look, make, setUp } from './history-tools.ts'
import { brought, exported, sent, unzipped, zipOf } from './import-tools.ts'
import { setUp as setUpDocs } from './translating-tools.ts'

onBothEngines('the preview of an import', db => {
  test('says which names can’t be fields, and the rest comes in', async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    await make(ed, goats, { name: 'Pip' })
    const files = await unzipped(await exported(ed))
    const long = 'long '.repeat(150).trim()
    files.set('content/goat/ada.md', `---\nname: Ada\nmenu: {main: 1}\nnote: ${long}\nNote: Again\n---\n`)
    const shown = await sent(world, ed, await zipOf(files))
    expect(shown.types[0]!.unknown).toEqual([{ name: 'note', kind: 'long_text', count: 1 }])
    const card = shown.cards.find(each => each.path === 'content/goat/ada.md')!
    expect(card.notices).toEqual([
      '"menu" is left out, since it can’t be a field.',
      '"Note" is left out, since it is there twice.',
    ])
    await brought(ed, shown, { unknown: { goat: { note: 'keep' } } })
    const { items } = (await ed.ask('GET', `/entries?type=${goats.id}`)).json
    const ada = await look(
      ed,
      items.find((each: { title: string }) => each.title === 'Ada'),
    )
    expect(ada.extra.map(({ name, value }) => [name, value])).toEqual([['note', long]])
  })

  test('asks nothing about the names of a file that stays out', async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    await make(ed, goats, { name: 'Pip' })
    const files = await unzipped(await exported(ed))
    files.set('content/goat/ada.md', '---\nname: Ada\nweight: heavy\nnote: Hi\n---\n')
    const shown = await sent(world, ed, await zipOf(files))
    expect(shown.types[0]!.unknown).toEqual([])
    expect(shown.cards.map(each => [each.is, each.unknown])).toEqual([
      ['unreadable', undefined],
      ['same', undefined],
    ])
    expect(await brought(ed, shown)).toMatchObject({ added: 0 })
  })

  test('says what a field doesn’t take', async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    await make(ed, goats, { name: 'Pip' })
    const files = await unzipped(await exported(ed))
    files.set('content/goat/ada.md', `---\nname: Ada\nnick: ${'long '.repeat(150)}\n---\n`)
    files.set('content/goat/bo.md', '---\nname: Bo\n---\n')
    const shown = await sent(world, ed, await zipOf(files))
    expect(shown.cards.find(each => each.path === 'content/goat/ada.md')).toMatchObject({
      ...{ is: 'unreadable', mistakes: [{ field: 'nick', line: 3 }] },
    })
    expect(await brought(ed, shown)).toMatchObject({ added: 1 })
  })

  test('says what is wrong with the language of a file', async () => {
    const world = await setUpDocs(db())
    const { owner } = world
    await world.make({ name: 'About' })
    const files = await unzipped(await exported(owner))
    files.set('content/doc/zoo/en.md', '---\nname: Zoo\n---\n')
    files.set('content/doc/new/en.md', '---\nlanguage: en\nname: New\n---\n')
    const shown = await sent(world, owner, await zipOf(files))
    expect(shown.cards.find(each => each.path === 'content/doc/zoo/en.md')).toMatchObject({
      ...{ is: 'unreadable', mistakes: [{ code: 'required', field: 'language' }] },
    })
    expect(await brought(owner, shown)).toMatchObject({ added: 1 })
  })

  test('is quick about a picture that is written into a text', async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    await make(ed, goats, { name: 'Pip' })
    const files = await unzipped(await exported(ed))
    const picture = `![Ada](data:image/png;base64,${'iVBORw0KGgo'.repeat(40_000)})`
    files.set('content/goat/ada.md', `---\nname: Ada\n---\n[Pip](pip.md)\n\n${picture}\n`)
    const started = performance.now()
    const shown = await sent(world, ed, await zipOf(files))
    expect(shown.counts).toMatchObject({ added: 1, unreadable: 0 })
    expect(performance.now() - started).toBeLessThan(10_000)
  })

  test('leaves the files of other languages out of a type with one', async () => {
    const world = await setUp(db())
    const { sam, goats } = world
    const files = new Map([
      ['ada.fr.md', '---\nname: Adèle\n---\n'],
      ['bo.fr.md', '---\nname: Beau\n---\n'],
      ['bo.md', '---\nname: Bo\n---\n'],
    ])
    const shown = await dropped(world, sam, await folderOf(files, 'farm'), goats.id)
    expect(shown.place).toMatchObject({
      languages: [],
      refused: [{ message: '"Goats" are written in one language. Files in others stay out.' }],
    })
    expect(shown.cards).toMatchObject([{ is: 'added', title: 'Bo' }])
    await brought(sam, shown)
    expect((await sam.ask('GET', '/languages')).json.languages).toHaveLength(1)
  })

  test('gives new entries short names that are free, also when more than one is taken', async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    const files = await unzipped(await exported(ed))
    for (const name of ['Ada', 'Bo', 'Bo 2']) await make(ed, goats, { name })
    for (const name of ['ada', 'bo', 'bo-2'])
      files.set(
        `content/goat/${name}.md`,
        `---\nid: 019b0000-0000-7000-8000-00000000000${name.length}\nname: New ${name}\n---\n`,
      )
    const shown = await sent(world, ed, await zipOf(files))
    expect(shown.counts).toMatchObject({ added: 3, unreadable: 0 })
    await brought(ed, shown)
    const { items } = (await ed.ask('GET', `/entries?type=${goats.id}`)).json
    const keys = items.map((each: { key: string }) => each.key)
    expect([keys.length, new Set(keys).size]).toEqual([6, 6])
  })
})

onBothEngines('Undo of a note that a file corrected', db => {
  test('puts its words back, for an import and for one file', async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    const pip = await make(ed, goats, { name: 'Pip' })
    expect((await ed.ask('POST', `/entries/${pip.id}/log`, { text: 'Fed' })).status).toBe(201)
    const words = async () => (await logOf(ed, pip.id)).filter(each => !each.removed).map(each => each.text)
    const files = await unzipped(await exported(ed))
    const path = 'content/goat/pip.md'
    files.set(path, files.get(path)!.replace('Fed', 'Fed twice'))
    const shown = await sent(world, ed, await zipOf(files))
    expect(shown.cards.find(each => each.path === path)!.changes).toMatchObject([{ about: 'log' }])
    await brought(ed, shown)
    expect(await words()).toEqual(['Fed twice'])
    expect((await ed.ask('POST', `/imports/${shown.id}/undo`)).status).toBe(204)
    expect(await words()).toEqual(['Fed'])

    const file = (await download(ed, pip.id)).replace('Fed', 'Fed twice')
    const saved = await bringBack(ed, pip.id, file)
    expect((await ed.ask('POST', `/entries/${pip.id}/file/undo`, { undo: saved.json.undo })).status).toBe(200)
    expect(await words()).toEqual(['Fed'])
  })
})
