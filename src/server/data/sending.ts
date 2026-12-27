// Channels, and the releases of each entry.

import { sql } from 'kysely'
import type { Channel, Release } from '../../shared/sending.ts'
import type { Database } from './database.ts'
import { newId } from './ids.ts'
import { readJson } from './tables.ts'

/** Every channel of a place, also those that were removed, in the order they were added. */
export async function listChannels(db: Database, brand: string): Promise<Channel[]> {
  const rows = await db
    .selectFrom('channels')
    .select(['id', 'name', 'languages', 'formatted', 'marker', 'removed_at'])
    .where('brand_id', '=', brand)
    .orderBy('id')
    .execute()
  return rows.map(each => ({
    id: each.id,
    name: each.name,
    languages: readJson(each.languages),
    formatted: each.formatted === 1,
    removed: each.removed_at !== null,
    marker: each.marker,
  }))
}

type Content = Pick<Channel, 'name' | 'languages' | 'formatted'>
const columns = ({ name, languages, formatted }: Content) => ({
  name,
  languages: JSON.stringify(languages),
  formatted: formatted ? 1 : 0,
})

export async function addChannel(db: Database, brand: string, channel: Content) {
  const id = newId()
  await db
    .insertInto('channels')
    .values({ id, brand_id: brand, ...columns(channel), marker: 1, created_at: new Date().toISOString() })
    .execute()
  return id
}

/** Returns false when someone else changed it first. */
export async function changeChannel(db: Database, brand: string, { id, marker, removed, ...channel }: Channel) {
  const { numUpdatedRows } = await db
    .updateTable('channels')
    .set({
      ...columns(channel),
      // A channel that stays removed keeps the time it was removed.
      removed_at: removed ? sql<string>`coalesce(removed_at, ${new Date().toISOString()})` : null,
      marker: marker + 1,
    })
    .where('brand_id', '=', brand)
    .where('id', '=', id)
    .where('marker', '=', marker)
    .executeTakeFirst()
  return numUpdatedRows > 0n
}

/** A release as it is stored, with its language as a key. See languages.ts. */
export interface StoredRelease extends Omit<Release, 'changed'> {
  changed: { at: string; by: { id: string; name: string } }
}

/** The releases of an entry that someone changed, with their language as it is stored. */
export const readReleases = async (db: Database, entry: string): Promise<StoredRelease[]> =>
  (await releasesOf(db, [entry])).get(entry) ?? []

/** The same for many entries at once. */
export async function releasesOf(db: Database, entries: string[]): Promise<Map<string, StoredRelease[]>> {
  const found = new Map<string, StoredRelease[]>()
  if (!entries.length) return found
  const rows = await db
    .selectFrom('releases')
    .innerJoin('users', 'users.id', 'releases.changed_by')
    .select(['entry_id', 'language', 'channel_id', 'going', 'planned_on', 'planned_at', 'hold', 'text', 'marker'])
    .select(['changed_at', 'changed_by', 'users.name as by', 'sent_times', 'sent_last', 'sent_print', 'print'])
    .where('entry_id', 'in', entries)
    .orderBy('entry_id')
    .orderBy('channel_id')
    .orderBy('language')
    .execute()
  for (const each of rows) {
    const release: StoredRelease = {
      language: each.language,
      channel: each.channel_id,
      going: each.going === 1,
      planned: each.planned_on ? { day: each.planned_on, ...(each.planned_at ? { at: each.planned_at } : {}) } : null,
      hold: each.hold === 1,
      text: each.text,
      marker: each.marker,
      changed: { at: each.changed_at, by: { id: each.changed_by, name: each.by } },
      ...(each.sent_times > 0
        ? { sent: { times: each.sent_times, last: each.sent_last!, changed: each.print !== each.sent_print } }
        : {}),
    }
    found.set(each.entry_id, [...(found.get(each.entry_id) ?? []), release])
  }
  return found
}

/** A cell that went out, to work out again what it would send now. */
export interface SentCell {
  entry: string
  /** As it is stored. */
  language: string
  channel: string
  text: string | null
}

/** The cells that went out, of these entries or of every entry of a type. */
export async function sentCells(db: Database, of: { entries: string[] } | { type: string }): Promise<SentCell[]> {
  if ('entries' in of && !of.entries.length) return []
  const rows = await db
    .selectFrom('releases')
    .innerJoin('entries', 'entries.id', 'releases.entry_id')
    .select(['releases.entry_id', 'releases.language', 'releases.channel_id', 'releases.text'])
    .where('releases.sent_times', '>', 0)
    .$if('entries' in of, query => query.where('releases.entry_id', 'in', (of as { entries: string[] }).entries))
    .$if('type' in of, query => query.where('entries.type_id', '=', (of as { type: string }).type))
    .execute()
  return rows.map(each => ({
    entry: each.entry_id,
    language: each.language,
    channel: each.channel_id,
    text: each.text,
  }))
}

