// The log: notes, and every value that running fields have had.

import { type SqlBool, sql } from 'kysely'
import type { Last, Trace } from '../../shared/entries.ts'
import { same } from '../../shared/same.ts'
import { isTranslated, type Translations } from '../../shared/translations.ts'
import type { Field, Kind } from '../../shared/types.ts'
import { isPostgres } from './column-types.ts'
import { logWords } from './copies.ts'
import type { Database } from './database.ts'
import { type LetGo, settle } from './files.ts'
import { newId } from './ids.ts'
import { mainLanguage } from './languages.ts'
import { readJson } from './tables.ts'
import type { StoredField } from './types.ts'
import { placeOf, readField } from './values.ts'

/** What an item says. */
export interface Saying {
  /** The moment to sort by. If only a day was given, the middle of it. */
  at: string
  day: string | null
  /** Missing for a note, and when a field was emptied. Links and files have their own. */
  value?: unknown
  text: string
  links: string[]
  /** The value of a field that holds files, or those in the text of a note. */
  files: string[]
  /** The text in other languages. Missing while there is none. */
  translations?: Translations
}

/** What an item said before it was corrected, who corrected it, and when. */
export interface StoredEarlier extends Omit<Saying, 'files'> {
  /** Missing in what was corrected before notes could have files. */
  files?: string[]
  by: string
  on: string
}

export interface StoredItem extends Saying {
  id: string
  entry: string
  field: string | null
  marker: number
  added: Trace
  earlier: StoredEarlier[]
  removed: Trace | undefined
  /** Who wrote it, as a file brought in from elsewhere names them. Whoever brought it in added it. */
  writer?: string
}

export interface NewItem extends Saying {
  entry: string
  /** Nothing for a note. */
  field?: Pick<Field, 'id' | 'kind'> | undefined
  /** Who adds it, and when. */
  by: string
  on: string
  once?: string | undefined
  earlier?: StoredEarlier[]
  removed?: Trace | undefined
  writer?: string | undefined
}

const translationsOf = (translations: Translations) => (isTranslated(translations) ? { translations } : {})

// As text, because one of the databases would otherwise give back text without its quotes.
const valueText = sql<string | null>`cast(${sql.ref('log.value')} as text)`
const readValue = (value: string | null) => (value === null ? {} : { value: JSON.parse(value) })
const writeValue = (value: unknown) => (value === undefined ? null : JSON.stringify(value))

const select = (db: Database, brand: string) =>
  db
    .selectFrom('log')
    .innerJoin('users as adder', 'adder.id', 'log.added_by')
    .leftJoin('users as remover', 'remover.id', 'log.removed_by')
    .select(['log.id', 'log.entry_id', 'log.field_id', 'log.at', 'log.day', 'log.text', 'log.earlier', 'log.marker'])
    .select(['log.translations', 'log.writer'])
    .select(['log.added_at', 'log.added_by', 'adder.name as adder_name'])
    .select(['log.removed_at', 'log.removed_by', 'remover.name as remover_name'])
    .select(valueText.as('value'))
    .where('log.brand_id', '=', brand)

async function readItems(
  db: Database,
  rows: Awaited<ReturnType<ReturnType<typeof select>['execute']>>,
): Promise<StoredItem[]> {
  if (!rows.length) return []
  const ids = rows.map(each => each.id)
  // In parts, since a database takes only so many values at once, and many entries can have many items.
  const links = []
  const files = []
  for (let i = 0; i < ids.length; i += 5000) {
    const some = ids.slice(i, i + 5000)
    links.push(...(await db.selectFrom('log_links').selectAll().where('log_id', 'in', some).orderBy('place').execute()))
    files.push(
      ...(await db
        .selectFrom('log_files')
        .select(['log_id', 'file_id'])
        .where('log_id', 'in', some)
        .where('earlier', '=', 0)
        .orderBy('place')
        .execute()),
    )
  }
  // Grouped first, because a list of many entries can have many thousands of each.
  const linksBy = Map.groupBy(links, each => each.log_id)
  const filesBy = Map.groupBy(files, each => each.log_id)
  return rows.map(row => ({
    id: row.id,
    entry: row.entry_id,
    field: row.field_id,
    at: row.at,
    day: row.day,
    ...readValue(row.value),
    text: row.text,
    ...translationsOf(readJson(row.translations)),
    links: (linksBy.get(row.id) ?? []).map(each => each.to_id),
    files: (filesBy.get(row.id) ?? []).map(each => each.file_id),
    marker: row.marker,
    added: { at: row.added_at, by: { id: row.added_by, name: row.adder_name } },
    ...(row.writer ? { writer: row.writer } : {}),
    earlier: readJson(row.earlier),
    removed: row.removed_at
      ? { at: row.removed_at, by: { id: row.removed_by!, name: row.remover_name ?? '' } }
      : undefined,
  }))
}

