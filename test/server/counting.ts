// Counts the queries that a request needs.

import { DatabaseSync } from 'node:sqlite'

/** A database that writes down every query it is asked. */
export class Counting extends DatabaseSync {
  asked: string[] = []
  override prepare(sql: string) {
    const statement = super.prepare(sql)
    for (const how of ['all', 'run', 'get', 'iterate'] as const) {
      const original = statement[how].bind(statement) as (...values: never[]) => unknown
      Object.assign(statement, {
        [how]: (...values: never[]) => {
          this.asked.push(sql)
          return original(...values)
        },
      })
    }
    return statement
  }
}
