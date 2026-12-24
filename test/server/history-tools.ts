// What the tests of the history share.

import type { Database } from '../../src/server/data/database.ts'
import { startingAccess } from '../../src/shared/access.ts'
import type { Entry } from '../../src/shared/entries.ts'
import type { History, Version } from '../../src/shared/history.ts'
import type { EntryType } from '../../src/shared/types.ts'
import { type Browser, setUpInstall } from './browser.ts'
import { upload } from './file-tools.ts'

/** Makes it look as if everything that was written in an entry until now was written this much earlier. */
export async function longAgo(db: Database, entry: string, minutes = 31) {
  const earlier = (at: string) => new Date(Date.parse(at) - minutes * 60_000).toISOString()
  const rows = await db
    .selectFrom('revisions')
    .select(['id', 'started_at', 'ended_at'])
    .where('entry_id', '=', entry)
    .execute()
  for (const { id, started_at, ended_at } of rows)
    await db
      .updateTable('revisions')
      .set({ started_at: earlier(started_at), ended_at: earlier(ended_at) })
      .where('id', '=', id)
      .execute()
  const { changed_at } = await db
    .selectFrom('entries')
    .select('changed_at')
    .where('id', '=', entry)
    .executeTakeFirstOrThrow()
  await db
    .updateTable('entries')
    .set({ changed_at: earlier(changed_at) })
    .where('id', '=', entry)
    .execute()
}

const { editor, viewer } = startingAccess

export const makeType = async (who: Browser, input: object): Promise<EntryType> => {
  const usual = { icon: 'star', color: 'green', private: false }
  const { status, json, codes } = await who.ask('POST', '/types', { ...usual, ...input })
  if (status !== 201) throw new Error(`Not made: ${codes}`)
  return json
}

/** A type with every kind of field, a private one beside it, and a person for each way of seeing them. */
export async function setUp(db: Database) {
  const install = await setUpInstall(db)
  const { owner: sam, add } = install
  const name = { name: 'Name', kind: 'text', title: true }
  const goats = await makeType(sam, {
    ...{ name: 'Goat', plural: 'Goats' },
    fields: [
      name,
      { name: 'Nick', kind: 'text' },
      { name: 'Story', kind: 'long_text' },
      { name: 'Body', kind: 'rich_text' },
      { name: 'Weight', kind: 'number', unit: 'kg' },
      { name: 'Fed', kind: 'toggle' },
      { name: 'Born', kind: 'date' },
      { name: 'Seen', kind: 'date_time' },
      { name: 'Status', kind: 'choice', options: [{ name: 'Wild' }, { name: 'Calm' }] },
      { name: 'Colors', kind: 'choices', options: [{ name: 'Black' }, { name: 'White' }, { name: 'Brown' }] },
      { name: 'Words', kind: 'tags' },
      { name: 'Friends', kind: 'link', many: true },
      { name: 'Home', kind: 'link' },
      { name: 'Photos', kind: 'file', many: true },
      { name: 'Site', kind: 'url' },
      { name: 'Mail', kind: 'email' },
      { name: 'Call', kind: 'phone' },
      { name: 'Mood', kind: 'text', running: true },
      { name: 'Scans', kind: 'file', many: true, running: true },
    ],
  })
  const vault = await makeType(sam, { name: 'Vault', plural: 'Vaults', private: true, fields: [name] })
  return {
    ...{ app: install.app, tools: install.tools, db, sam, goats, vault },
    ed: await add('Ed', editor),
    jo: await add('Jo', editor),
    vi: await add('Vi', viewer),
    boss: await add('Boss', { ...editor, permissions: ['purge', 'types'] }),
    keeper: await add('Keeper', { ...editor, types: { [vault.id]: 'edit' } }),
  }
}
export type World = Awaited<ReturnType<typeof setUp>>

export const field = (type: EntryType, name: string) => type.fields.find(each => each.name === name)!
export const option = (type: EntryType, name: string, label: string) =>
  field(type, name).options!.find(each => each.name === label)!.id

