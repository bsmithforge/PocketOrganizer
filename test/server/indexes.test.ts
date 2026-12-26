// Deleting an entry, a note or a file also deletes, or checks, every row that refers to it. Without an index for that,
// SQLite reads the whole table for each one deleted, so deleting many takes as long as their number times the table.
// The log was found by its place alone that way, and Undo of 10,000 entries took half a minute.

import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vitest'
import { connect, update } from '../../src/server/data/database.ts'
import { NodeSqliteDialect } from '../../src/server/data/sqlite.ts'

/** What is deleted many at a time. */
const deletedInBulk = ['entries', 'log', 'files', 'versions', 'revisions', 'releases', 'sends', 'collections']

test('what refers to something deleted many at a time is found through an index, not by its place alone', async () => {
  const sqlite = new DatabaseSync(':memory:')
  await update(connect(new NodeSqliteDialect(sqlite)))
  const tables = sqlite.prepare(`select name from sqlite_master where type = 'table'`).all() as { name: string }[]
  const slow: string[] = []
  // A place's logo is a file, and there is one row for each place, so reading all of them is quick.
  for (const { name } of tables.filter(each => each.name !== 'brands')) {
    const references = sqlite.prepare(`pragma foreign_key_list("${name}")`).all() as {
      id: number
      table: string
      from: string
    }[]
    for (const columns of Map.groupBy(references, each => each.id).values()) {
      if (!deletedInBulk.includes(columns[0]!.table)) continue
      const from = columns.map(each => each.from)
      const where = from.map(each => `"${each}" = ?`).join(' and ')
      const plan = (
        sqlite.prepare(`explain query plan select 1 from "${name}" where ${where}`).all(...from.map(() => '')) as {
          detail: string
        }[]
      )
        .map(each => each.detail)
        .join(' ')
      // Such as "SEARCH log USING INDEX log_of_entry (entry_id=?)".
      const by = /USING (?:COVERING )?INDEX \S+ \((.+)\)/.exec(plan)?.[1]?.split(' AND ') ?? []
      if (!by.some(each => !each.startsWith('brand_id'))) slow.push(`${name} (${from.join(', ')}): ${plan}`)
    }
  }
  expect(slow).toEqual([])
})