/** Stores what cells would send now, a few hundred at a time. */
export async function writePrints(db: Database, cells: (SentCell & { print: string })[]) {
  for (let i = 0; i < cells.length; i += 500) {
    const rows = cells
      .slice(i, i + 500)
      .map(({ entry, language, channel, print }) => sql`(${entry}, ${language}, ${channel}, ${print})`)
    await sql`update releases set print = cells.column4 from (values ${sql.join(rows)}) as cells
      where releases.entry_id = cells.column1 and releases.language = cells.column2
      and releases.channel_id = cells.column3`.execute(db)
  }
}

/**
 * Stores a release, with its language as a key. Returns false when someone else changed it first,
 * or added it when it wasn't there yet.
 */
export async function writeRelease(
  db: Database,
  brand: string,
  entry: string,
  release: Omit<Release, 'changed'>,
  by: string,
) {
  const { language, channel, marker } = release
  if (marker === 0) return (await addReleases(db, brand, [{ ...release, entry }], by)) === 1
  const { numUpdatedRows } = await db
    .updateTable('releases')
    .set(columnsOf(release, by, new Date().toISOString()))
    .where('entry_id', '=', entry)
    .where('language', '=', language)
    .where('channel_id', '=', channel)
    .where('marker', '=', marker)
    .executeTakeFirst()
  return numUpdatedRows > 0n
}

const columnsOf = ({ going, planned, hold, text, marker }: Omit<Release, 'changed'>, by: string, at: string) => ({
  going: going ? 1 : 0,
  planned_on: planned?.day ?? null,
  planned_at: planned?.at ?? null,
  hold: hold ? 1 : 0,
  text,
  marker: marker + 1,
  changed_by: by,
  changed_at: at,
})

/**
 * Stores releases that nobody had changed yet, of any entries, a few hundred to a query. Gives how many were added:
 * one that someone else added first stays as it is.
 */
export async function addReleases(
  db: Database,
  brand: string,
  releases: (Omit<Release, 'changed'> & { entry: string })[],
  by: string,
) {
  const at = new Date().toISOString()
  let added = 0
  for (let i = 0; i < releases.length; i += 500) {
    const rows = await db
      .insertInto('releases')
      .values(
        releases.slice(i, i + 500).map(({ entry, ...release }) => ({
          brand_id: brand,
          entry_id: entry,
          language: release.language,
          channel_id: release.channel,
          ...columnsOf(release, by, at),
        })),
      )
      .onConflict(conflict => conflict.columns(['entry_id', 'language', 'channel_id']).doNothing())
      .returning('entry_id')
      .execute()
    added += rows.length
  }
  return added
}

/** A cell to plan, of any entry, with its language as a key. */
export type ToPlan = Pick<Release, 'language' | 'channel' | 'marker'> & { entry: string }

/**
 * One statement for the whole plan, keeping each cell's text and hold. A stale marker skips its row.
 * Returns the entry of each row that changed.
 */
export async function planReleases(
  db: Database,
  brand: string,
  cells: ToPlan[],
  planned: Release['planned'],
  by: string,
): Promise<string[]> {
  if (!cells.length) return []
  const change = {
    planned_on: planned?.day ?? null,
    planned_at: planned?.at ?? null,
    changed_by: by,
    changed_at: new Date().toISOString(),
  }
  const rows = await db
    .insertInto('releases')
    .values(
      cells.map(({ entry, language, channel, marker }) => ({
        brand_id: brand,
        entry_id: entry,
        language,
        channel_id: channel,
        marker: marker + 1,
        going: 1,
        hold: 0,
        text: null,
        ...change,
      })),
    )
    .onConflict(conflict =>
      conflict
        .columns(['entry_id', 'language', 'channel_id'])
        .doUpdateSet(eb => ({ ...change, marker: eb.ref('excluded.marker') }))
        .where(eb => eb('releases.marker', '=', eb('excluded.marker', '-', 1))),
    )
    .returning('entry_id')
    .execute()
  return rows.map(each => each.entry_id)
}

/** What a grid needs of each entry, for several at once. */
export const gridEntries = (db: Database, brand: string, ids: string[]) =>
  ids.length
    ? db
        .selectFrom('entries')
        .select(['id', 'type_id', 'created_at', 'trashed_at'])
        .where('brand_id', '=', brand)
        .where('id', 'in', ids)
        .execute()
    : Promise.resolve([])

/** So that a restored entry can't go out by surprise. */
export async function clearPlans(db: Database, entry: string) {
  await db
    .updateTable('releases')
    .set(({ eb }) => ({ planned_on: null, planned_at: null, marker: eb('marker', '+', 1) }))
    .where('entry_id', '=', entry)
    .where('planned_on', 'is not', null)
    .execute()
}

/** Deletes a channel that nothing was ever sent to or planned for, such as one that bringing in a zip made. */
export async function deleteChannel(db: Database, brand: string, id: string) {
  await db.deleteFrom('channels').where('brand_id', '=', brand).where('id', '=', id).execute()
}
