// Each time a release went out, with an exact copy of what went.

import { sql } from 'kysely'
import type { Copy, Missing, Plan, Send } from '../../shared/sending.ts'
import type { Database } from './database.ts'
import { settle } from './files.ts'
import { newId } from './ids.ts'
import { readJson } from './tables.ts'

/** A send as it is stored, with its language as a key. See languages.ts. */
export interface StoredSend extends Send {
  entry: string
  fingerprint: string
  /** The plan that recording it cleared. */
  cleared: Plan | null
}

const all = (db: Database) =>
  db
    .selectFrom('sends')
    .innerJoin('users as adder', 'adder.id', 'sends.added_by')
    .innerJoin('users as changer', 'changer.id', 'sends.changed_by')
    .select(['sends.id', 'sends.entry_id', 'sends.language', 'sends.channel_id', 'sends.at', 'sends.link'])
    .select(['sends.note', 'sends.copy', 'sends.fingerprint', 'sends.missing', 'sends.planned_on', 'sends.planned_at'])
    .select(['sends.marker', 'sends.added_at', 'sends.changed_at'])
    .select(['adder.id as adder_id', 'adder.name as adder_name', 'changer.id as changer_id'])
    .select(['changer.name as changer_name', 'sends.writer'])
    .orderBy('sends.at', 'desc')
    .orderBy('sends.id', 'desc')

type Row = Awaited<ReturnType<ReturnType<typeof all>['execute']>>[number]

async function readAll(db: Database, rows: Row[]): Promise<StoredSend[]> {
  const ids = rows.map(each => each.id)
  const kept = ids.length
    ? await db.selectFrom('send_files').select(['send_id', 'file_id']).where('send_id', 'in', ids).execute()
    : []
  const keptBy = Map.groupBy(kept, file => file.send_id)
  return rows.map(each => ({
    id: each.id,
    entry: each.entry_id,
    language: each.language,
    channel: each.channel_id,
    at: each.at,
    link: each.link,
    note: each.note,
    missing: readJson(each.missing),
    copy: readJson(each.copy),
    kept: (keptBy.get(each.id) ?? []).map(file => file.file_id),
    marker: each.marker,
    added: { at: each.added_at, by: { id: each.adder_id, name: each.adder_name } },
    ...(each.writer ? { writer: each.writer } : {}),
    changed: { at: each.changed_at, by: { id: each.changer_id, name: each.changer_name } },
    fingerprint: each.fingerprint,
    cleared: each.planned_on ? { day: each.planned_on, ...(each.planned_at ? { at: each.planned_at } : {}) } : null,
  }))
}

/** The sends of one cell, the newest first. */
export const readSends = async (db: Database, entry: string, language: string, channel: string) =>
  readAll(
    db,
    await all(db)
      .where('sends.entry_id', '=', entry)
      .where('sends.language', '=', language)
      .where('sends.channel_id', '=', channel)
      .execute(),
  )

/** Every send of an entry, in all its cells, the newest first. */
export const sendsOfEntry = async (db: Database, entry: string) => sendsOf(db, [entry])

/** The same for several entries at once. */
export const sendsOf = async (db: Database, entries: string[]) =>
  entries.length ? readAll(db, await all(db).where('sends.entry_id', 'in', entries).execute()) : []

export async function findSend(db: Database, brand: string, id: string): Promise<StoredSend | undefined> {
  const rows = await all(db).where('sends.brand_id', '=', brand).where('sends.id', '=', id).execute()
  return (await readAll(db, rows))[0]
}

export interface NewSend {
  entry: string
  language: string
  channel: string
  at: string
  link: string | null
  note: string
  copy: Copy
  fingerprint: string
  missing: Missing[]
  cleared: Plan | null
  /** Those in the copy that are still there to keep. */
  files: string[]
  /** Who sent it, as a file brought in from elsewhere names them. */
  writer?: string | undefined
}

export const addSend = async (db: Database, brand: string, send: NewSend, by: string) =>
  (await addSends(db, brand, [send], by))[0]!

