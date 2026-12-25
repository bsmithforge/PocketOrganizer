// An entry as a file, for a type that writes every language in one file: the first language first, then what differs
// in each other one, and the text of each after the first.

import { expect, test } from 'vitest'
import type { Database } from '../../src/server/data/database.ts'
import type { EntryType } from '../../src/shared/types.ts'
import { bringBack, download, preview, withLine } from './as-file-tools.ts'
import { onBothEngines } from './engines.ts'
import { setUp } from './sends-tools.ts'

/** A post in English and French, as in each language's file, with its type writing every language in one file. */
async function setUpPost(db: Database) {
  const world = await setUp(db)
  const { owner, make, write, plan, blog, social, mark, option, author } = world
  const ada = await make({ name: 'Ada', bio: 'Writes' }, author)
  const values = { name: 'Hello', summary: 'Short', body: 'The **text**', code: 'A1', mood: option('Happy') }
  const post = await make({ ...values, note: 'mine', authors: [ada.id] })
  await write(post.id, { name: 'Bonjour', body: 'Le **texte**', code: 'B1' }, 'fr')
  await plan(owner, post.id, 'en', blog.id, { planned: '2026-12-29T11:00:00Z' })
  await plan(owner, post.id, 'fr', social.id, { going: false })
  await mark(post.id, 'fr', blog.id, { anyway: true, link: 'https://blog.example/bonjour', at: '2026-12-20T09:00:00Z' })
  const together = async (layout: string) => {
    const now = (await owner.ask('GET', `/types/${world.article.id}`)).json as EntryType
    return owner.ask('PATCH', `/types/${now.id}`, { marker: now.marker, languageFiles: layout })
  }
  expect((await together('first_language_first')).json.languageFiles).toBe('first_language_first')
  return { ...world, post, ada, together }
}

