// An entry as a file, for a type with languages and where it goes: one file for each language.

import { expect, test } from 'vitest'
import type { Database } from '../../src/server/data/database.ts'
import { bringBack, download, preview, withLine } from './as-file-tools.ts'
import { onBothEngines } from './engines.ts'
import { editorWith, setUp } from './sends-tools.ts'

/** A post in English and French, planned for the blog, not going to social media in French, and sent once. */
async function setUpPost(db: Database) {
  const world = await setUp(db)
  const { owner, make, write, plan, blog, social, mark, option, author } = world
  const ada = await make({ name: 'Ada', bio: 'Writes' }, author)
  const values = { name: 'Hello', summary: 'Short', body: 'The **text**', code: 'A1', mood: option('Happy') }
  const post = await make({ ...values, note: 'mine', authors: [ada.id] })
  await write(post.id, { name: 'Bonjour', body: 'Le **texte**', code: 'B1' }, 'fr')
  await plan(owner, post.id, 'en', blog.id, { planned: '2026-12-29T11:00:00Z' })
  await plan(owner, post.id, 'en', social.id, { planned: '2026-12-30', hold: true, text: 'Short words' })
  await plan(owner, post.id, 'fr', social.id, { going: false })
  const sent = await mark(post.id, 'fr', blog.id, { anyway: true, link: 'https://blog.example/bonjour', note: 'Went' })
  return { ...world, post, ada, sent }
}

