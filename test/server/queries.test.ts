// How many queries the main requests need. A request that asks the database once for each entry
// gets slower with every entry added, so the number must not depend on how much there is.

import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vitest'
import { connect, update } from '../../src/server/data/database.ts'
import { NodeSqliteDialect } from '../../src/server/data/sqlite.ts'
import type { Entry } from '../../src/shared/entries.ts'
import type { History } from '../../src/shared/history.ts'
import { setUpInstall } from './browser.ts'
import { upload } from './file-tools.ts'
import { longAgo } from './history-tools.ts'

/** A database that writes down every query it is asked. */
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

/** What each request may take. Measured, and a little more, so that small changes don't break it. */
const most: Record<string, number> = {
  'GET /session': 7,
  'GET /types': 9,
  'GET /entries': 15,
  'GET /board': 15,
  'GET /search': 16,
  'GET /search?compact=true': 16,
  'GET /entries/:id': 14,
  'GET /entries/:id/log': 15,
  'GET /entries/:id/linked-from': 15,
  'GET /entries/:id/history': 15,
  'GET /entries/:id/history/:version': 18,
  'GET /entries/:id/story': 20,
  'PATCH /entries/:id': 24,
  'GET /entries/:id/file': 19,
  'POST /entries/:id/file/preview': 19,
  'GET /home': 7,
  'GET /recent': 8,
  'GET /brand': 5,
}

test('are as few for many entries as for few', async () => {
  const sqlite = new Counting(':memory:')
  const db = connect(new NodeSqliteDialect(sqlite))
  await update(db)
  const install = await setUpInstall(db)
  const { owner } = install
  const made = await owner.ask('POST', '/types', {
    ...{ name: 'Thing', plural: 'Things', icon: 'star', color: 'blue', private: false },
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Body', kind: 'rich_text' },
      { name: 'Friends', kind: 'link', many: true },
      { name: 'Photo', kind: 'file', many: true },
      { name: 'Weight', kind: 'number', running: true },
      { name: 'Stage', kind: 'choice', options: [{ name: 'Idea' }, { name: 'Making' }, { name: 'Done' }] },
    ],
  })
  const type = made.json
  const stages = type.fields.at(-1).options.map((each: { id: string }) => each.id)
  const added: string[] = []
  const grow = async (count: number) => {
    for (let i = 0; i < count; i++) {
      const photo = (await upload(install, owner, 'a.txt', `hello ${added.length}`)).id
      const values = {
        ...{ name: `Entry ${added.length}`, body: 'Hi', friends: added.slice(0, 3), photo: [photo] },
        ...(added.length % 4 ? { stage: stages[added.length % 3] } : {}),
      }
      const entry = await owner.ask('POST', '/entries', { type: type.id, values })
      added.push(entry.json.id)
      await owner.ask('POST', `/entries/${entry.json.id}/log`, { text: 'A note' })
    }
  }

  async function measure() {
    const [first] = added
    const counts: Record<string, number> = {}
    const count = async (name: string, method: string, path: string, body?: unknown) => {
      sqlite.asked = []
      const { status } = await owner.ask(method, path, body)
      expect(status, name).toBeLessThan(300)
      counts[name] = sqlite.asked.filter(each => !/^(begin|commit|rollback)/i.test(each)).length
    }
    await count('GET /session', 'GET', '/session')
    await count('GET /types', 'GET', '/types')
    await count('GET /entries', 'GET', `/entries?type=${type.id}`)
    await count('GET /board', 'GET', `/board?type=${type.id}`)
    await count('GET /search', 'GET', '/search?text=entry')
    await count('GET /search?compact=true', 'GET', '/search?text=entry&compact=true')
    await count('GET /entries/:id', 'GET', `/entries/${first}`)
    await owner.ask('PUT', '/home', {
      widgets: [
        { id: 'l', kind: 'list', type: type.id },
        { id: 'r', kind: 'recent' },
      ],
    })
    await count('GET /home', 'GET', '/home')
    await count('GET /recent', 'GET', '/recent?limit=50')
    await count('GET /brand', 'GET', '/brand')
    await count('GET /entries/:id/log', 'GET', `/entries/${first}/log`)
    await count('GET /entries/:id/linked-from', 'GET', `/entries/${first}/linked-from`)
    const { items } = (await owner.ask('GET', `/entries/${first}/history`)).json as History
    await count('GET /entries/:id/history', 'GET', `/entries/${first}/history`)
    await count('GET /entries/:id/history/:version', 'GET', `/entries/${first}/history/${items.at(-2)!.id}`)
    await count('GET /entries/:id/story', 'GET', `/entries/${first}/story`)
    await count('GET /entries/:id/file', 'GET', `/entries/${first}/file`)
    const { text: file } = await owner.ask('GET', `/entries/${first}/file`)
    await count('POST /entries/:id/file/preview', 'POST', `/entries/${first}/file/preview`, { file })
    const { marker } = (await owner.ask('GET', `/entries/${first}`)).json as Entry
    await count('PATCH /entries/:id', 'PATCH', `/entries/${first}`, {
      marker,
      values: { name: `Changed ${added.length}` },
    })
    return counts
  }

  await grow(3)
  // Each version has other links, files and words than the one before.
  const addVersions = async (count: number) => {
    for (let i = 0; i < count; i++) {
      await longAgo(db, added[0]!)
      const { marker } = (await owner.ask('GET', `/entries/${added[0]}`)).json as Entry
      const photo = (await upload(install, owner, 'b.txt', `version ${i}`)).id
      const values = { body: `See [it](entry:${added[1]}) ${i}`, friends: [added[1 + (i % 2)]], photo: [photo] }
      expect((await owner.ask('PATCH', `/entries/${added[0]}`, { marker, values })).status).toBe(200)
    }
  }
  await addVersions(2)
  const few = await measure()
  await grow(40)
  // The first entry now has many that link to it, and many notes.
  for (let i = 0; i < 30; i++) await owner.ask('POST', `/entries/${added[0]}/log`, { text: `Note ${i}` })
  await addVersions(30)
  const many = await measure()

  for (const name of Object.keys(most)) {
    expect(few[name], `${name} needs ${few[name]} queries, and may take ${most[name]}`).toBeLessThanOrEqual(most[name]!)
    expect(
      many[name],
      `${name} needs ${many[name]} queries with ${added.length} entries, and ${few[name]} with 3`,
    ).toBe(few[name])
  }
  console.info(JSON.stringify(few))
})

