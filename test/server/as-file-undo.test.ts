// Undo of a file that was saved: everything it changed goes back at once, for whoever saved it, unless something
// changed since.

import { expect, test } from 'vitest'
import type { Database } from '../../src/server/data/database.ts'
import { bringBack, download, logOf, preview, withLine } from './as-file-tools.ts'
import type { Browser } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { editorWith, setUp } from './sends-tools.ts'

async function setUpPost(db: Database) {
  const world = await setUp(db)
  const { owner, make, write, plan, blog, social, mark, option } = world
  const post = await make({ name: 'Hello', summary: 'Short', body: 'The **text**', code: 'A1', mood: option('Happy') })
  await write(post.id, { name: 'Bonjour', code: 'B1' }, 'fr')
  await plan(owner, post.id, 'en', blog.id, { planned: '2026-12-29T11:00:00Z' })
  await plan(owner, post.id, 'en', social.id, { going: false })
  await mark(post.id, 'en', blog.id, { anyway: true, at: '2026-12-20T09:00:00Z' })
  for (const [text, at] of [
    ['First', '2026-12-20'],
    ['Second', '2026-12-21'],
  ])
    await owner.ask('POST', `/entries/${post.id}/log`, { text, at })
  /** Everything a file can change, as the app shows it. */
  const all = async (who: Browser = owner) => ({
    en: (await who.ask('GET', `/entries/${post.id}`)).json.values,
    fr: (await who.ask('GET', `/entries/${post.id}?language=fr`)).json.values,
    extra: (await who.ask('GET', `/entries/${post.id}`)).json.extra,
    log: await logOf(who, post.id),
    // When each cell last changed, and its marker, move on.
    grid: (await world.gridOf(who, post.id)).releases.map(({ changed: _, marker: __, ...each }) => each),
    sent: (await world.sends(post.id, 'en', blog.id)).map(each => [each.at, each.link]),
  })
  return { ...world, post, all }
}

/** A file that changes a value, a field of its own, the log, where it goes and what was sent. */
const changed = (file: string) =>
  withLine(withLine(file, 'code', 'code: A2'), 'mood', 'mood: Sad')
    .replace('releases:\n', 'extra:\n  - { name: Colour, kind: text, value: Red }\nreleases:\n')
    .replace('  Social:\n    going: false\n', '  Social:\n    planned: 2027-01-04\n')
    .replace('    sent:\n', '    sent:\n      - { at: 2026-12-22 10:00, link: https://blog.example/again }\n')
    .replace(/log:\n {2}- .*Second.*\n/, 'log:\n  - { at: 2026-12-23, text: Third }\n')
    .replace('text: First }', "text: 'First, better' }")

onBothEngines('undo of a file that was saved', db => {
  test('takes back everything it changed, at once', async () => {
    const world = await setUpPost(db())
    const { owner, post, all } = world
    const before = await all()
    const file = changed(await download(owner, post.id))
    const parts = (await preview(owner, post.id, file)).changes.map(each => each.part)
    const saved = await bringBack(owner, post.id, file)
    expect([saved.status, saved.codes, saved.json.count, parts.length]).toEqual([200, [], 8, 8])
    const after = await all()
    expect(after.en.code).toBe('A2')
    expect(after.extra.map((each: { name: string }) => each.name)).toEqual(['Colour'])
    expect(after.log.map(each => [each.text, Boolean(each.removed)])).toEqual([
      ['Third', false],
      ['Second', true],
      ['First, better', false],
    ])
    expect(after.sent).toHaveLength(2)

    const undone = await owner.ask('POST', `/entries/${post.id}/file/undo`, { undo: saved.json.undo })
    expect([undone.status, undone.codes]).toEqual([200, []])
    expect(undone.json.values.code).toBe('A1')
    const now = await all()
    expect({ ...now, log: now.log.map(each => [each.text, each.at, Boolean(each.removed)]) }).toEqual({
      ...before,
      log: [['Third', expect.any(String), true], ...before.log.map(each => [each.text, each.at, false])],
    })
    // Only once.
    expect((await owner.ask('POST', `/entries/${post.id}/file/undo`, { undo: saved.json.undo })).status).toBe(404)
  })

  test('takes back what a file brought in another language', async () => {
    const world = await setUpPost(db())
    const { owner, post, all } = world
    const before = await all()
    const fr = withLine(await download(owner, post.id, 'fr'), 'name', 'name: Salut')
    const saved = await bringBack(owner, post.id, fr)
    expect([saved.status, saved.json.count]).toEqual([200, 1])
    expect((await all()).fr.name).toBe('Salut')
    const undone = await owner.ask('POST', `/entries/${post.id}/file/undo`, {
      undo: saved.json.undo,
      language: 'fr',
    })
    expect([undone.status, undone.json.values.name]).toEqual([200, 'Bonjour'])
    expect(await all()).toEqual(before)
  })

  test('is refused once anything changed since, and is only for whoever saved it', async () => {
    const world = await setUpPost(db())
    const { owner, post, write, add } = world
    const file = withLine(await download(owner, post.id), 'code', 'code: A2')
    const saved = await bringBack(owner, post.id, file)
    const other = await add('Pat', editorWith([]))
    const theirs = await other.ask('POST', `/entries/${post.id}/file/undo`, { undo: saved.json.undo })
    expect([theirs.status, theirs.codes]).toEqual([404, ['not_found']])
    await write(post.id, { summary: 'Longer' })
    const late = await owner.ask('POST', `/entries/${post.id}/file/undo`, { undo: saved.json.undo })
    expect([late.status, late.codes]).toEqual([409, ['changed']])
    expect((await owner.ask('GET', `/entries/${post.id}`)).json.values).toMatchObject({ code: 'A2', summary: 'Longer' })
  })

  test('a file that changes nothing gives nothing to undo', async () => {
    const world = await setUpPost(db())
    const { owner, post } = world
    const saved = await bringBack(owner, post.id, await download(owner, post.id))
    expect([saved.status, saved.json]).toMatchObject([200, { count: 0 }])
    expect(saved.json.undo).toBeUndefined()
  })
})
