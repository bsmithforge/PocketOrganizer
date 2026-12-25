// How many queries bringing a file back needs. What it adds to the log or takes out of it is done at once, so 30
// notes take as many as 3. A corrected note is written by itself, since each has its own marker to check.

import { expect, test } from 'vitest'
import { connect, update } from '../../src/server/data/database.ts'
import { NodeSqliteDialect } from '../../src/server/data/sqlite.ts'
import { setUpInstall } from './browser.ts'
import { Counting } from './counting.ts'

test('bringing a file back takes as many queries for 30 notes as for 3', async () => {
  const sqlite = new Counting(':memory:')
  const db = connect(new NodeSqliteDialect(sqlite))
  await update(db)
  const { owner } = await setUpInstall(db)
  const type = (
    await owner.ask('POST', '/types', {
      ...{ name: 'Thing', plural: 'Things', icon: 'star', color: 'blue', private: false },
      fields: [
        { name: 'Name', kind: 'text', title: true },
        { name: 'Weight', kind: 'number', running: true },
      ],
    })
  ).json
  const day = (i: number) => `2026-11-${String(1 + (i % 28)).padStart(2, '0')}`
  /** A thing with 40 notes, and its file. */
  const thing = async () => {
    const { id } = (await owner.ask('POST', '/entries', { type: type.id, values: { name: 'One' } })).json
    for (let i = 0; i < 40; i++) await owner.ask('POST', `/entries/${id}/log`, { text: `Note ${i}`, at: day(i) })
    return { id, file: (await owner.ask('GET', `/entries/${id}/file`)).text as string }
  }
  const count = async (id: string, file: string) => {
    const counts: number[] = []
    sqlite.asked = []
    const { json, status } = await owner.ask('POST', `/entries/${id}/file/preview`, { file })
    expect([status, json.mistakes]).toEqual([200, []])
    counts.push(sqlite.asked.filter(each => !/^(begin|commit|rollback)/i.test(each)).length)
    sqlite.asked = []
    const saved = await owner.ask('POST', `/entries/${id}/file`, { file, marker: json.marker })
    expect([saved.status, saved.codes]).toEqual([200, []])
    counts.push(sqlite.asked.filter(each => !/^(begin|commit|rollback)/i.test(each)).length)
    return { changes: json.changes.length, preview: counts[0]!, save: counts[1]! }
  }
  const added = (n: number) => async () => {
    const { id, file } = await thing()
    const lines = Array.from(
      { length: n },
      (_, i) => `  - { at: 2026-10-${String(1 + i).padStart(2, '0')}, text: New }`,
    )
    return count(id, file.replace('log:\n', `log:\n${lines.join('\n')}\n`))
  }
  const removed = (n: number) => async () => {
    const { id, file } = await thing()
    const items = file.split('\n').filter(line => line.startsWith('  - {'))
    return count(
      id,
      items.slice(0, n).reduce((left, line) => left.replace(`${line}\n`, ''), file),
    )
  }
  const corrected = (n: number) => async () => {
    const { id, file } = await thing()
    const items = file.split('\n').filter(line => line.startsWith('  - {'))
    return count(
      id,
      items.slice(0, n).reduce((left, line) => left.replace(line, line.replace(/text: Note/, 'text: Changed')), file),
    )
  }
  const [addedFew, addedMany] = [await added(3)(), await added(30)()]
  const [removedFew, removedMany] = [await removed(3)(), await removed(30)()]
  const [correctedFew, correctedMany] = [await corrected(3)(), await corrected(30)()]
  expect([addedFew.changes, addedMany.changes, removedMany.changes, correctedMany.changes]).toEqual([3, 30, 30, 30])
  expect(addedMany).toEqual({ ...addedFew, changes: 30 })
  expect(removedMany).toEqual({ ...removedFew, changes: 30 })
  expect(correctedMany.preview).toBe(correctedFew.preview)
  // Measured, and a little more, so that small changes don't break it. Saving reads the entry once more at the end,
  // so that Undo can tell whether anything changed since.
  expect([addedFew.preview, addedFew.save, removedFew.save]).toEqual([
    expect.toBeOneOf([14, 15, 16]),
    expect.toBeOneOf([41, 42, 43, 44]),
    expect.toBeOneOf([44, 45, 46, 47]),
  ])
  const each = (correctedMany.save - correctedFew.save) / 27
  expect(each, 'queries for each corrected note').toBeLessThanOrEqual(5)
  expect(Number.isInteger(each), 'the same for each corrected note').toBe(true)
  console.info(JSON.stringify({ addedFew, removedFew, correctedFew, correctedMany, each }))
})
