// What someone can't see stays out of their file and its preview, stays when they save a file, and comes back exactly
// with Undo.

import { expect, test } from 'vitest'
import { bringBack, download, logOf, preview } from './as-file-tools.ts'
import type { Browser } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { look, make, setUp } from './history-tools.ts'

onBothEngines('an entry as a file, with what someone cannot see', db => {
  test('a value that leads only to what someone cannot see is in none of their log, story, file or preview', async () => {
    const world = await setUp(db())
    const { ed, vi, keeper, goats, vault } = world
    const secret = await make(keeper, vault, { name: 'Secret' })
    const goat = await make(
      keeper,
      goats,
      { name: 'Juniper' },
      { extra: [{ name: 'Guard', kind: 'link', running: true }] },
    )
    const guard = goat.extra.find(each => each.name === 'Guard')!.id
    const say = async (body: object) =>
      expect((await keeper.ask('POST', `/entries/${goat.id}/log`, body)).status).toBe(201)
    await say({ field: guard, value: [secret.id], text: 'Moved to the classified project', at: '2026-12-10' })
    await say({ text: 'A note anyone may read', at: '2026-12-11' })
    expect(await download(keeper, goat.id)).toContain('Moved to the classified project')

    const seenBy = async (who: Browser) => [
      JSON.stringify(await logOf(who, goat.id)),
      JSON.stringify((await who.ask('GET', `/entries/${goat.id}/story`)).json),
      await download(who, goat.id),
    ]
    for (const who of [ed, vi])
      for (const each of await seenBy(who)) {
        expect(each).toContain('A note anyone may read')
        expect(each).not.toContain('classified')
      }

    // A file without its log takes out the note, and only that.
    const file = (await download(ed, goat.id)).replace(/log:\n(?: {2}.*\n)+/, '')
    const seen = await preview(ed, goat.id, file)
    expect(seen.changes.map(each => [each.about, (each.was as { text?: string } | undefined)?.text])).toEqual([
      ['log', 'A note anyone may read'],
    ])
    expect(JSON.stringify(seen)).not.toContain('classified')
    expect((await bringBack(ed, goat.id, file)).status).toBe(200)
    expect((await logOf(keeper, goat.id)).map(each => [each.text, Boolean(each.removed)])).toEqual([
      ['A note anyone may read', true],
      ['Moved to the classified project', false],
    ])
  })

  test('Undo puts back links and texts exactly, with what the one who saved cannot see', async () => {
    const world = await setUp(db())
    const { ed, keeper, goats, vault } = world
    const secret = await make(keeper, vault, { name: 'Secret' })
    const bo = await make(ed, goats, { name: 'Bo' })
    const goat = await make(
      keeper,
      goats,
      { name: 'Juniper', friends: [secret.id, bo.id], body: `Ask [the vault](entry:${secret.id}) first.` },
      { extra: [{ name: 'Mates', kind: 'link', value: [bo.id, secret.id] }] },
    )
    const before = await look(keeper, goat)
    const file = await download(ed, goat.id)
    expect(file).toContain('Ask the vault first.')
    const changed = file
      .replace(/ {2}- \{ name: Mates.*\n/, '')
      .replace(/^extra:\n(?=\S)/m, '')
      .replace('friends: [goat/bo]', 'friends: []')
      .replace('Ask the vault first.', 'Ask first.')
    const saved = await bringBack(ed, goat.id, changed)
    expect(saved.status).toBe(200)
    const after = await look(keeper, goat)
    expect([after.extra, after.values.body, after.values.friends]).toEqual([[], 'Ask first.', [secret.id]])

    expect((await ed.ask('POST', `/entries/${goat.id}/file/undo`, { undo: saved.json.undo })).status).toBe(200)
    const back = await look(keeper, goat)
    expect([back.extra, back.values]).toEqual([before.extra, before.values])
  })
})
