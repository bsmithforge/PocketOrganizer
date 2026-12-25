// What someone can't see stays out of sight, also by the ways round that the security review of step 12 found.

import { expect, test } from 'vitest'
import { newId } from '../../src/server/data/ids.ts'
import type { Log, LogItem } from '../../src/shared/log.ts'
import type { Story } from '../../src/shared/story.ts'
import type { Browser } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { edit, field, history, look, make, makeType, restore, setUp, version } from './history-tools.ts'

async function must<T>(asked: Promise<{ status: number; json: T; codes: string[] }>): Promise<T> {
  const { status, json, codes } = await asked
  if (status >= 300) throw new Error(`Refused: ${status} ${codes}`)
  return json
}
const write = (who: Browser, { id }: { id: string }, item: object) =>
  must<LogItem>(who.ask('POST', `/entries/${id}/log`, item))

onBothEngines('what someone can not see', db => {
  test('never comes in through what was put aside, even when a field or a field of its own is sent twice', async () => {
    const world = await setUp(db())
    const { sam, ed, goats, vault } = world
    const gold = await make(sam, vault, { name: 'Gold' })
    const friend = await make(ed, goats, { name: 'Friend' })
    const entry = await make(ed, goats, { nick: 'a' })
    const friends = field(goats, 'Friends').id
    const asides = (values: object, extra: object[] = []) => [{ id: newId(), values, extra }]
    const giveUp = async (values: object, extra: object[] = []) => {
      const given = asides(values, extra)
      await edit(ed, entry, {}, { asides: given })
      return given[0]!.id
    }

    // By its key and its ID: the first is kept, and nothing of the second.
    const twice = await giveUp({ friends: [friend.id], [friends]: [gold.id] })
    expect((await version(ed, entry, twice)).values.friends).toEqual([friend.id])
    const other = await giveUp({ nick: 'b', [friends]: [gold.id], friends: [friend.id] })
    expect((await version(ed, entry, other)).values).toEqual({ name: 'One', nick: 'b' })
    const mates = newId()
    const own = await giveUp({}, [
      { id: mates, name: 'Mates', kind: 'link', value: [friend.id] },
      { id: mates, name: 'Mates', kind: 'link', value: [gold.id] },
    ])
    expect((await version(ed, entry, own)).extra).toEqual([expect.objectContaining({ id: mates, value: [friend.id] })])

    // Bringing them back links to nothing that Ed was refused.
    for (const id of [twice, other, own]) await restore(ed, entry, id)
    const seen = await look(sam, entry)
    expect(seen.values.friends).toEqual([friend.id])
    expect(seen.extra).toEqual([expect.objectContaining({ name: 'Mates', value: [friend.id] })])
    expect(JSON.stringify(seen)).not.toContain(gold.id)
  })

  test('leaves no line in the log of a running link field that only leads there', async () => {
    const world = await setUp(db())
    const { sam, ed, goats, vault } = world
    const pens = await makeType(sam, {
      ...{ name: 'Pen', plural: 'Pens' },
      fields: [
        { name: 'Name', kind: 'text', title: true },
        { name: 'Mate', kind: 'link', running: true },
      ],
    })
    const gold = await make(sam, vault, { name: 'Gold' })
    const friend = await make(sam, goats, { name: 'Friend' })
    const pen = await make(sam, pens, { name: 'Pen' })
    await write(sam, pen, { field: 'mate', value: [friend.id], at: '2026-11-01' })
    await write(sam, pen, { field: 'mate', value: [gold.id], at: '2026-11-02' })
    // Emptied, which anyone may see.
    await write(sam, pen, { field: 'mate', value: [], at: '2026-11-03' })
    const days = async (who: Browser) =>
      (await must<Log>(who.ask('GET', `/entries/${pen.id}/log?field=mate`))).items.map(each => each.at)
    const readings = async (who: Browser) =>
      (await must<Story>(who.ask('GET', `/entries/${pen.id}/story?kind=reading`))).items.map(each =>
        each.kind === 'reading' ? each.item.at : each.kind,
      )
    expect(await days(sam)).toEqual(['2026-11-03', '2026-11-02', '2026-11-01'])
    expect(await days(ed)).toEqual(['2026-11-03', '2026-11-01'])
    expect(await readings(sam)).toEqual(['2026-11-03', '2026-11-02', '2026-11-01'])
    expect(await readings(ed)).toEqual(['2026-11-03', '2026-11-01'])
  })

  test('never offers to go back to a version that differs from now only there', async () => {
    const world = await setUp(db())
    const { sam, ed, keeper, goats, vault } = world
    const gold = await make(sam, vault, { name: 'Gold' })
    const friend = await make(sam, goats, { name: 'Friend' })
    const entry = await make(
      sam,
      goats,
      { friends: [friend.id] },
      { extra: [{ name: 'Mates', kind: 'link', value: [friend.id] }] },
    )
    const mates = { id: entry.extra[0]!.id, value: [friend.id, gold.id] }
    await edit(keeper, entry, { friends: [friend.id, gold.id] }, { extra: [mates] })
    const added = async (who: Browser) => version(who, entry, -1)
    // Ed sees only when it was added, which says what it says now.
    expect((await history(ed, entry)).items.map(each => each.kind)).toEqual(['added'])
    expect(await added(ed)).toMatchObject({ isNow: true, mayRestore: false })
    expect(await added(keeper)).toMatchObject({ isNow: false, mayRestore: true })
  })

  test('is not counted towards the most a note may link to', async () => {
    const world = await setUp(db())
    const { sam, ed, goats, vault } = world
    const gold = await make(sam, vault, { name: 'Gold' })
    const entry = await make(sam, goats, { name: 'Meeting' })
    const note = await write(sam, entry, { text: 'Met', links: [gold.id] })
    const others: string[] = []
    for (let i = 0; i < 50; i++) others.push((await make(sam, goats, { name: `To ${i}` })).id)
    const { status, json } = await ed.ask('PATCH', `/entries/${entry.id}/log/${note.id}`, {
      marker: note.marker,
      links: others,
    })
    expect(status).toBe(200)
    expect((json as LogItem).links).toEqual(others)
    const kept = (await must<Log>(sam.ask('GET', `/entries/${entry.id}/log`))).items[0]!
    expect(kept.links).toHaveLength(51)
    expect(kept.links).toContain(gold.id)
  })
})
