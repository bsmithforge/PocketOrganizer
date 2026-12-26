// Runs the same tests on both database engines, each time with a fresh database.

import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { PGlite } from '@electric-sql/pglite'
import { type CompiledQuery, type DatabaseConnection, type Dialect, PGliteDialect, PostgresDialect, sql } from 'kysely'
import { Migrator } from 'kysely/migration'
import pg from 'pg'
import { afterAll, beforeAll, beforeEach, describe } from 'vitest'
import { connect, type Database, update } from '../../src/server/data/database.ts'
import { migrations } from '../../src/server/data/migrations/index.ts'
import { NodeSqliteDialect } from '../../src/server/data/sqlite.ts'

/** A real PostgreSQL server, used when its address is given. CI does. */
const server = process.env.TEST_DATABASE_URL

async function openPostgres(): Promise<{ dialect: Dialect; done: () => Promise<void> }> {
  if (!server) return { dialect: new PGliteDialect({ pglite: new PGlite() }), done: async () => {} }
  const name = `test_${randomUUID().replaceAll('-', '')}`
  const ask = async (question: string) => {
    const client = new pg.Client(server)
    await client.connect()
    await client.query(question)
    await client.end()
  }
  await ask(`create database ${name}`)
  const address = new URL(server)
  address.pathname = name
  // PostgreSQL would compile long queries first, which takes longer than running them does.
  const options = '-c jit=off'
  return {
    dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: address.href, options }) }),
    done: () => ask(`drop database ${name}`),
  }
}

/** The most values that one query took since this was last asked. A list asked for in one go takes one for each. */
let mostValues = 0
export function mostValuesInOneQuery() {
  const most = mostValues
  mostValues = 0
  return most
}

/** Forwards everything to what it wraps, as the methods of the class it is expect. */
const forward = <T extends object>(target: T, name: string | symbol) => {
  const value = Reflect.get(target, name)
  return typeof value === 'function' ? value.bind(target) : value
}

/** The same database, noting how many values each query takes. */
function counted(dialect: Dialect): Dialect {
  const watched = (connection: DatabaseConnection) =>
    new Proxy(connection, {
      get: (target, name) =>
        name === 'executeQuery'
          ? (query: CompiledQuery) => {
              mostValues = Math.max(mostValues, query.parameters.length)
              return target.executeQuery(query)
            }
          : forward(target, name),
    })
  return {
    createAdapter: () => dialect.createAdapter(),
    createIntrospector: db => dialect.createIntrospector(db),
    createQueryCompiler: () => dialect.createQueryCompiler(),
    createDriver: () =>
      new Proxy(dialect.createDriver(), {
        get: (target, name) =>
          name === 'acquireConnection' ? async () => watched(await target.acquireConnection()) : forward(target, name),
      }),
  }
}

/** Brings a database up to date, or only as far as an older version took it. */
async function makeReady(db: Database, upTo?: string) {
  if (!upTo) return update(db)
  const { error } = await new Migrator({ db, provider: { getMigrations: async () => migrations } }).migrateTo(upTo)
  if (error) throw error
}

/** With `upTo`, each database is as the version that ended with that change of the database left it. */
export function onBothEngines(name: string, tests: (db: () => Database) => void, upTo?: string) {
  describe(`${name} (SQLite)`, () => {
    let db: Database
    beforeEach(async () => {
      db = connect(counted(new NodeSqliteDialect(new DatabaseSync(':memory:'))))
      await makeReady(db, upTo)
      return () => db.destroy()
    })
    tests(() => db)
  })

  describe(`${name} (PostgreSQL)`, () => {
    let db: Database, done: () => Promise<void>
    beforeAll(async () => {
      const opened = await openPostgres()
      db = connect(counted(opened.dialect))
      done = opened.done
    }, 60_000)
    beforeEach(async () => {
      await sql`drop schema public cascade`.execute(db)
      await sql`create schema public`.execute(db)
      await makeReady(db, upTo)
    })
    afterAll(async () => {
      await db.destroy()
      await done()
    })
    tests(() => db)
  })
}