/** Where a page of a log ends: when the last item was, and its ID. */
export type LogPlace = [at: string, id: string]

export async function readLog(
  db: Database,
  brand: string,
  entry: string,
  {
    only,
    readings,
    hidden,
    seen,
    removed,
    after,
    limit,
  }: {
    /** The ID of one field, or null for only the notes. */
    only: string | null | undefined
    readings?: boolean
    /** Fields that were removed from the type. */
    hidden: string[]
    /** The types whose entries may be mentioned. */
    seen: string[]
    /** Whether to show what was removed as well. */
    removed: boolean
    after: LogPlace | undefined
    limit: number
  },
): Promise<StoredItem[]> {
  const rows = await select(db, brand)
    .where(({ and, eb, or, selectFrom }) => {
      const own = and([
        eb('log.entry_id', '=', entry),
        ...(removed ? [] : [eb('log.removed_at', 'is', null)]),
        ...(only ? [eb('log.field_id', '=', only)] : []),
        ...(only === null ? [eb('log.field_id', 'is', null)] : []),
        ...(readings ? [eb('log.field_id', 'is not', null)] : []),
        ...(hidden.length ? [or([eb('log.field_id', 'is', null), eb('log.field_id', 'not in', hidden)])] : []),
      ])
      if (only || readings || !seen.length) return own
      const linked = and([
        eb('log.id', 'in', selectFrom('log_links').select('log_id').where('to_id', '=', entry)),
        eb('log.field_id', 'is', null),
        eb('log.removed_at', 'is', null),
        eb(
          'log.entry_id',
          'in',
          selectFrom('entries').select('id').where('type_id', 'in', seen).where('trashed_at', 'is', null),
        ),
      ])
      return or([own, linked])
    })
    .$if(after !== undefined, query =>
      query.where(({ and, eb, or }) => {
        const [at, id] = after!
        return or([eb('log.at', '<', at), and([eb('log.at', '=', at), eb('log.id', '<', id)])])
      }),
    )
    .orderBy('log.at', 'desc')
    .orderBy('log.id', 'desc')
    .limit(limit)
    .execute()
  return readItems(db, rows)
}

/** What is in the logs of these entries, apart from what was removed and fields removed from their type. */
export async function logsOf(db: Database, brand: string, entries: string[], hidden: string[]): Promise<StoredItem[]> {
  if (!entries.length) return []
  const rows = await select(db, brand)
    .where('log.entry_id', 'in', entries)
    .where('log.removed_at', 'is', null)
    .$if(hidden.length > 0, query =>
      query.where(({ eb, or }) => or([eb('log.field_id', 'is', null), eb('log.field_id', 'not in', hidden)])),
    )
    .orderBy('log.at', 'desc')
    .orderBy('log.id', 'desc')
    .execute()
  return readItems(db, rows)
}

export async function findItem(db: Database, brand: string, entry: string, id: string) {
  return (await findItems(db, brand, entry, [id]))[0]
}

export async function findItems(db: Database, brand: string, entry: string, ids: string[]) {
  if (!ids.length) return []
  const rows = await select(db, brand).where('log.entry_id', '=', entry).where('log.id', 'in', ids).execute()
  return readItems(db, rows)
}