onBothEngines('an entry as a file in each language', db => {
  test('each language goes out and comes back unchanged, and holds only what is its own', async () => {
    const world = await setUpPost(db())
    const { owner, post, sent } = world
    const en = await download(owner, post.id)
    const fr = await download(owner, post.id, 'fr')
    expect(en.replace(/_version: "?\w+"?/, '_version: <version>').replace(post.id, '<id>')).toBe(`---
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
  Social:
    planned: 2026-12-30
    hold: true
    text: Short words
_version: <version>
---

The **text**
`)
    const sentAt = sent.at.slice(0, 19).replace('T', ' ')
    expect(fr).toContain(`---
type: article
id: ${post.id}
language: fr
name: Bonjour
code: B1
releases:
  Blog:
    sent:
      - { at: `)
    expect(fr).toContain('by: Sam, link: https://blog.example/bonjour, note: Went }\n  Social:\n    going: false\n')
    expect(sentAt).toMatch(/^\d{4}-/)

    const before = [(await owner.ask('GET', `/entries/${post.id}`)).json, await world.gridOf(owner, post.id)]
    for (const [file, language] of [
      [en, 'en'],
      [fr, 'fr'],
    ] as const) {
      expect(await preview(owner, post.id, file)).toMatchObject({ language, mistakes: [], changes: [], notices: [] })
      expect((await bringBack(owner, post.id, file)).status).toBe(200)
    }
    expect([(await owner.ask('GET', `/entries/${post.id}`)).json, await world.gridOf(owner, post.id)]).toEqual(before)
  })

  test('a file in another language changes only that language, and where it goes in it', async () => {
    const world = await setUpPost(db())
    const { owner, post, blog, social } = world
    const fr = withLine(withLine(await download(owner, post.id, 'fr'), 'name', 'name: Salut'), 'code', 'code: C1')
      .replace('    going: false\n', '    planned: 2027-01-05 12:00\n')
      .replace('    sent:\n', '    sent:\n      - { at: 2026-12-24 10:00, link: https://blog.example/encore }\n')
    const seen = await preview(owner, post.id, fr)
    expect(seen.mistakes).toEqual([])
    expect(seen.changes.map(each => [each.about, each.part])).toEqual([
      ['value', 'value:name'],
      ['value', 'value:code'],
      ['sent', `sent:${blog.id}:2026-12-24 10:00`],
      ['release', `release:${social.id}`],
    ])
    expect((await bringBack(owner, post.id, fr)).status).toBe(200)
    expect((await owner.ask('GET', `/entries/${post.id}?language=fr`)).json.values).toMatchObject({
      name: 'Salut',
      code: 'C1',
    })
    expect((await owner.ask('GET', `/entries/${post.id}`)).json.values).toMatchObject({ name: 'Hello', code: 'A1' })
    const grid = await world.gridOf(owner, post.id)
    const cell = (language: string, channel: string) =>
      grid.releases.find(each => each.language === language && each.channel === channel)
    expect(cell('fr', social.id)).toMatchObject({
      going: true,
      planned: { at: '2027-01-05T11:00:00.000Z', day: '2027-01-05' },
    })
    expect(cell('en', social.id)).toMatchObject({ planned: { day: '2026-12-30' }, hold: true })
    const sends = await world.sends(post.id, 'fr', blog.id)
    expect(sends.map(each => [each.at, each.link, each.added.by.name])).toEqual([
      [expect.any(String), 'https://blog.example/bonjour', 'Sam'],
      ['2026-12-24T09:00:00.000Z', 'https://blog.example/encore', 'Sam'],
    ])
  })

  test('what was sent can be added to, but not changed or taken out', async () => {
    const world = await setUpPost(db())
    const { owner, post } = world
    const fr = await download(owner, post.id, 'fr')
    const messages = async (file: string) => (await preview(owner, post.id, file)).mistakes.map(each => each.message)
    expect(await messages(fr.replace('note: Went }', 'note: Went badly }'))).toEqual([
      "What was sent can't be changed from a file. Change it where it goes, on the entry's page.",
    ])
    expect(await messages(fr.replace(/ {4}sent:\n.*\n/, ''))).toEqual([
      expect.stringMatching(/^What was sent can't be taken out from a file\. Blog keeps its send of \d{4}-/),
    ])
    expect(await messages(fr.replace(/ {2}Blog:\n {4}sent:\n.*\n/, ''))).toEqual([
      "What was sent can't be taken out from a file. Blog keeps what went out.",
    ])
    expect(await messages(fr.replace('    sent:\n', '    sent:\n      - { at: 2099-01-01 10:00 }\n'))).toEqual([
      "It can't have gone out later than now. Plan it instead.",
    ])
  })

  test('a time with an offset keeps its moment, and says what it is here', async () => {
    const world = await setUpPost(db())
    const { owner, post } = world
    const en = (await download(owner, post.id)).replace('planned: 2026-12-29 12:00', 'planned: 2026-12-31T09:30-05:00')
    const seen = await preview(owner, post.id, en)
    expect(seen.notices).toEqual([
      'Written as 09:30 at -05:00, which is 15:30 in Europe/Paris. It is kept at that moment, in Europe/Paris time.',
    ])
    expect(seen.changes.map(each => each.becomes)).toEqual([
      { going: true, planned: '2026-12-31 15:30', hold: false, text: null },
    ])
  })

  test('a file has to say its language, one the place has, and someone has to be allowed to plan', async () => {
    const world = await setUpPost(db())
    const { owner, post, add } = world
    const fr = await download(owner, post.id, 'fr')
    const mistakes = async (file: string, who = owner) =>
      (await preview(who, post.id, file)).mistakes.map(each => [each.field, each.line, each.message])
    expect(await mistakes(withLine(fr, 'language', null))).toEqual([
      ['language', 2, 'Say which language it is in, such as "language: fr".'],
    ])
    expect(await mistakes(withLine(fr, 'language', 'language: de'))).toEqual([
      ['language', 4, 'There is no language "de" here.'],
    ])
    expect(await mistakes(fr.replace('Social:\n    going: false', 'LinkedIn:\n    going: false'))).toEqual([
      ['releases.LinkedIn', 11, 'There is no channel called "LinkedIn".'],
    ])
    const pat = await add('Pat', editorWith([]))
    const theirs = await download(pat, post.id)
    expect(await mistakes(theirs.replace('planned: 2026-12-29 12:00', 'planned: 2026-12-31 12:00'), pat)).toEqual([
      ['releases.Blog', 13, "You don't have permission to plan, hold or record what is sent."],
    ])
  })
})
