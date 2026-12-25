// What the tests of lists and search in several languages share.

import { expect } from 'vitest'
import type { Database } from '../../src/server/data/database.ts'
import type { Entry, ListedEntry } from '../../src/shared/entries.ts'
import type { EntryType } from '../../src/shared/types.ts'
import { emptyShape, type Shape } from '../../src/shared/views.ts'
import { setUpInstall } from './browser.ts'
import { makeType } from './history-tools.ts'

const name = { name: 'Name', kind: 'text', title: true }
const mood = [{ name: 'Happy' }, { name: 'Sad' }]

/** A place in English, French and German, with types that are written in several languages and one that is not. */
export async function setUp(db: Database) {
  const install = await setUpInstall(db)
  const { owner } = install
  expect((await owner.ask('PUT', '/languages', { languages: ['en', 'fr', 'de'], language: 'en' })).status).toBe(200)
  // Linked entries: one type with French, and one that has it switched off again.
  const rich = await makeType(owner, { name: 'Port', plural: 'Ports', languages: true, fields: [name] })
  const flat = await makeType(owner, { name: 'Dock', plural: 'Docks', languages: true, fields: [name] })
  const doc = await makeType(owner, {
    name: 'Doc',
    plural: 'Docs',
    languages: true,
    fields: [
      name,
      { name: 'Serial', kind: 'text', perLanguage: false },
      { name: 'Note', kind: 'text', perLanguage: true },
      { name: 'Code', kind: 'text', perLanguage: true },
      { name: 'Mood', kind: 'choice', perLanguage: true, options: mood },
      { name: 'Tags', kind: 'tags', perLanguage: true },
      { name: 'Friend', kind: 'link', many: true, perLanguage: true },
      { name: 'Body', kind: 'rich_text' },
      { name: 'Secret', kind: 'text', perLanguage: true },
    ],
  })
  const plain = await makeType(owner, { name: 'Rock', plural: 'Rocks', fields: [name] })
  const query = (language?: string) => (language ? `?language=${language}` : '')
  const read = async (id: string, language?: string) =>
    (await owner.ask('GET', `/entries/${id}${query(language)}`)).json as Entry
  const make = async (type: EntryType, values: object, extra: object[] = []) => {
    const { status, json, codes } = await owner.ask('POST', '/entries', { type: type.id, values, extra })
    if (status !== 201) throw new Error(`Not added: ${status} ${codes}`)
    return json as Entry
  }
  /** Writes in another language. */
  const write = async (id: string, language: string, values: object, more: object = {}) => {
    const { marker } = await read(id, language)
    const { status, codes, json } = await owner.ask('PATCH', `/entries/${id}?language=${language}`, {
      ...{ marker, values },
      ...more,
    })
    if (status !== 200) throw new Error(`Not saved: ${status} ${codes}`)
    return json as Entry
  }
  const entry = (type: EntryType, title: string, ...more: [object?, object[]?]) =>
    make(type, { name: title, ...more[0] }, more[1])
  const key = (type: EntryType, name: string) => type.fields.find(each => each.name === name)!
  const asked = (type: EntryType, shape: Partial<Shape> = {}, more = '') =>
    owner.ask(
      'GET',
      `/entries?type=${type.id}&shape=${encodeURIComponent(JSON.stringify({ ...emptyShape, ...shape }))}${more}`,
    )
  const list = async (type: EntryType, shape: Partial<Shape> = {}, language?: string) => {
    const { status, json, codes } = await asked(type, shape, language ? `&language=${language}` : '')
    if (status !== 200) throw new Error(`Refused: ${status} ${codes}`)
    return json as { items: ListedEntry[]; next: string | null; groups?: unknown }
  }
  const titles = async (type: EntryType, shape: Partial<Shape> = {}, language?: string) =>
    (await list(type, shape, language)).items.map(each => each.title)
  const found = async (text: string) => {
    const { status, json } = await owner.ask('GET', `/search?text=${encodeURIComponent(text)}`)
    expect(status).toBe(200)
    return json.items as { id: string; title: string; found?: { field?: string; text: string; language?: string } }[]
  }
  const retype = async (type: EntryType, change: object) => {
    const now = (await owner.ask('GET', `/types/${type.id}`)).json as EntryType
    const answer = await owner.ask('PATCH', `/types/${type.id}`, { marker: now.marker, ...change })
    if (answer.status !== 200) throw new Error(`Not changed: ${answer.codes}`)
    return answer.json as EntryType
  }
  const fieldOf = async (type: EntryType, name: string) =>
    ((await owner.ask('GET', `/types/${type.id}`)).json as EntryType).fields.find(each => each.name === name)!
  return {
    ...install,
    db,
    rich,
    flat,
    doc,
    plain,
    read,
    make,
    write,
    entry,
    key,
    asked,
    list,
    titles,
    found,
    retype,
    fieldOf,
  }
}
export type World = Awaited<ReturnType<typeof setUp>>

/** Four documents: Apple is written in French, Banana only has a note there, Cherry nothing and Damson only formatted text. */
export async function setUpDocs(db: Database) {
  const world = await setUp(db)
  const { rich, flat, doc, entry, write, key, retype } = world
  const harbour = await entry(rich, 'Harbour')
  await write(harbour.id, 'fr', { name: 'Port' })
  const quay = await entry(rich, 'Quay')
  const dock = await entry(flat, 'Dock')
  await write(dock.id, 'fr', { name: 'Quai caché' })
  await retype(flat, { languages: false })
  const [happy, sad] = key(doc, 'Mood').options!
  const apple = await entry(
    doc,
    'Apple',
    {
      serial: 'S1',
      note: 'apple note',
      mood: happy!.id,
      tags: ['red'],
      friend: [harbour.id, quay.id, dock.id],
      body: 'Apple body',
    },
    [{ name: 'Memo', kind: 'text', value: 'Hello' }],
  )
  await write(
    apple.id,
    'fr',
    { name: 'Pomme', note: 'note pomme', mood: sad!.id, tags: ['rouge'], friend: [quay.id], body: 'Corps pomme' },
    { extra: [{ id: apple.extra[0]!.id, value: 'Salut' }] },
  )
  const banana = await entry(doc, 'Banana', { serial: 'S2', note: 'banana note', mood: happy!.id, tags: ['yellow'] })
  await write(banana.id, 'fr', { note: 'note banane' })
  const cherry = await entry(doc, 'Cherry', { serial: 'S3' })
  const damson = await entry(doc, 'Damson', { note: 'damson note' })
  await write(damson.id, 'fr', { body: 'Corps prune' })
  return { ...world, harbour, quay, dock, apple, banana, cherry, damson, happy: happy!, sad: sad! }
}
export type Place = Awaited<ReturnType<typeof setUpDocs>>
