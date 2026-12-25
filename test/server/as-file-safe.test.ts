// What bringing a file back must never lose, and what goes with what is deleted for good.

import { expect, test } from 'vitest'
import { bringBack, download, fullGoat, logOf, preview, withLine } from './as-file-tools.ts'
import { onBothEngines } from './engines.ts'
import { field, look, make, setField, setUp } from './history-tools.ts'

onBothEngines('an entry as a file', db => {
  test('without the copy, an item already here is kept, whoever the file says wrote it', async () => {
    const world = await setUp(db())
    const { ed, keeper } = world
    const goat = await fullGoat(world)
    const file = withLine(await download(ed, goat.id), '_version', null).replace(
      '{ at: 2026-12-02, by: Keeper, field: mood, value: Calm }',
      '{ at: 2026-12-02, by: Someone, field: mood, value: Calm }',
    )
    const before = await logOf(keeper, goat.id)
    expect((await preview(ed, goat.id, file)).changes).toEqual([])
    expect((await bringBack(ed, goat.id, file)).status).toBe(200)
    expect(await logOf(keeper, goat.id)).toEqual(before)
    expect((await look(keeper, goat)).values.mood).toBe('Calm')

    // A file written by hand and brought back twice adds its note once.
    const byHand = file.replace('log:\n', 'log:\n  - { at: 2026-12-20, text: Written by hand }\n')
    expect((await bringBack(ed, goat.id, byHand)).status).toBe(200)
    expect((await preview(ed, goat.id, byHand)).changes).toEqual([])
    expect((await bringBack(ed, goat.id, byHand)).status).toBe(200)
    const notes = (await logOf(keeper, goat.id)).filter(each => each.text === 'Written by hand')
    expect(notes).toHaveLength(1)
  })

  test('a name such as "toString" that the type does not know is asked about like any other', async () => {
    const world = await setUp(db())
    const { ed } = world
    const goat = await make(ed, world.goats, { name: 'Juniper' })
    const file = withLine(await download(ed, goat.id), 'toString', 'toString: Hay')
    expect((await preview(ed, goat.id, file)).unknown.map(each => each.name)).toEqual(['toString'])
    const unasked = await bringBack(ed, goat.id, file)
    expect([unasked.status, unasked.json.errors.map((each: { field: string }) => each.field)]).toEqual([
      400,
      ['unknown.toString'],
    ])
    expect((await bringBack(ed, goat.id, file, { unknown: { toString: 'keep' } })).status).toBe(200)
    expect((await look(ed, goat)).extra.map(each => [each.name, each.value])).toEqual([['toString', 'Hay']])
  })

  test('a field of its own that keeps every value is never renamed or taken out by a file', async () => {
    const world = await setUp(db())
    const { ed, keeper } = world
    const goat = await fullGoat(world)
    const file = await download(ed, goat.id)
    const steps = '  - { name: Steps, kind: number, running: true, value: 1200 }\n'
    const refused = [
      {
        code: 'invalid_value',
        line: 26,
        field: 'extra',
        message:
          '"Steps" keeps every value it was given, so a file can\'t rename it or take it out. Do that on the entry\'s page.',
      },
    ]
    const renamed = file.replace(steps, steps.replace('Steps', 'Paces'))
    expect((await preview(ed, goat.id, renamed)).mistakes).toEqual(refused)
    const gone = file.replace(steps, '').replace('  - { at: 2026-12-03, by: Keeper, field: Steps, value: 1200 }\n', '')
    expect((await preview(ed, goat.id, gone)).mistakes).toEqual(refused)
    expect((await ed.ask('POST', `/entries/${goat.id}/file`, { file: gone, marker: 'x' })).status).toBe(400)
    expect((await logOf(keeper, goat.id)).filter(each => each.value === 1200)).toHaveLength(1)
    expect((await look(keeper, goat)).extra.map(each => each.name)).toContain('Steps')

    // One that keeps nothing yet can go.
    const fresh = file.replace(steps, `${steps}  - { name: Laps, kind: number, running: true }\n`)
    expect((await bringBack(ed, goat.id, fresh)).status).toBe(200)
    expect(
      (await bringBack(ed, goat.id, await download(ed, goat.id).then(each => each.replace(/.*Laps.*\n/, '')))).status,
    ).toBe(200)
    expect((await look(keeper, goat)).extra.map(each => each.name)).not.toContain('Laps')
  })

  test('a preview is no good once the copy it was compared with is gone', async () => {
    const world = await setUp(db())
    const { ed } = world
    const goat = await fullGoat(world)
    const file = withLine(await download(ed, goat.id), 'nick', 'nick: Ed says')
    const seen = await preview(ed, goat.id, file)
    expect(seen.known).toBe(true)
    await db().deleteFrom('downloads').execute()
    const late = await ed.ask('POST', `/entries/${goat.id}/file`, { file, marker: seen.marker })
    expect(late.codes).toEqual(['changed'])
  })

  test('the copies that were given out go with what is deleted for good', async () => {
    const world = await setUp(db())
    const { sam, goats } = world
    const goat = await fullGoat(world)
    const copies = async () =>
      (await db().selectFrom('downloads').select('entry_id').execute()).map(each => each.entry_id)
    const fresh = async () => {
      await download(sam, goat.id)
      await download(sam, goat.a.id)
    }

    await fresh()
    const [item] = (await sam.ask('GET', `/entries/${goat.id}/log`)).json.items
    expect((await sam.ask('DELETE', `/entries/${goat.id}/log/${item.id}`)).status).toBeLessThan(300)
    expect((await sam.ask('POST', `/entries/${goat.id}/log/${item.id}/delete-for-good`)).status).toBeLessThan(300)
    expect(await copies()).toEqual([goat.a.id])

    await fresh()
    expect((await sam.ask('POST', `/files/${goat.photo}/delete-for-good`)).status).toBeLessThan(300)
    expect(await copies()).toEqual([goat.a.id])

    await fresh()
    const hidden = await setField(world, goats, 'Nick', { hidden: true })
    const nick = field(hidden, 'Nick').id
    const deleted = await sam.ask('DELETE', `/types/${goats.id}/fields/${nick}?marker=${hidden.marker}`)
    expect(deleted.status).toBeLessThan(300)
    expect(await copies()).toEqual([])
  })
})
