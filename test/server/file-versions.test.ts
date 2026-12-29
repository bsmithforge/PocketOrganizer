// What a file replaces stays in the earlier versions, also when the same person wrote it a moment ago.

import { expect, test } from 'vitest'
import type { Database } from '../../src/server/data/database.ts'
import type { StoryItem } from '../../src/shared/story.ts'
import { bringBack, download, withLine } from './as-file-tools.ts'
import type { Browser } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { edit, history, look, make, restore, setUp, version } from './history-tools.ts'
import { brought, exported, sent, unzipped, zipOf } from './import-tools.ts'
import { setUp as setUpDocs } from './translating-tools.ts'

/** How often a change of an entry is in the activity. */
const told = async (db: Database, entry: string) =>
  (
    await db
      .selectFrom('activity')
      .select('id')
      .where('subject', '=', entry)
      .where('action', '=', 'entry_changed')
      .execute()
  ).length

/** The fields that each change in the story names, the newest first. */
const edits = async (who: Browser, id: string) =>
  ((await who.ask('GET', `/entries/${id}/story`)).json.items as StoryItem[]).flatMap(each =>
    each.kind === 'edit' && !each.added ? [each.fields] : [],
  )

onBothEngines('what a file replaces', db => {
  /** Every way a file comes back, with the entry as it was when the file was given out. */
  const ways = {
    'one file': async (world: Awaited<ReturnType<typeof setUp>>, id: string, file: string) => {
      const { status, codes, json } = await bringBack(world.ed, id, file)
      expect([status, codes]).toEqual([200, []])
      return () => world.ed.ask('POST', `/entries/${id}/file/undo`, { undo: json.undo })
    },
    'an import': async (world: Awaited<ReturnType<typeof setUp>>, _: string, file: string) => {
      const files = await unzipped(await exported(world.ed))
      const path = [...files.keys()].find(each => each.endsWith('goat/pip.md'))!
      const shown = await sent(world, world.ed, await zipOf(files.set(path, file)))
      await brought(world.ed, shown)
      return () => world.ed.ask('POST', `/imports/${shown.id}/undo`)
    },
  }
  for (const [name, bring] of Object.entries(ways))
    test(`stays in the earlier versions, by ${name}, within the same half hour`, async () => {
      const world = await setUp(db())
      const { ed, goats } = world
      const { id } = await make(ed, goats, { name: 'Pip', nick: 'A' })
      await edit(ed, { id }, { nick: 'Written by hand' })
      expect(await history(ed, { id })).toMatchObject({ items: [{ kind: 'added' }] })
      expect(await told(db(), id)).toBe(0)

      const file = withLine(await download(ed, id), 'nick', 'nick: From the file')
        .replace('nick: From the file\n', 'nick: From the file\nweight: 3\nmood: Calm\n')
        .replace(/\n---\n/, '\nlog:\n  - { at: 2026-12-01, text: A note }\n---\n')
      const undo = await bring(world, id, file)
      // One version, however many saves the file took, and it is in the story and the activity.
      const { items } = await history(ed, { id })
      expect(items.map(each => [each.kind, each.changes.map(one => one.name)])).toEqual([
        ['changed', ['Nick', 'Weight']],
        ['added', []],
      ])
      expect((await version(ed, { id }, 1)).values.nick).toBe('Written by hand')
      expect(await edits(ed, id)).toEqual([['Nick', 'Weight']])
      expect(await told(db(), id)).toBe(1)

      // What the same person then writes goes on with it, as with anything they wrote.
      const taken = await look(ed, { id })
      expect((await undo()).status).toBeLessThan(300)
      expect((await look(ed, { id })).values).toMatchObject({ nick: 'Written by hand' })
      expect((await look(ed, { id })).values).not.toHaveProperty('weight')
      await bring(world, id, file)
      expect((await look(ed, { id })).values).toEqual(taken.values)
      await edit(ed, { id }, { nick: 'By hand again' })
      // A version that was taken back says nothing, so it isn't listed.
      expect((await history(ed, { id })).items).toHaveLength(2)
      expect(await told(db(), id)).toBe(2)
      await restore(ed, { id }, 1)
      expect((await look(ed, { id })).values.nick).toBe('Written by hand')
    })

  test('stays in each language, as one version each', async () => {
    const world = await setUpDocs(db())
    const { owner, make, save, read } = world
    const { id } = await make({ name: 'About', blurb: 'Us' })
    await save(id, { name: 'À propos', blurb: 'Nous' }, 'fr')
    const files = await unzipped(await exported(owner))
    for (const [path, text] of files) files.set(path, text.replace(/^blurb: (Us|Nous)$/m, 'blurb: $1, from a file'))
    await brought(owner, await sent(world, owner, await zipOf(files)))
    expect([(await read(id)).values.blurb, (await read(id, 'fr')).values.blurb]).toEqual([
      'Us, from a file',
      'Nous, from a file',
    ])
    const versions = async (language: string) =>
      (await owner.ask('GET', `/entries/${id}/history?language=${language}`)).json.items.map(
        (each: { changes: { name: string }[] }) => each.changes.map(one => one.name),
      )
    expect(await versions('en')).toEqual([['Blurb'], []])
    expect((await versions('fr'))[0]).toEqual(['Blurb'])
    expect(await versions('fr')).toHaveLength(2)
    expect(await told(db(), id)).toBe(1)
  })
})