/** The item that was added with this anywhere in the place, with its entry and who added it, if one was. */
export const findOnce = (db: Database, brand: string, once: string) =>
  db
    .selectFrom('log')
    .select(['id', 'entry_id as entry', 'added_by as by'])
    .where('brand_id', '=', brand)
    .where('once', '=', once)
    .executeTakeFirst()

/** Every record of a field, across all entries of a type, also those that were removed. */
export const readRecords = async (db: Database, brand: string, type: string, field: string) =>
  readItems(
    db,
    await select(db, brand)
      .where('log.field_id', '=', field)
      .where('log.entry_id', 'in', db.selectFrom('entries').select('id').where('type_id', '=', type))
      .orderBy('log.id')
      .execute(),
  )

/** Their IDs can be given where their order matters before they are written, since an ID sorts by when it was made. */
export async function addItems(db: Database, brand: string, items: NewItem[], ids?: string[]): Promise<string[]> {
  const rows = items.map((item, i) => ({ ...item, id: ids?.[i] ?? newId() }))
  for (let i = 0; i < rows.length; i += 500) {
    const some = rows.slice(i, i + 500)
    await db
      .insertInto('log')
      .values(
        some.map(
          ({ id, entry, field, at, day, value, text, translations, by, on, once, earlier = [], removed, writer }) => ({
            id,
            brand_id: brand,
            entry_id: entry,
            field_id: field?.id ?? null,
            at,
            day,
            value: writeValue(value),
            text,
            words: logWords(field?.kind, value, text, translations),
            translations: JSON.stringify(translations ?? {}),
            earlier: JSON.stringify(earlier),
            once: once ?? null,
            marker: 1,
            added_by: by,
            added_at: on,
            removed_by: removed?.by.id ?? null,
            removed_at: removed?.at ?? null,
            writer: writer ?? null,
          }),
        ),
      )
      .execute()
    const links = some.flatMap(({ id, links }) =>
      links.map((to_id, place) => ({ brand_id: brand, log_id: id, to_id, place })),
    )
    if (links.length) await db.insertInto('log_links').values(links).execute()
    const files = some.flatMap(({ id, files, earlier = [] }) => filesIn(brand, id, files, earlier))
    if (files.length) await db.insertInto('log_files').values(files).execute()
    await settle(
      db,
      files.map(each => each.file_id),
      { by: undefined },
    )
  }
  return rows.map(each => each.id)
}

/** Every file that an item has or had. Those it only had before have to stay as long as it still says so. */
const filesIn = (brand: string, log: string, now: string[], earlier: StoredEarlier[]) => {
  const before = [...new Set(earlier.flatMap(each => each.files ?? []))].filter(each => !now.includes(each))
  return [...now, ...before].map((file_id, place) => ({
    ...{ brand_id: brand, log_id: log, file_id, place },
    earlier: now.includes(file_id) ? 0 : 1,
  }))
}

/** Changes what an item says. Returns false when someone else changed it first. */
export async function changeItem(
  db: Database,
  brand: string,
  { id, marker }: Pick<StoredItem, 'id' | 'marker'>,
  kind: Kind | undefined,
  { at, day, value, text, links, files, translations }: Saying,
  earlier: StoredEarlier[],
): Promise<boolean> {
  const { numUpdatedRows } = await db
    .updateTable('log')
    .set({
      at,
      day,
      value: writeValue(value),
      text,
      words: logWords(kind, value, text, translations),
      translations: JSON.stringify(translations ?? {}),
      earlier: JSON.stringify(earlier),
      marker: marker + 1,
    })
    .where('brand_id', '=', brand)
    .where('id', '=', id)
    .where('marker', '=', marker)
    .executeTakeFirst()
  if (!numUpdatedRows) return false
  await db.deleteFrom('log_links').where('log_id', '=', id).execute()
  const rows = links.map((to_id, place) => ({ brand_id: brand, log_id: id, to_id, place }))
  if (rows.length) await db.insertInto('log_links').values(rows).execute()
  // What it had before is in "earlier" now, so nothing is let go of here.
  await db.deleteFrom('log_files').where('log_id', '=', id).execute()
  const all = filesIn(brand, id, files, earlier)
  if (all.length) await db.insertInto('log_files').values(all).execute()
  await settle(db, files, { by: undefined })
  return true
}

