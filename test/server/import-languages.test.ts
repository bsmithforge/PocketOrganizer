// A folder in several languages, with some of them left out: what the preview counts, the type that is made, and what
// its entries hold and write back.

import { expect, test } from 'vitest'
import type { ImportPreview } from '../../src/shared/imports.ts'
import type { Browser } from './browser.ts'
import { setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { asJson, send } from './file-tools.ts'
import { brought } from './folder-again-tools.ts'
import { dropped, personOf, writtenBack, zipOf } from './folder-tools.ts'

const page = (title: string, more: string, text: string) => `---\ntitle: ${title}\n${more}---\n\n${text}\n`
const byFolder = new Map([
  ['en/guide/start.md', page('Start', 'order: 1\nsummary: First\n', 'Hello')],
  ['en/guide/next.md', page('Next', 'order: 2\nsummary: Then\n', 'More')],
  ['fr/guide/start.md', page('Début', 'order: 1\nsummary: Premier\nauteur: Zoé\n', 'Bonjour')],
  ['fr/guide/next.md', page('Suite', 'order: 2\nsummary: Puis\n', 'Encore')],
  ['fr/seul/page.md', page('Seul', '', 'Rien')],
])
const byName = new Map([
  ['start.md', page('Start', 'order: 1\n', 'Hello')],
  ['start.fr.md', page('Début', 'order: 1\n', 'Bonjour')],
])

onBothEngines('a folder in several languages', db => {
  async function start(files: Map<string, string>, also: string[] = []) {
    const place = await setUpInstall(db())
    const { owner } = place
    const languages = { languages: ['en', ...also], language: 'en' }
    expect((await owner.ask('PUT', '/languages', languages)).status).toBe(200)
    const zip = await zipOf(files, 'site')
    const shown = await dropped(place, owner, zip)
    const left = async (choices: object = {}) =>
      (await owner.ask('POST', `/imports/${shown.id}/choices`, { languages: false, ...choices })).json as ImportPreview
    return { ...place, zip, shown, left, place }
  }
  const counted = ({ types: [type] }: ImportPreview) =>
    type!.suggested!.fields.map(each => [each.key, each.files, each.perLanguage])
  const pages = async (who: Browser, type: string, language: string) => {
    const { items } = (await who.ask('GET', `/entries?type=${type}&language=${language}`)).json
    const read = []
    for (const { id } of items) read.push((await who.ask('GET', `/entries/${id}?language=${language}`)).json.values)
    return read.sort((a, b) => a.order - b.order)
  }

  test('comes in as one of one language, when that is all that is left and the place has no other', async () => {
    const { owner, zip, shown, left, place } = await start(byFolder)
    expect(shown.types[0]!.suggested!.languages).toEqual({ by: 'folder', codes: ['en', 'fr'] })
    expect(counted(shown)).toContainEqual(['summary', 4, true])
    const without = await left()
    expect(without.counts).toMatchObject({ added: 2, unreadable: 0 })
    expect(without.types[0]!.suggested).toMatchObject({ folders: ['guide'] })
    expect(without.types[0]!.suggested!.languages).toBeUndefined()
    expect(counted(without)).toEqual([
      ['title', 2, false],
      ['text', 2, false],
      ['order', 2, false],
      ['summary', 2, false],
    ])

    await brought(owner, without, { languages: false })
    const person = await personOf(db(), owner)
    const { type, out } = await writtenBack(db(), person)
    expect(type).toMatchObject({ languages: false, language: 'en', plural: 'Site' })
    expect((await owner.ask('GET', '/languages')).json.languages).toHaveLength(1)
    expect(await pages(owner, type.id, 'en')).toEqual([
      { title: 'Start', text: 'Hello', order: 1, summary: 'First' },
      { title: 'Next', text: 'More', order: 2, summary: 'Then' },
    ])
    // Its files go back out where they were, and the same folder finds its entries again.
    expect(out).toEqual(new Map([...byFolder].filter(([path]) => path.startsWith('en/'))))
    const again = await dropped(place, owner, zip, type.id)
    expect(again.counts).toMatchObject({ added: 0, changed: 0, same: 2, unreadable: 0 })
  })

  test('keeps its type in languages where the place has others, and knows what differs between them', async () => {
    const { owner, left, zip, place } = await start(byFolder, ['de'])
    const without = await left()
    expect(without.counts).toMatchObject({ added: 2, unreadable: 0 })
    expect(counted(without)).toEqual([
      ['title', 2, true],
      ['text', 2, true],
      ['order', 2, false],
      ['summary', 2, true],
    ])
    await brought(owner, without, { languages: false })
    const { type, out } = await writtenBack(db(), await personOf(db(), owner))
    expect(type).toMatchObject({ languages: true, language: 'en' })
    expect(await pages(owner, type.id, 'en')).toMatchObject([
      { title: 'Start', text: 'Hello', order: 1, summary: 'First' },
      { title: 'Next', text: 'More', order: 2, summary: 'Then' },
    ])
    expect([...out.keys()].sort()).toEqual(['en/guide/next.md', 'en/guide/start.md'])
    expect((await dropped(place, owner, zip, type.id)).place.lacking).toEqual(['fr'])
  })

  test('takes a file that says no language as one in the place’s own', async () => {
    const { owner, shown, left } = await start(byName)
    expect(shown.place.lacking).toEqual(['fr'])
    expect(shown.types[0]!.suggested!.languages).toEqual({ by: 'name', codes: ['en', 'fr'] })
    const without = await left()
    expect(counted(without)).toContainEqual(['order', 1, false])
    expect(without.types[0]!.suggested!.languages).toBeUndefined()
    await brought(owner, await left({ languages: true }))
    const { type, out } = await writtenBack(db(), await personOf(db(), owner))
    expect(await pages(owner, type.id, 'en')).toMatchObject([{ title: 'Start', text: 'Hello' }])
    expect(await pages(owner, type.id, 'fr')).toMatchObject([{ title: 'Début', text: 'Bonjour' }])
    expect(out).toEqual(byName)
  })

  test('says when two of its files are the same entry in the same language, and brings in the rest', async () => {
    const files = new Map(['a.md', 'a.mdx', 'b.md', 'b.en.md', 'c.md'].map(path => [path, page(path, '', 'Hello')]))
    const { owner, shown } = await start(files)
    expect(shown.counts).toMatchObject({ added: 1, unreadable: 2 })
    const wrong = shown.cards.flatMap(each => each.mistakes ?? [])
    expect(wrong.map(each => each.field).sort()).toEqual(['site/a.mdx', 'site/b.en.md'])
    expect(await brought(owner, shown)).toMatchObject({ added: 1 })
  })

  test('is refused with a reason when it has no Markdown files', async () => {
    const place = await setUpInstall(db())
    const zip = await zipOf(new Map([['a.txt', 'Hello']]), 'site')
    const refused = await send(place, place.owner, 'POST', '/imports', new Uint8Array(zip))
    expect([refused.status, (await asJson(refused)).errors[0].message]).toEqual([
      400,
      'There are no Markdown files in this folder.',
    ])
  })

  test('takes choices about what only the files that stay out have, and still refuses others', async () => {
    const { owner, shown, left } = await start(byFolder)
    const [{ key }] = shown.types as [ImportPreview['types'][number]]
    expect(shown.types[0]!.suggested!.folders).toEqual(['guide', 'seul'])
    const chosen = { shape: { [key]: { fields: { auteur: { name: 'Author' } }, leave: ['seul'] } } }
    expect((await left(chosen)).counts).toMatchObject({ added: 2 })
    const wrong = { languages: false, shape: { [key]: { fields: { nothing: { name: 'X' } }, leave: ['none'] } } }
    expect((await owner.ask('POST', `/imports/${shown.id}/choices`, wrong)).codes).toEqual([
      `unknown_name shape.${key}.fields.nothing`,
      `unknown_name shape.${key}.leave`,
    ])
  })

  test('can’t come in where none of its languages is here', async () => {
    const { left } = await start(new Map([...byFolder].map(([path, text]) => [path.replace(/^en/, 'es'), text])))
    const without = await left()
    expect(without.counts).toMatchObject({ added: 0, unreadable: 0 })
    expect(without.types[0]!.refused).toContainEqual({
      code: 'not_allowed',
      message: "Its files are in fr, which isn't here.",
    })
  })
})

onBothEngines('the name of a type made from a folder', db => {
  const named = async (...paths: string[]) => {
    const place = await setUpInstall(db())
    const files = new Map(paths.map(path => [path, page(path, '', 'Hello')]))
    return (await dropped(place, place.owner, await zipOf(files, 'content'))).types[0]!.plural
  }

  test('is that of the folder that holds its files', async () => {
    expect(await named('posts/one.md', 'posts/two.md')).toBe('Posts')
  })
  test('is that of the folder around one that has a page of its own', async () => {
    expect(await named('docs/home/_index.md', 'docs/home/versions.md')).toBe('Docs')
  })
  test('is still that of one with a page of its own, when none is around it', async () => {
    expect(await named('posts/_index.md', 'posts/one.md')).toBe('Posts')
  })
})