test('are as few for a list in French and a search through several languages', async () => {
  const sqlite = new Counting(':memory:')
  const db = connect(new NodeSqliteDialect(sqlite))
  await update(db)
  const { owner } = await setUpInstall(db)
  expect((await owner.ask('PUT', '/languages', { languages: ['en', 'fr', 'de'], language: 'en' })).status).toBe(200)
  const made = await owner.ask('POST', '/types', {
    ...{ name: 'Thing', plural: 'Things', icon: 'star', color: 'blue', private: false, languages: true },
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Note', kind: 'text', perLanguage: true },
      { name: 'Tags', kind: 'tags', perLanguage: true },
      { name: 'Friends', kind: 'link', many: true, perLanguage: true },
      { name: 'Body', kind: 'rich_text' },
      { name: 'Count', kind: 'number' },
    ],
  })
  expect(made.status).toBe(201)
  const type = made.json
  const added: string[] = []
  const grow = async (count: number) => {
    for (let i = 0; i < count; i++) {
      const values = { name: `Entry ${added.length}`, note: 'cat', tags: ['a'], friends: added.slice(0, 3), body: 'Hi' }
      const entry = (await owner.ask('POST', '/entries', { type: type.id, values })).json as Entry
      added.push(entry.id)
      const other = await owner.ask('GET', `/entries/${entry.id}?language=fr`)
      const fr = {
        name: `Entrée ${i}`,
        note: 'chat',
        tags: ['b'],
        friends: added.slice(0, 2).filter(each => each !== entry.id),
        body: 'Salut',
      }
      const done = await owner.ask('PATCH', `/entries/${entry.id}?language=fr`, {
        marker: other.json.marker,
        values: fr,
      })
      expect(done.status).toBe(200)
      // Only German has the word that the search looks for, in some of them.
      if (i % 2) {
        const de = await owner.ask('GET', `/entries/${entry.id}?language=de`)
        await owner.ask('PATCH', `/entries/${entry.id}?language=de`, {
          marker: de.json.marker,
          values: { note: 'katze zzz' },
        })
      }
      await owner.ask('POST', `/entries/${entry.id}/log`, {
        text: 'A note',
        translations: { fr: { text: 'une note zzz' } },
      })
    }
  }
  const shape = (part: object) =>
    `&shape=${encodeURIComponent(JSON.stringify({ match: 'all', conditions: [], sort: [], group: null, columns: null, ...part }))}`
  const measure = async () => {
    const counts: Record<string, number> = {}
    const count = async (name: string, path: string) => {
      sqlite.asked = []
      const { status } = await owner.ask('GET', path)
      expect(status, name).toBe(200)
      counts[name] = sqlite.asked.filter(each => !/^(begin|commit|rollback)/i.test(each)).length
    }
    const base = `/entries?type=${type.id}&language=fr`
    await count('list in French', base)
    await count('sorted by the title and a link', base + shape({ sort: [{ field: 'name' }, { field: 'friends' }] }))
    await count('grouped by tags', base + shape({ group: { field: 'tags' } }))
    await count('grouped by a link', base + shape({ group: { field: 'friends' } }))
    await count(
      'written in',
      base +
        shape({
          conditions: [
            { field: 'entry:written', is: 'none_of', value: ['de'] },
            { field: 'note', is: 'contains', value: 'chat' },
          ],
        }),
    )
    await count('tags in French', `/types/${type.id}/values?field=tags&language=fr`)
    await count('search quoting French', '/search?text=chat')
    await count('search quoting German', '/search?text=katze')
    await count('search quoting notes', '/search?text=zzz')
    await count('story in French', `/entries/${added[0]}/story?language=fr`)
    return counts
  }
  // Versions in both languages, so that the story in French has its own and those of what all languages share.
  const addVersions = async (count: number) => {
    for (let i = 0; i < count; i++)
      for (const [language, values] of [
        ['en', { count: i }],
        ['fr', { note: `chat ${i}` }],
      ] as const) {
        await longAgo(db, added[0]!)
        const at = language === 'fr' ? '?language=fr' : ''
        const { marker } = (await owner.ask('GET', `/entries/${added[0]}${at}`)).json as Entry
        expect((await owner.ask('PATCH', `/entries/${added[0]}${at}`, { marker, values })).status).toBe(200)
      }
  }
  await grow(4)
  await addVersions(2)
  const few = await measure()
  await grow(30)
  await addVersions(20)
  const many = await measure()
  for (const name of Object.keys(few)) {
    const most = name.startsWith('search') ? 25 : name.startsWith('tags') ? 9 : name.startsWith('story') ? 26 : 16
    expect(few[name], `${name} needs ${few[name]} queries, and may take ${most}`).toBeLessThanOrEqual(most)
    expect(
      many[name],
      `${name} needs ${many[name]} queries with ${added.length} entries, and ${few[name]} with 4`,
    ).toBe(few[name])
  }
  console.info(JSON.stringify(few))
})