/** Removes an item, or puts it back with nothing. */
export const setRemoved = (db: Database, brand: string, id: string, by: string | undefined, on: string) =>
  setAllRemoved(db, brand, [id], by, on)

/** Removes items, or puts them back with nothing. */
export async function setAllRemoved(db: Database, brand: string, ids: string[], by: string | undefined, on: string) {
  if (!ids.length) return
  await db
    .updateTable('log')
    .set(({ eb }) => ({
      removed_by: by ?? null,
      removed_at: by ? on : null,
      marker: eb('marker', '+', 1),
    }))
    .where('brand_id', '=', brand)
    .where('id', 'in', ids)
    .execute()
}

export async function deleteItem(db: Database, brand: string, id: string) {
  const files = await db.selectFrom('log_files').select('file_id').where('log_id', '=', id).execute()
  await db.deleteFrom('log').where('brand_id', '=', brand).where('id', '=', id).execute()
  await settle(
    db,
    files.map(each => each.file_id),
    'for good',
  )
}

/** All entries of a type, or a single one. */
type Where = { type: string } | { entry: string }
const entriesOf = (db: Database, where: Where) =>
  db
    .selectFrom('entries')
    .select('id')
    .$if('type' in where, query => query.where('type_id', '=', (where as { type: string }).type))
    .$if('entry' in where, query => query.where('id', '=', (where as { entry: string }).entry))

/** Deletes every record of a field. */
export async function clearRecords(db: Database, where: Where, field: string, how: LetGo) {
  const files = await db
    .selectFrom('log_files')
    .innerJoin('log', 'log.id', 'log_files.log_id')
    .select('log_files.file_id')
    .where('log.field_id', '=', field)
    .where('log.entry_id', 'in', entriesOf(db, where))
    .execute()
  await db.deleteFrom('log').where('field_id', '=', field).where('entry_id', 'in', entriesOf(db, where)).execute()
  await settle(
    db,
    files.map(each => each.file_id),
    how,
  )
}

/** The fields that an entry's log has records of, also in items that were taken out. */
export async function fieldsWithRecords(db: Database, entry: string): Promise<Set<string>> {
  const rows = await db
    .selectFrom('log')
    .select('field_id')
    .distinct()
    .where('entry_id', '=', entry)
    .where('field_id', 'is not', null)
    .execute()
  return new Set(rows.map(each => each.field_id!))
}

/** Gives the records that one entry has for a field of its own to a field of its type. */
export const moveRecords = (db: Database, entry: string, from: string, to: string) =>
  db.updateTable('log').set({ field_id: to }).where('entry_id', '=', entry).where('field_id', '=', from).execute()

/** What a field says in each entry, as a value, as links or as files. Nothing if it says nothing. */
export type Newest = Pick<Saying, 'value' | 'links' | 'files'>
export const nothing: Newest = { links: [], files: [] }

/** The newest record of a field. It is what the entry shows. */
export async function newestOf(db: Database, where: Where, field: string): Promise<Map<string, Newest>> {
  const records = db
    .selectFrom('log')
    .where('field_id', '=', field)
    .where('removed_at', 'is', null)
    .where('entry_id', 'in', entriesOf(db, where))
  const rows = await db
    .selectFrom(
      records
        .select(['id', 'entry_id', valueText.as('value')])
        .select(
          sql<number>`row_number() over (partition by entry_id order by ${sql.ref('at')} desc, id desc)`.as('place'),
        )
        .as('numbered'),
    )
    .select(['id', 'entry_id', 'value'])
    .where('place', '=', 1)
    .execute()
  const links = await db
    .selectFrom('log_links')
    .select(['log_id', 'to_id'])
    .where('log_id', 'in', records.select('id'))
    .orderBy('place')
    .execute()
  const files = await db
    .selectFrom('log_files')
    .select(['log_id', 'file_id'])
    .where('log_id', 'in', records.select('id'))
    .where('earlier', '=', 0)
    .orderBy('place')
    .execute()
  const to = Map.groupBy(links, each => each.log_id)
  const has = Map.groupBy(files, each => each.log_id)
  return new Map(
    rows.map(each => [
      each.entry_id,
      {
        ...readValue(each.value),
        links: (to.get(each.id) ?? []).map(each => each.to_id),
        files: (has.get(each.id) ?? []).map(each => each.file_id),
      },
    ]),
  )
}