/** Several at once, a few hundred to a query. Gives their IDs. */
export async function addSends(db: Database, brand: string, all: NewSend[], by: string) {
  const ids = all.map(() => newId())
  const now = new Date().toISOString()
  // A query can only take so many values.
  for (let i = 0; i < all.length; i += 500)
    await db
      .insertInto('sends')
      .values(
        all.slice(i, i + 500).map((send, j) => ({
          id: ids[i + j]!,
          brand_id: brand,
          entry_id: send.entry,
          language: send.language,
          channel_id: send.channel,
          at: send.at,
          link: send.link,
          note: send.note,
          copy: JSON.stringify(send.copy),
          fingerprint: send.fingerprint,
          missing: JSON.stringify(send.missing),
          planned_on: send.cleared?.day ?? null,
          planned_at: send.cleared?.at ?? null,
          marker: 1,
          added_by: by,
          added_at: now,
          changed_by: by,
          changed_at: now,
          writer: send.writer ?? null,
        })),
      )
      .execute()
  const kept = all.flatMap((send, i) => send.files.map(file => ({ brand_id: brand, send_id: ids[i]!, file_id: file })))
  for (let i = 0; i < kept.length; i += 1000)
    await db
      .insertInto('send_files')
      .values(kept.slice(i, i + 1000))
      .execute()
  await recountNew(db, all)
  return ids
}

type Cell = Pick<StoredSend, 'entry' | 'language' | 'channel'>

const same = sql<boolean>`sends.entry_id = releases.entry_id and sends.language = releases.language
    and sends.channel_id = releases.channel_id`
const last = (column: 'at' | 'fingerprint') =>
  sql<string>`(select ${sql.ref(`sends.${column}`)} from sends where ${same} order by sends.at desc, sends.id desc limit 1)`
const sentNow = {
  sent_times: sql<number>`(select count(*) from sends where ${same})`,
  sent_last: last('at'),
  sent_print: last('fingerprint'),
}

/** What the sends of a cell come to, stored with it. */
async function recount(db: Database, { entry, language, channel }: Cell) {
  await db
    .updateTable('releases')
    .set(sentNow)
    .where('entry_id', '=', entry)
    .where('language', '=', language)
    .where('channel_id', '=', channel)
    .execute()
}

/** The same for the cells of new sends, a few hundred at a time. Each new send also says what its cell sends now. */
async function recountNew(db: Database, all: (Cell & { fingerprint: string })[]) {
  // A cell with two new sends says what the later one sent.
  const sent = [...new Map(all.map(each => [JSON.stringify([each.entry, each.language, each.channel]), each])).values()]
  for (let i = 0; i < sent.length; i += 500) {
    const cells = sent
      .slice(i, i + 500)
      .map(({ entry, language, channel, fingerprint }) => sql`(${entry}, ${language}, ${channel}, ${fingerprint})`)
    await sql`update releases set sent_times = ${sentNow.sent_times}, sent_last = ${sentNow.sent_last},
      sent_print = ${sentNow.sent_print}, print = cells.column4 from (values ${sql.join(cells)}) as cells
      where releases.entry_id = cells.column1 and releases.language = cells.column2
      and releases.channel_id = cells.column3`.execute(db)
  }
}

/** Returns false when someone else changed it first. */
export async function changeSend(
  db: Database,
  send: StoredSend,
  { at, link, note, marker }: Pick<Send, 'at' | 'link' | 'note' | 'marker'>,
  by: string,
) {
  const { numUpdatedRows } = await db
    .updateTable('sends')
    .set({ at, link, note, marker: marker + 1, changed_by: by, changed_at: new Date().toISOString() })
    .where('id', '=', send.id)
    .where('marker', '=', marker)
    .executeTakeFirst()
  // Another time can make another send the last.
  await recount(db, send)
  return numUpdatedRows > 0n
}

/** Its files are let go of, unless something else keeps them. */
export async function deleteSend(db: Database, send: StoredSend, by: string) {
  await db.deleteFrom('sends').where('id', '=', send.id).execute()
  await recount(db, send)
  await settle(db, send.kept, { by })
}