onBothEngines('an entry as a file with every language', db => {
  test('goes out as one file, whichever language is read, and comes back unchanged', async () => {
    const world = await setUpPost(db())
    const { owner, post } = world
    const file = await download(owner, post.id)
    expect(await download(owner, post.id, 'fr')).toBe(file)
    const got = await owner.ask('GET', `/entries/${post.id}/file?language=fr`)
    expect(got.headers.get('content-disposition')).toContain('hello.md')
    expect(file.replace(/_version: "?\w+"?/, '_version: <version>').replace(post.id, '<id>')).toBe(`---
type: article
id: <id>
key: hello
language: en
name: Hello
summary: Short
code: A1
mood: Happy
note: mine
authors: [author/ada]
releases:
  Blog:
    planned: 2026-12-29 12:00
fr:
  name: Bonjour
  code: B1
  releases:
    Blog:
      sent:
        - { at: 2026-12-20 10:00, by: Sam, link: https://blog.example/bonjour }
    Social:
      going: false
_version: <version>
---

The **text**

<!-- language: fr -->

Le **texte**
`)
    const before = [
      (await owner.ask('GET', `/entries/${post.id}`)).json,
      (await owner.ask('GET', `/entries/${post.id}?language=fr`)).json,
      await world.gridOf(owner, post.id),
    ]
    const seen = await preview(owner, post.id, file)
    expect(seen).toMatchObject({ mistakes: [], changes: [], notices: [], known: true })
    expect(seen.language).toBeUndefined()
    expect(seen.downloaded).toMatch(/^20\d\d-/)
    const saved = await bringBack(owner, post.id, file)
    expect([saved.status, saved.json.count, saved.json.undo]).toEqual([200, 0, undefined])
    expect([
      (await owner.ask('GET', `/entries/${post.id}`)).json,
      (await owner.ask('GET', `/entries/${post.id}?language=fr`)).json,
      await world.gridOf(owner, post.id),
    ]).toEqual(before)
  })

  test('changes each language as its part of the file says, and says which', async () => {
    const world = await setUpPost(db())
    const { owner, post, blog, social } = world
    const file = withLine(await download(owner, post.id), 'code', 'code: A2')
      .replace('  name: Bonjour\n', '  name: Salut\n')
      .replace('    Social:\n      going: false\n', '    Social:\n      planned: 2027-01-05\n')
      .replace('Le **texte**', 'Le **nouveau** texte')
      .replace('mood: Happy\n', 'mood: Sad\n')
    const seen = await preview(owner, post.id, file)
    expect(seen.mistakes).toEqual([])
    expect(seen.changes.map(each => [each.part, each.language])).toEqual([
      ['value:code', 'en'],
      ['value:mood', undefined],
      ['fr:value:name', 'fr'],
      ['fr:value:body', 'fr'],
      [`fr:release:${social.id}`, 'fr'],
    ])
    const saved = await bringBack(owner, post.id, file)
    expect([saved.status, saved.json.count]).toEqual([200, 5])
    const en = (await owner.ask('GET', `/entries/${post.id}`)).json
    const fr = (await owner.ask('GET', `/entries/${post.id}?language=fr`)).json
    expect([en.values.code, en.values.name, fr.values.name, fr.values.code, fr.values.body]).toEqual([
      'A2',
      'Hello',
      'Salut',
      'B1',
      'Le **nouveau** texte',
    ])
    expect(fr.values.mood).toBe(world.option('Sad'))
    const grid = await world.gridOf(owner, post.id)
    const cell = (language: string, channel: string) =>
      grid.releases.find(each => each.language === language && each.channel === channel)
    expect(cell('fr', social.id)).toMatchObject({ going: true, planned: { day: '2027-01-05' } })
    expect(cell('en', blog.id)).toMatchObject({ planned: { day: '2026-12-29' } })
  })

  test('a language the file leaves out stays as it is, and one it adds is added', async () => {
    const world = await setUpPost(db())
    const { owner, post } = world
    const file = await download(owner, post.id)
    const withoutFrench = file.replace(/fr:\n(?: {2}.*\n)+/, '').replace(/\n\n<!-- language: fr -->\n\n.*\n/, '\n')
    expect(withoutFrench).not.toContain('Bonjour')
    // Without groups, it is a file of the first language alone.
    expect((await preview(owner, post.id, withoutFrench)).changes).toEqual([])
  })

  test('a language with nothing yet has its place, empty, ready to be written in', async () => {
    const world = await setUpPost(db())
    const { owner, make } = world
    const plain = await make({ name: 'Plain', body: 'Words', code: 'C1' })
    const file = await download(owner, plain.id)
    expect(file).toMatch(/\nfr:\n_version: \S+\n---\n\nWords\n\n<!-- language: fr -->\n$/)
    expect(await preview(owner, plain.id, file)).toMatchObject({ mistakes: [], changes: [], notices: [] })
    const french = file
      .replace('\nfr:\n', '\nfr:\n  name: Simple\n')
      .replace(/<!-- language: fr -->\n$/, '<!-- language: fr -->\n\nDes mots\n')
    const seen = await preview(owner, plain.id, french)
    expect(seen.changes.map(each => each.part)).toEqual(['fr:value:name', 'fr:value:body'])
    // Taken out again, the French stays as it is, and the file is still known by the copy it was made from.
    const english = withLine(
      file.replace('\nfr:\n', '\n').replace(/\n\n<!-- language: fr -->\n$/, '\n'),
      'code',
      'code: C2',
    )
    expect(await preview(owner, plain.id, english)).toMatchObject({
      ...{ mistakes: [], notices: [], otherLayout: 'each_language' },
      changes: [expect.objectContaining({ part: 'value:code' })],
    })
  })

  test('a mistake in any language is named on its line', async () => {
    const world = await setUpPost(db())
    const { owner, post } = world
    const file = await download(owner, post.id)
    const mistakes = async (changed: string) =>
      (await preview(owner, post.id, changed)).mistakes.map(each => [each.line, each.message])
    expect(await mistakes(withLine(file, 'language', 'language: fr'))).toEqual([
      [5, 'This file writes its languages in two ways at once.'],
    ])
    expect(await mistakes(withLine(file, 'language', null))).toEqual([
      [2, 'Say which language it is in, such as "language: en".'],
    ])
    expect(
      await mistakes(
        file.replace('  name: Bonjour\n', '  name: Bonjour\n  mood: Sad\n  log: []\n  colour: Red\n  Name: Encore\n'),
      ),
    ).toEqual([
      [17, '"Mood" is the same in every language, so it is written once, above "fr".'],
      [18, '"log" is written once, above "fr".'],
      [19, 'There is no field "colour" that differs by language.'],
      [20, '"Name" is there twice.'],
    ])
    expect(await mistakes(file.replace('<!-- language: fr -->', '<!-- language: de -->'))).toEqual([
      [29, 'There is no other language "de" here.'],
    ])
    expect(await mistakes(file.replace(/fr:\n(?: {2}.*\n)+/, 'fr: Bonjour\n'))).toEqual([
      [15, '"fr" holds the fields that differ in that language, each by its name.'],
    ])
    expect(await mistakes(file.replace('  code: B1\n', '  code: [a, b]\n'))).toEqual([
      [17, expect.stringContaining('Code')],
    ])
  })

  test('a file in the other layout is read all the same, and says so', async () => {
    const world = await setUpPost(db())
    const { owner, post, together } = world
    const whole = await download(owner, post.id)
    expect((await together('each_language')).status).toBe(200)
    const fr = await download(owner, post.id, 'fr')
    expect(fr).toContain('language: fr')
    expect(await preview(owner, post.id, whole)).toMatchObject({
      otherLayout: 'first_language_first',
      changes: [],
      mistakes: [],
    })
    expect(await together('first_language_first')).toMatchObject({ status: 200 })
    const seen = await preview(owner, post.id, withLine(fr, 'name', 'name: Salut'))
    expect(seen).toMatchObject({ otherLayout: 'each_language', language: 'fr', mistakes: [] })
    expect(seen.changes.map(each => [each.part, each.language])).toEqual([['value:name', undefined]])
  })

  test('a clash in another language is chosen by its own part', async () => {
    const world = await setUpPost(db())
    const { owner, post, write } = world
    const file = (await download(owner, post.id)).replace('  name: Bonjour\n', '  name: Salut\n')
    await write(post.id, { name: 'Coucou' }, 'fr')
    const seen = await preview(owner, post.id, file)
    expect(seen.changes).toMatchObject([{ part: 'fr:value:name', clash: true, was: 'Coucou', becomes: 'Salut' }])
    expect((await bringBack(owner, post.id, file)).codes).toEqual(['required keep.fr:value:name'])
    expect((await bringBack(owner, post.id, file, { keep: { 'value:name': 'file' } })).codes).toEqual([
      'required keep.fr:value:name',
      'unknown_name keep.value:name',
    ])
    expect((await bringBack(owner, post.id, file, { keep: { 'fr:value:name': 'file' } })).status).toBe(200)
    expect((await owner.ask('GET', `/entries/${post.id}?language=fr`)).json.values.name).toBe('Salut')
  })

  test('the setting is refused while a field is called like a language, and the other way works', async () => {
    const world = await setUpPost(db())
    const { owner, together, retype } = world
    expect((await together('each_language')).status).toBe(200)
    await retype(world.article, fields => [...fields, { name: 'French', key: 'fr', kind: 'text' }])
    const refused = await together('first_language_first')
    expect([refused.status, refused.json.errors[0].message]).toEqual([
      400,
      '"French" is called like a language, so every language can\'t be in one file.',
    ])
    const type = (await owner.ask('GET', `/types/${world.article.id}`)).json as EntryType
    expect(type.languageFiles).toBeUndefined()
  })
})