/** What a field says now in every entry of a type that has a value for it. It is the same in every language. */
async function readNow(db: Database, type: string, field: StoredField): Promise<Map<string, Newest>> {
  const place = placeOf(field)
  if (place === 'files') {
    const files = await db
      .selectFrom('file_uses')
      .select(['entry_id', 'file_id'])
      .where('field_id', '=', field.id)
      .where('language', '=', mainLanguage)
      .where('entry_id', 'in', entriesOf(db, { type }))
      .orderBy('place')
      .execute()
    const by = Map.groupBy(files, each => each.entry_id)
    return new Map([...by].map(([entry, files]) => [entry, { ...nothing, files: files.map(each => each.file_id) }]))
  }
  if (place !== 'links')
    return new Map(
      (await readField(db, type, field))
        .filter(each => each.language === mainLanguage)
        .map(each => [each.entry, { ...nothing, value: each.value }]),
    )
  const links = await db
    .selectFrom('links')
    .select(['from_id', 'to_id'])
    .where('field_id', '=', field.id)
    .where('language', '=', mainLanguage)
    .where('from_id', 'in', entriesOf(db, { type }))
    .orderBy('place')
    .execute()
  const by = Map.groupBy(links, each => each.from_id)
  return new Map([...by].map(([entry, links]) => [entry, { ...nothing, links: links.map(each => each.to_id) }]))
}

/**
 * Makes what each entry says now the newest record of a field, unless it is already.
 * It has been so since the last change of the entry, or longer.
 */
export async function startRunning(db: Database, brand: string, type: string, field: StoredField) {
  const now = await readNow(db, type, field)
  const newest = await newestOf(db, { type }, field.id)
  const left = [...new Set([...now.keys(), ...newest.keys()])].filter(
    each => !same(now.get(each) ?? nothing, newest.get(each) ?? nothing),
  )
  if (!left.length) return
  const entries = await db
    .selectFrom('entries')
    .select(['id', 'changed_at', 'changed_by'])
    .where('type_id', '=', type)
    .execute()
  const byId = new Map(entries.map(each => [each.id, each]))
  await addItems(
    db,
    brand,
    left.sort().map(entry => {
      const { changed_at: at, changed_by: by } = byId.get(entry)!
      return { ...(now.get(entry) ?? nothing), entry, field, at, day: null, text: '', by, on: at }
    }),
  )
}

/** Items of these entries that have any of some words in them, or one of some options. The newest few of each. */
export async function itemsWith(
  db: Database,
  brand: string,
  entries: string[],
  { words, options, hidden, seen }: { words: string[]; options: string[]; hidden: string[]; seen: string[] },
): Promise<StoredItem[]> {
  const like = (text: ReturnType<typeof sql>, word: string) =>
    sql<boolean>`${text} like ${`%${word.replace(/[\\%_]/g, '\\$&')}%`} escape '\\'`
  const numbered = db
    .selectFrom('log')
    .select('id')
    .select(sql<number>`row_number() over (partition by entry_id order by ${sql.ref('at')} desc, id desc)`.as('place'))
    .where('entry_id', 'in', entries)
    .where('removed_at', 'is', null)
    .where(({ eb, or }) => or([eb('field_id', 'is', null), eb('field_id', 'not in', [...hidden, ''])]))
    .where(sql<boolean>`not ${isUnseen(db, seen)}`)
    .where(({ or }) =>
      or([
        ...words.map(each => like(sql.ref('words'), each)),
        ...options.map(each => like(sql`cast(value as text)`, each)),
      ]),
    )
  const rows = await select(db, brand)
    .where('log.id', 'in', db.selectFrom(numbered.as('numbered')).select('id').where('place', '<=', 5))
    .orderBy('log.at', 'desc')
    .execute()
  return readItems(db, rows)
}