export async function make(who: Browser, type: EntryType, values: object, more: object = {}): Promise<Entry> {
  const { status, json, codes } = await who.ask('POST', '/entries', {
    ...{ type: type.id, values: { name: 'One', ...values } },
    ...more,
  })
  if (status !== 201) throw new Error(`Not added: ${status} ${codes}`)
  return json
}
type Some = { id: string }
export const look = async (who: Browser, { id }: Some): Promise<Entry> => (await who.ask('GET', `/entries/${id}`)).json
/** Changes an entry as it is now, whoever changed it last. */
export async function edit(who: Browser, entry: Some, values: object, more: object = {}): Promise<Entry> {
  const { marker } = await look(who, entry)
  const { status, json, codes } = await who.ask('PATCH', `/entries/${entry.id}`, { marker, values, ...more })
  if (status !== 200) throw new Error(`Not changed: ${status} ${codes}`)
  return json
}
export async function history(who: Browser, { id }: Some): Promise<History> {
  const { status, json, codes } = await who.ask('GET', `/entries/${id}/history`)
  if (status !== 200) throw new Error(`No history: ${status} ${codes}`)
  return json
}
const idOf = async (who: Browser, entry: Some, at: number | string) =>
  typeof at === 'string' ? at : (await history(who, entry)).items.at(at)!.id
/** One version, by its ID or counted from the newest in the list, which is 0. */
export async function version(who: Browser, entry: Some, at: number | string): Promise<Version> {
  const { status, json, codes } = await who.ask('GET', `/entries/${entry.id}/history/${await idOf(who, entry, at)}`)
  if (status !== 200) throw new Error(`No version: ${status} ${codes}`)
  return json
}
export const tryRestore = async (who: Browser, entry: Some, id: string, marker?: string) =>
  who.ask('POST', `/entries/${entry.id}/history/${id}/restore`, {
    marker: marker ?? (await look(who, entry))?.marker ?? '1-1',
  })
export async function restore(who: Browser, entry: Some, at: number | string): Promise<Entry> {
  const { status, json, codes } = await tryRestore(who, entry, await idOf(who, entry, at))
  if (status !== 200) throw new Error(`Not restored: ${status} ${codes}`)
  return json
}
export const kindsOf = async (who: Browser, entry: Some) => (await history(who, entry)).items.map(each => each.kind)
/** What the newest version says has changed. */
export const changed = async (who: Browser, entry: Some) => (await history(who, entry)).items[0]!.changes
export const put = async (world: World, who: Browser, name = 'a.txt') => (await upload(world, who, name, 'hello')).id
export const opens = async (who: Browser, id: string) => (await who.ask('GET', `/files/${id}`)).status === 200

/** Changes the settings of one field of a type. */
export async function setField(world: World, type: EntryType, name: string, settings: object): Promise<EntryType> {
  const { marker, fields } = (await world.sam.ask('GET', `/types/${type.id}`)).json as EntryType
  const sent = fields.map(({ running, ...each }) => ({
    ...each,
    ...(running ? { running } : {}),
    ...(each.name === name ? settings : {}),
  }))
  const { status, json, codes } = await world.sam.ask('PATCH', `/types/${type.id}`, { marker, fields: sent })
  if (status !== 200) throw new Error(`Not set: ${status} ${codes}`)
  return json
}
export async function convertTo(world: World, type: EntryType, name: string, kind: string, more: object = {}) {
  const { marker, fields } = (await world.sam.ask('GET', `/types/${type.id}`)).json as EntryType
  const { id } = fields.find(each => each.name === name)!
  const { status, json, codes } = await world.sam.ask('POST', `/types/${type.id}/fields/${id}/convert`, {
    ...{ kind, marker, apply: true },
    ...more,
  })
  if (status !== 200) throw new Error(`Not converted: ${status} ${codes}`)
  return json.type as EntryType
}
