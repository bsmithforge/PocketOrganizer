// The grid of an entry, and a list of entries with their grids, take as many queries with many sends as with few.

import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vitest'
import { connect, update } from '../../src/server/data/database.ts'
import { NodeSqliteDialect } from '../../src/server/data/sqlite.ts'
import { cellPart } from '../../src/shared/views.ts'
import { changeType, makeChannel } from './channels-tools.ts'
import { setUp } from './sends-tools.ts'

class Counting extends DatabaseSync {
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

test('GET /entries/:id/releases does not depend on the number of sends, languages or channels', async () => {
  const sqlite = new Counting(':memory:')
  const db = connect(new NodeSqliteDialect(sqlite))
  await update(db)
  const world = await setUp(db)
  const { owner, article, make, write, mark, blog } = world
  expect((await owner.ask('PUT', '/languages', { languages: ['en', 'fr', 'de'], language: 'en' })).status).toBe(200)
  const ann = await make({ name: 'Ann', bio: 'Writes' }, world.author)
  const entry = await make({ name: 'Hi', code: 'C', authors: [ann.id] })
  await write(entry.id, { name: 'Salut', code: 'CF' }, 'fr')
  await write(entry.id, { name: 'Hallo', code: 'CD' }, 'de')
  const grid = async () => {
    sqlite.asked = []
    expect((await world.grid(owner, entry.id)).status).toBe(200)
    return sqlite.asked.filter(each => !/^(begin|commit|rollback)/i.test(each)).length
  }
  await mark(entry.id, 'en', blog.id)
  const few = await grid()

  const channels = [{ id: blog.id }, { id: world.social.id }]
  for (let i = 0; i < 12; i++) channels.push({ id: (await makeChannel(owner, { name: `More ${i}` })).id })
  await changeType(owner, article.id, { channels: channels.map(each => ({ ...each, since: null })) })
  for (const language of ['en', 'fr', 'de'])
    for (const channel of channels.slice(0, 8)) {
      await mark(entry.id, language, channel.id)
      await mark(entry.id, language, channel.id)
    }
  expect((await world.gridOf(owner, entry.id)).releases).toHaveLength(24)
  expect(await grid()).toBe(few)
  console.info(JSON.stringify({ few }))
})

test('GET /entries of a type that sends does not depend on the number of entries, sends or cells asked about', async () => {
  const sqlite = new Counting(':memory:')
  const db = connect(new NodeSqliteDialect(sqlite))
  await update(db)
  const world = await setUp(db)
  const { owner, article, make, write, mark, plan, blog, social } = world
  const add = async (count: number) => {
    for (let i = 0; i < count; i++) {
      const entry = await make({ name: `Post ${i}`, code: 'C' })
      await write(entry.id, { name: `Billet ${i}`, code: 'CF' }, 'fr')
      await mark(entry.id, 'en', blog.id)
      await plan(owner, entry.id, 'fr', social.id, { planned: '2030-01-01' })
    }
  }
  const shape = {
    match: 'all',
    conditions: [
      { field: cellPart(social.id, 'fr'), is: 'next_days', value: 7 },
      { field: cellPart(blog.id, 'en'), is: 'none_of', value: ['due'] },
    ],
    sort: [{ field: cellPart(social.id, 'fr') }],
    group: { field: cellPart(blog.id, 'en') },
    columns: null,
  }
  const list = async (language = '') => {
    sqlite.asked = []
    const query = encodeURIComponent(JSON.stringify(shape))
    expect((await owner.ask('GET', `/entries?type=${article.id}&shape=${query}${language}`)).status).toBe(200)
    expect((await owner.ask('GET', `/entries?type=${article.id}${language}`)).status).toBe(200)
    return sqlite.asked.filter(each => !/^(begin|commit|rollback)/i.test(each)).length
  }
  await add(2)
  const few = [await list(), await list('&language=fr')]
  await add(30)
  expect([await list(), await list('&language=fr')]).toEqual(few)
  console.info(JSON.stringify({ few }))
})

test('GET /calendar and GET /to-send do not depend on the number of entries, plans or sends', async () => {
  const sqlite = new Counting(':memory:')
  const db = connect(new NodeSqliteDialect(sqlite))
  await update(db)
  const world = await setUp(db)
  const { owner, make, write, mark, plan, blog, social } = world
  const person = await owner.ask('POST', '/types', {
    ...{ name: 'Person', plural: 'People', icon: 'user', color: 'teal', private: false, calendar: true },
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Born', kind: 'date' },
      { name: 'Met', kind: 'date_time' },
    ],
    dates: [{ field: 'Born', yearly: true }, { field: 'Met' }],
  })
  expect(person.status).toBe(201)
  const add = async (count: number) => {
    for (let i = 0; i < count; i++) {
      const values = {
        name: `Kim ${i}`,
        born: `1990-12-${10 + (i % 9)}`,
        met: { at: '2030-01-02T09:00:00.000Z', zone: 'Europe/Paris' },
      }
      expect((await owner.ask('POST', '/entries', { type: person.json.id, values })).status).toBe(201)
      const entry = await make({ name: `Post ${i}`, code: 'C' })
      await write(entry.id, { name: `Billet ${i}`, code: 'CF' }, 'fr')
      await mark(entry.id, 'en', blog.id)
      await plan(owner, entry.id, 'fr', social.id, { planned: '2030-01-01' })
    }
  }
  const ask = async () => {
    sqlite.asked = []
    const calendar = await owner.ask('GET', '/calendar?from=2029-12-01&to=2030-01-31')
    const toSend = await owner.ask('GET', '/to-send?limit=50')
    expect([calendar.status, toSend.status]).toEqual([200, 200])
    const queries = sqlite.asked.filter(each => !/^(begin|commit|rollback)/i.test(each)).length
    return [queries, calendar.json.items.length, toSend.json.items.length]
  }
  await add(2)
  const [few, ...found] = await ask()
  // A birthday, a meeting and a plan for each.
  expect(found).toEqual([6, 2])
  await add(30)
  expect(await ask()).toEqual([few, 96, 32])
  console.info(JSON.stringify({ few }))
})

test('POST /several/plan does not depend on the number of entries', async () => {
  const sqlite = new Counting(':memory:')
  const db = connect(new NodeSqliteDialect(sqlite))
  await update(db)
  const { owner, make, plan, social, marker } = await setUp(db)
  const ids: string[] = []
  const add = async (count: number) => {
    for (let i = 0; i < count; i++) {
      const { id } = await make({ name: `Post ${ids.length}` })
      // Some have a cell already, with a plan, a hold or text of its own.
      if (ids.length % 2) await plan(owner, id, 'fr', social.id, { hold: true, text: 'Salut' })
      ids.push(id)
    }
  }
  const ask = async () => {
    const cells = await Promise.all(ids.map(async entry => ({ entry, marker: await marker(entry, 'fr', social.id) })))
    sqlite.asked = []
    const answer = await owner.ask('POST', '/several/plan', {
      language: 'fr',
      channel: social.id,
      cells,
      planned: '2030-01-01',
    })
    expect(answer.json).toEqual({ done: ids, failed: [] })
    return sqlite.asked.filter(each => !/^(begin|commit|rollback)/i.test(each)).length
  }
  await add(2)
  const few = await ask()
  await add(40)
  expect(await ask()).toBe(few)
  console.info(JSON.stringify({ few }))
})