/** Whether an item of the log has links, and none that leads to an entry of these types. */
const leadsNowhere = (seen: string[]) => sql`(exists (select 1 from log_links where log_links.log_id = log.id)
    and not exists (
      select 1 from log_links inner join entries as target on target.id = log_links.to_id
      where log_links.log_id = log.id and target.type_id in (${sql.join([...seen, ''])})))`

/**
 * Whether an item of the log is a value of a link field that leads only to what this person can't see. The log itself
 * leaves those out, so whatever asks about it says nothing of them either. See isUnseenItem.
 */
export const isUnseen = (db: Database, seen: string[]) => {
  /** Whether one of these fields, as JSON, is the one of this item, and holds links. */
  const isLink = (fields: string) =>
    isPostgres(db)
      ? sql`exists (select 1 from jsonb_array_elements(${sql.ref(fields)}) as own(field)
          where own.field ->> 'id' = log.field_id and own.field ->> 'kind' = 'link')`
      : sql`exists (select 1 from json_each(${sql.ref(fields)}) as own
          where own.value ->> 'id' = log.field_id and own.value ->> 'kind' = 'link')`
  return sql<SqlBool>`(log.field_id is not null and ${leadsNowhere(seen)} and exists (
    select 1 from entries as holder inner join types on types.id = holder.type_id
    where holder.id = log.entry_id and (${isLink('holder.extra')} or ${isLink('types.fields')})))`
}

/** When something was last added to the log of each entry, by field, and under "" for its notes. */
export async function lastOf(
  db: Database,
  brand: string,
  entries: string[],
  seen: string[],
): Promise<Map<string, Map<string, Last>>> {
  const found = new Map<string, Map<string, Last>>()
  if (!entries.length) return found
  const { rows } = await sql<{
    entry: string
    field: string
    at: string
    by: string
    name: string
    writer: string | null
    count: number | string
  }>`
    select numbered.entry as entry, numbered.field as field, numbered.at as at, numbered.by as by, users.name as name,
      numbered.writer as writer, numbered.count as count
    from (
      select items.entry as entry, items.field as field, coalesce(log.day, log.at) as at, log.added_by as by,
        log.writer as writer,
        row_number() over (partition by items.entry, items.field order by log.at desc, log.id desc) as place,
        count(*) over (partition by items.entry, items.field) as count
      from (${itemsOf(sql`in (${sql.join(entries)})`, seen)}) as items
      inner join log on log.id = items.id
      where log.brand_id = ${brand} and not ${isUnseen(db, seen)}
    ) as numbered
    inner join users on users.id = numbered.by
    where numbered.place = 1`.execute(db)
  for (const { entry, field, at, by, name, writer, count } of rows) {
    if (!found.has(entry)) found.set(entry, new Map())
    found.get(entry)!.set(field, { at, by: { id: by, name }, ...(writer ? { writer } : {}), count: Number(count) })
  }
  return found
}

/**
 * Everything in the logs of some entries, by the entry that shows it. Notes show up on the
 * entries they link to as well, unless they were written in something this person can't see.
 */
export const itemsOf = (entries: ReturnType<typeof sql>, seen: string[], only?: 'notes') => sql`
  select log.id as id, log.entry_id as entry, coalesce(log.field_id, '') as field, log.at as at
  from log where log.removed_at is null and log.entry_id ${entries}
${only ? sql`and log.field_id is null` : sql``}
  ${
    seen.length
      ? sql`union all
  select log.id, log_links.to_id, '', log.at
  from log_links inner join log on log.id = log_links.log_id inner join entries as source on source.id = log.entry_id
  where log_links.to_id ${entries} and log.field_id is null and log.removed_at is null
    and source.trashed_at is null and source.type_id in (${sql.join(seen)})`
      : sql``
  }`
