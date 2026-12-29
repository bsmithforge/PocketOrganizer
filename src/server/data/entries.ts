// Entries and everything that belongs to them.

import { type ExpressionBuilder, type SelectQueryBuilder, sql } from 'kysely'
import type { ExtraField, LinkBack, Linked, Trace } from '../../shared/entries.ts'
import { plain } from '../../shared/keys.ts'
import { isPostgres } from './column-types.ts'
import { copiesOf, writeWords } from './copies.ts'
import type { Database } from './database.ts'
import { filesOf, settle, writeFiles } from './files.ts'
import { newId } from './ids.ts'
import { bySide, type InLanguage, inMain, keyFor, mainLanguage } from './languages.ts'
import { readJson, type Tables } from './tables.ts'
import type { StoredField, StoredType } from './types.ts'
import { placeOf } from './values.ts'

/** By the ID of the field, wherever they are stored. */
export type StoredValues = Record<string, unknown>
/** Links and files of such a field are with all the others. */
export type StoredExtra = Omit<ExtraField, 'last'>

export interface StoredEntry {
  id: string
  type: string
  key: string
  keyFollows: boolean
  title: string
  /** Values that all languages share. */
  shared: StoredValues
  /** Values of this language, apart from formatted text. */
  own: StoredValues
  texts: Record<string, string>
  /** What each field links to, in order. */
  links: Record<string, string[]>
  /** The files in each field, in order. */
  files: Record<string, string[]>
  extra: StoredExtra[]
  /**
   * One for what is shared, and one for this language. Each goes up when its part changes. A language
   * that nothing was written in yet has no version, so its marker is 0.
   */
  markers: [shared: number, own: number]
  added: Trace
  changed: Trace
  trashed: string | null
}

type From = ExpressionBuilder<Tables & { main: Tables['versions'] }, 'types' | 'main'>
const titleIn = (from: From, column: 'main.values' | 'main.sort') =>
  sql<string | null>`${from.ref(column)} ->> ${from.ref('types.title_field')}`

const entries = (db: Database, brand: string) =>
  db
    .selectFrom('entries')
    .innerJoin('types', 'types.id', 'entries.type_id')
    .innerJoin('versions as main', join =>
      join.onRef('main.entry_id', '=', 'entries.id').on('main.language', '=', mainLanguage),
    )
    .where('entries.brand_id', '=', brand)

const whole = (db: Database, brand: string, key = mainLanguage) =>
  entries(db, brand)
    .leftJoin('versions as own', join => join.onRef('own.entry_id', '=', 'entries.id').on('own.language', '=', key))
    .innerJoin('users as adder', 'adder.id', 'entries.created_by')
    .innerJoin('users as changer', 'changer.id', 'entries.changed_by')
    .select(['entries.id', 'entries.type_id', 'entries.key', 'entries.key_follows', 'entries.values', 'entries.extra'])
    .select(['entries.marker', 'entries.created_at', 'entries.changed_at', 'entries.trashed_at'])
    .select(['own.values as own', 'own.marker as own_marker'])
    .select(['adder.id as adder_id', 'adder.name as adder_name', 'changer.id as changer_id'])
    .select(['changer.name as changer_name'])
    // What it is called in this language, until it has a name there.
    .select(from =>
      sql<
        string | null
      >`coalesce(${from.ref('own.values')} ->> ${from.ref('types.title_field')}, ${titleIn(from as unknown as From, 'main.values')})`.as(
        'title',
      ),
    )

type Row = ReturnType<typeof whole> extends SelectQueryBuilder<infer _, infer __, infer Output> ? Output : never

async function readEntries(db: Database, rows: Row[], withTexts: boolean, at = inMain): Promise<StoredEntry[]> {
  if (!rows.length) return []
  const ids = rows.map(each => each.id)
  const keys = [...new Set([mainLanguage, at.key])]
  // Fields that vary by language have their own in this one, and the others share those of the first.
  const isHere = ({ field_id, language }: { field_id: string; language: string }) => language === keyFor(at, field_id)
  const links = await db
    .selectFrom('links')
    .select(['from_id', 'field_id', 'to_id', 'language'])
    .where('from_id', 'in', ids)
    .where('language', 'in', keys)
    .orderBy('place')
    .execute()
  const files = await db
    .selectFrom('file_uses')
    .select(['entry_id', 'field_id', 'file_id', 'language'])
    .where('entry_id', 'in', ids)
    .where('language', 'in', keys)
    .orderBy('place')
    .execute()
  const texts = withTexts
    ? await db
        .selectFrom('texts')
        .select(['entry_id', 'field_id', 'text', 'language'])
        .where('entry_id', 'in', ids)
        .where('language', 'in', keys)
        .execute()
    : []
  return rows.map(row => {
    const entry: StoredEntry = {
      id: row.id,
      type: row.type_id,
      key: row.key,
      keyFollows: row.key_follows === 1,
      title: row.title ?? '',
      shared: readJson(row.values),
      own: row.own === null ? {} : readJson(row.own),
      texts: Object.fromEntries(
        texts.filter(each => each.entry_id === row.id && isHere(each)).map(each => [each.field_id, each.text]),
      ),
      links: {},
      files: {},
      extra: readJson(row.extra),
      markers: [row.marker, row.own_marker ?? 0],
      added: { at: row.created_at, by: { id: row.adder_id, name: row.adder_name } },
      changed: { at: row.changed_at, by: { id: row.changer_id, name: row.changer_name } },
      trashed: row.trashed_at,
    }
    for (const { from_id, field_id, to_id, language } of links)
      if (from_id === row.id && isHere({ field_id, language }))
        entry.links[field_id] = [...(entry.links[field_id] ?? []), to_id]
    for (const { entry_id, field_id, file_id, language } of files)
      if (entry_id === row.id && isHere({ field_id, language }))
        entry.files[field_id] = [...(entry.files[field_id] ?? []), file_id]
    return entry
  })
}

/** An entry as it is in one language. */
export async function findEntry(
  db: Database,
  brand: string,
  id: string,
  at = inMain,
): Promise<StoredEntry | undefined> {
  const row = await whole(db, brand, at.key).where('entries.id', '=', id).executeTakeFirst()
  return row && (await readEntries(db, [row], true, at))[0]
}

/** What an entry holds in one language, as it is stored. */
export type Held = Pick<StoredEntry, 'shared' | 'own' | 'texts' | 'links' | 'files'>

/** What an entry holds in each of these languages, by key, in as many queries for many as for one. */
export const heldIn = async (db: Database, id: string, ats: InLanguage[]): Promise<Map<string, Held>> =>
  (await heldBy(db, [id], ats)).get(id) ?? new Map()

/** The same for several entries, by their ID. */
export async function heldBy(db: Database, ids: string[], ats: InLanguage[]): Promise<Map<string, Map<string, Held>>> {
  const keys = [...new Set([mainLanguage, ...ats.map(each => each.key)])]
  const entries = await db.selectFrom('entries').select(['id', 'values']).where('id', 'in', ids).execute()
  const versions = await db
    .selectFrom('versions')
    .select(['entry_id', 'language', 'values'])
    .where('entry_id', 'in', ids)
    .where('language', 'in', keys)
    .execute()
  const texts = await db
    .selectFrom('texts')
    .select(['entry_id', 'field_id', 'text', 'language'])
    .where('entry_id', 'in', ids)
    .where('language', 'in', keys)
    .execute()
  const links = await db
    .selectFrom('links')
    .select(['from_id as entry_id', 'field_id', 'to_id', 'language'])
    .where('from_id', 'in', ids)
    .where('language', 'in', keys)
    .orderBy('place')
    .execute()
  const files = await db
    .selectFrom('file_uses')
    .select(['entry_id', 'field_id', 'file_id', 'language'])
    .where('entry_id', 'in', ids)
    .where('language', 'in', keys)
    .orderBy('place')
    .execute()
  const held = new Map<string, Map<string, Held>>()
  const grouped = <T extends { entry_id: string }>(rows: T[]) => Map.groupBy(rows, each => each.entry_id)
  const [versionsBy, textsBy, linksBy, filesBy] = [grouped(versions), grouped(texts), grouped(links), grouped(files)]
  for (const entry of entries) {
    const of = <T>(rows: Map<string, T[]>) => rows.get(entry.id) ?? []
    const byKey = new Map<string, Held>()
    for (const at of ats) {
      const isHere = ({ field_id, language }: { field_id: string; language: string }) =>
        language === keyFor(at, field_id)
      const own = of(versionsBy).find(each => each.language === at.key)
      const all = <T>(rows: (T & { field_id: string; language: string })[], value: (row: T) => string) => {
        const found: Record<string, string[]> = {}
        for (const row of rows.filter(isHere)) found[row.field_id] = [...(found[row.field_id] ?? []), value(row)]
        return found
      }
      byKey.set(at.key, {
        shared: readJson(entry.values),
        own: own ? readJson(own.values) : {},
        texts: Object.fromEntries(
          of(textsBy)
            .filter(isHere)
            .map(each => [each.field_id, each.text]),
        ),
        links: all(of(linksBy), each => each.to_id),
        files: all(of(filesBy), each => each.file_id),
      })
    }
    held.set(entry.id, byKey)
  }
  return held
}

/** Entries in the order of these IDs, all of one type if in another language. Formatted text can be left out, which keeps lists fast. */
export async function readMany(
  db: Database,
  brand: string,
  ids: string[],
  withTexts: boolean,
  at = inMain,
): Promise<StoredEntry[]> {
  if (!ids.length) return []
  const rows = await whole(db, brand, at.key).where('entries.id', 'in', ids).execute()
  const found = new Map((await readEntries(db, rows, withTexts, at)).map(each => [each.id, each]))
  return ids.flatMap(each => found.get(each) ?? [])
}

/** The entry that was added with this anywhere in the place, and who added it, if one was. */
export const findOnce = (db: Database, brand: string, once: string) =>
  db
    .selectFrom('entries')
    .select(['id', 'created_by as by'])
    .where('brand_id', '=', brand)
    .where('once', '=', once)
    .executeTakeFirst()

/** The keys that a new one has to differ from. */
export async function similarKeys(db: Database, type: string, key: string, except = ''): Promise<string[]> {
  const rows = await db
    .selectFrom('entries')
    .select('key')
    .where('type_id', '=', type)
    .where('id', '!=', except)
    .where(({ or, eb }) => or([eb('key', '=', key), eb('key', 'like', `${key}-%`)]))
    .execute()
  return rows.map(each => each.key)
}

/** Every short name in use in a type, for many new entries at once. */
export async function keysIn(db: Database, type: string): Promise<string[]> {
  const rows = await db.selectFrom('entries').select('key').where('type_id', '=', type).execute()
  return rows.map(each => each.key)
}

/** The parts of an entry that a save writes. */
export interface Writing {
  key: string
  keyFollows: boolean
  shared: StoredValues
  own: StoredValues
  extra: StoredExtra[]
  /** Only those that changed. An empty one is removed. */
  texts: Record<string, string>
  links: Record<string, string[]>
  files: Record<string, string[]>
}

export async function addEntry(
  db: Database,
  brand: string,
  { id: type, fields }: StoredType,
  writing: Writing,
  { by, once, id = newId() }: { by: string; once: string | undefined; id?: string | undefined },
): Promise<string> {
  const at = new Date().toISOString()
  const copies = copiesOf(fields, writing)
  await db
    .insertInto('entries')
    .values({
      id,
      brand_id: brand,
      type_id: type,
      key: writing.key,
      key_follows: writing.keyFollows ? 1 : 0,
      values: JSON.stringify(writing.shared),
      sort: JSON.stringify(copies.sort.shared),
      extra: JSON.stringify(writing.extra),
      extra_values: JSON.stringify(copies.extra),
      once: once ?? null,
      marker: 1,
      created_by: by,
      created_at: at,
      changed_by: by,
      changed_at: at,
    })
    .execute()
  await db
    .insertInto('versions')
    .values({
      brand_id: brand,
      entry_id: id,
      language: mainLanguage,
      values: JSON.stringify(writing.own),
      sort: JSON.stringify(copies.sort.own),
      marker: 1,
    })
    .execute()
  await writeTexts(db, id, mainLanguage, writing.texts)
  await writeWords(db, id, mainLanguage, copies.words)
  await writeLinks(db, brand, id, mainLanguage, writing.links)
  await writeFiles(db, brand, id, writing.files, by, mainLanguage)
  return id
}

/** Returns false, with nothing to undo yet, when someone else changed the same part first. */
/**
 * A copy of an entry, in every language, with what it links to and its files. Its log, history and sends
 * stay with the one it was copied from. Its key follows its title from now on.
 */
export async function copyEntry(
  db: Database,
  brand: string,
  from: string,
  { key, by, once }: { key: string; by: string; once: string | undefined },
): Promise<string> {
  const id = newId()
  const at = new Date().toISOString()
  const one = sql<number>`1`
  await db
    .insertInto('entries')
    .columns([
      ...(['id', 'brand_id', 'type_id', 'key', 'key_follows', 'values', 'sort', 'extra', 'extra_values'] as const),
      ...(['once', 'marker', 'created_by', 'created_at', 'changed_by', 'changed_at'] as const),
    ])
    .expression(
      db
        .selectFrom('entries')
        .select(({ val, ref }) => [
          val(id).as('id'),
          ref('brand_id').as('brand_id'),
          ref('type_id').as('type_id'),
          val(key).as('key'),
          one.as('key_follows'),
          ...(['values', 'sort', 'extra', 'extra_values'] as const).map(each => ref(each).as(each)),
          sql<string | null>`${once ?? null}`.as('once'),
          one.as('marker'),
          val(by).as('created_by'),
          val(at).as('created_at'),
          val(by).as('changed_by'),
          val(at).as('changed_at'),
        ])
        .where('brand_id', '=', brand)
        .where('id', '=', from),
    )
    .execute()
  await db
    .insertInto('versions')
    .columns(['brand_id', 'entry_id', 'language', 'values', 'sort', 'marker'])
    .expression(
      db
        .selectFrom('versions')
        .select(({ val, ref }) => [
          ref('brand_id').as('brand_id'),
          val(id).as('entry_id'),
          ...(['language', 'values', 'sort'] as const).map(each => ref(each).as(each)),
          one.as('marker'),
        ])
        .where('brand_id', '=', brand)
        .where('entry_id', '=', from),
    )
    .execute()
  for (const table of ['texts', 'words'] as const)
    await db
      .insertInto(table)
      .columns(['entry_id', 'language', 'field_id', 'text'])
      .expression(
        db
          .selectFrom(table)
          .select(({ val, ref }) => [
            val(id).as('entry_id'),
            ...(['language', 'field_id', 'text'] as const).map(each => ref(each).as(each)),
          ])
          .where('entry_id', '=', from),
      )
      .execute()
  await db
    .insertInto('links')
    .columns(['brand_id', 'from_id', 'field_id', 'language', 'to_id', 'place'])
    .expression(
      db
        .selectFrom('links')
        .select(({ val, ref }) => [
          ref('brand_id').as('brand_id'),
          val(id).as('from_id'),
          ...(['field_id', 'language', 'to_id', 'place'] as const).map(each => ref(each).as(each)),
        ])
        .where('brand_id', '=', brand)
        .where('from_id', '=', from),
    )
    .execute()
  const files = await db
    .insertInto('file_uses')
    .columns(['brand_id', 'entry_id', 'field_id', 'language', 'file_id', 'place'])
    .expression(
      db
        .selectFrom('file_uses')
        .select(({ val, ref }) => [
          ref('brand_id').as('brand_id'),
          val(id).as('entry_id'),
          ...(['field_id', 'language', 'file_id', 'place'] as const).map(each => ref(each).as(each)),
        ])
        .where('brand_id', '=', brand)
        .where('entry_id', '=', from),
    )
    .returning('file_id')
    .execute()
  await settle(
    db,
    files.map(each => each.file_id),
    { by },
  )
  return id
}

export async function changeEntry(
  db: Database,
  brand: string,
  fields: StoredField[],
  { id, markers: [shared, own] }: StoredEntry,
  writing: Writing,
  // Without a name, it doesn't count as a change to the entry itself.
  { by, raises, at = inMain }: { by?: string; raises: { shared: boolean; own: boolean }; at?: InLanguage },
): Promise<boolean> {
  // Another language has its own copies, made from its own values and those it keeps for fields that stopped varying.
  const isMain = at.key === mainLanguage
  const isOwn = (field: string) => at.varies.includes(field)
  const textsOf = (own: boolean) =>
    Object.fromEntries(Object.entries(writing.texts).filter(([field]) => isOwn(field) === own))
  const copies = isMain ? copiesOf(fields, writing) : copiesOf(fields, { ...writing, own: {}, texts: textsOf(false) })
  const ownCopies = isMain
    ? copies
    : copiesOf(fields, { shared: {}, own: writing.own, extra: [], texts: textsOf(true) })
  const entry = await db
    .updateTable('entries')
    .set({
      key: writing.key,
      key_follows: writing.keyFollows ? 1 : 0,
      values: JSON.stringify(writing.shared),
      sort: JSON.stringify(copies.sort.shared),
      extra: JSON.stringify(writing.extra),
      extra_values: JSON.stringify(copies.extra),
      marker: shared + (raises.shared ? 1 : 0),
      ...(by ? { changed_by: by, changed_at: new Date().toISOString() } : {}),
    })
    .where('brand_id', '=', brand)
    .where('id', '=', id)
    .where('marker', '=', shared)
    .executeTakeFirst()
  const version = { values: JSON.stringify(writing.own), sort: JSON.stringify(ownCopies.sort.own) }
  // A language that nothing was written in yet gets its version with the first thing that is.
  const isFirst = own === 0
  const isSaved = isFirst
    ? !raises.own ||
      (
        await db
          .insertInto('versions')
          .values({ ...version, brand_id: brand, entry_id: id, language: at.key, marker: 1 })
          .onConflict(conflict => conflict.columns(['entry_id', 'language']).doNothing())
          .executeTakeFirst()
      ).numInsertedOrUpdatedRows! > 0n
    : (
        await db
          .updateTable('versions')
          .set({ ...version, marker: own + (raises.own ? 1 : 0) })
          .where('entry_id', '=', id)
          .where('language', '=', at.key)
          .where('marker', '=', own)
          .executeTakeFirst()
      ).numUpdatedRows > 0n
  if (!entry.numUpdatedRows || !isSaved) return false
  for (const [key, texts] of bySide(at, writing.texts)) await writeTexts(db, id, key, texts)
  const texts = fields.filter(each => placeOf(each) === 'texts').map(each => each.id)
  const untouched = texts.filter(each => !(each in writing.texts))
  if (isMain) await writeWords(db, id, mainLanguage, copies.words, untouched)
  else {
    await writeWords(db, id, mainLanguage, copies.words, [...untouched, ...at.varies])
    // What it keeps for a field that stopped varying keeps its words too. Search leaves those out meanwhile.
    const kept = texts.filter(each => !isOwn(each) || !(each in writing.texts))
    await writeWords(db, id, at.key, ownCopies.words, kept)
  }
  for (const [key, links] of bySide(at, writing.links)) await writeLinks(db, brand, id, key, links)
  for (const [key, files] of bySide(at, writing.files)) await writeFiles(db, brand, id, files, by, key)
  return true
}

/**
 * Says that an entry was changed, which also keeps anyone else from changing it until the save is over.
 * What was read before that may be out of date.
 */
export const touchEntry = (db: Database, brand: string, id: string, by: string, at: string) =>
  db
    .updateTable('entries')
    .set({ changed_by: by, changed_at: at })
    .where('brand_id', '=', brand)
    .where('id', '=', id)
    .execute()

async function writeTexts(db: Database, entry: string, language: string, texts: Record<string, string>) {
  for (const [field, text] of Object.entries(texts)) {
    const key = { entry_id: entry, language, field_id: field }
    if (text)
      await db
        .insertInto('texts')
        .values({ ...key, text })
        .onConflict(conflict => conflict.columns(['entry_id', 'language', 'field_id']).doUpdateSet({ text }))
        .execute()
    else
      await db
        .deleteFrom('texts')
        .where('entry_id', '=', entry)
        .where('language', '=', language)
        .where('field_id', '=', field)
        .execute()
  }
}

async function writeLinks(
  db: Database,
  brand: string,
  from: string,
  language: string,
  links: Record<string, string[]>,
) {
  for (const [field, ids] of Object.entries(links)) {
    await db
      .deleteFrom('links')
      .where('from_id', '=', from)
      .where('field_id', '=', field)
      .where('language', '=', language)
      .execute()
    if (!ids.length) continue
    const same = { brand_id: brand, from_id: from, field_id: field, language }
    await db
      .insertInto('links')
      .values(ids.map((to_id, place) => ({ ...same, to_id, place })))
      .execute()
  }
}

/** Puts an entry in the trash, or takes it out again. */
export async function setTrashed(db: Database, brand: string, id: string, at: string | null) {
  await db
    .updateTable('entries')
    .set(({ eb }) => ({ trashed_at: at, marker: eb('marker', '+', 1) }))
    .where('brand_id', '=', brand)
    .where('id', '=', id)
    .execute()
}

/**
 * Deletes an entry with its text, its links, and the files that nothing else uses.
 * Entries that linked to it change too, so their markers go up.
 */
export async function deleteEntry(db: Database, brand: string, id: string) {
  await db
    .updateTable('entries')
    .set(({ eb }) => ({ marker: eb('marker', '+', 1) }))
    .where('brand_id', '=', brand)
    .where('id', 'in', db.selectFrom('links').select('from_id').where('to_id', '=', id))
    .execute()
  const files = await filesOf(db, id)
  await db.deleteFrom('entries').where('brand_id', '=', brand).where('id', '=', id).execute()
  await settle(db, files, 'for good')
}

/** Entries that have been in the trash since before some moment. */
export const trashedBefore = (db: Database, moment: string, limit: number) =>
  db
    .selectFrom('entries')
    .select(['id', 'brand_id as brand'])
    .where('trashed_at', '<', moment)
    .orderBy('trashed_at')
    .limit(limit)
    .execute()

/** Clears the copies of deleted text that the built-in database still keeps beside its file. */
export async function forget(db: Database) {
  if (!isPostgres(db)) await sql`PRAGMA wal_checkpoint(TRUNCATE)`.execute(db)
}

const linked = (db: Database, brand: string, language?: string) =>
  language
    ? entries(db, brand)
        .leftJoin('versions as here', join =>
          join.onRef('here.entry_id', '=', 'entries.id').on('here.language', '=', language),
        )
        .select(['entries.id', 'entries.type_id as type', 'entries.trashed_at'])
        // Only where its type shows that language. Otherwise, or until it has a name there, that of the first.
        .select(from =>
          sql<string | null>`coalesce(case when ${from.ref('types.languages')} = 1
            then nullif(${from.ref('here.values')} ->> ${from.ref('types.title_field')}, '') end,
            ${titleIn(from as unknown as From, 'main.values')})`.as('title'),
        )
    : entries(db, brand)
        .select(['entries.id', 'entries.type_id as type', 'entries.trashed_at'])
        .select(from => titleIn(from as unknown as From, 'main.values').as('title'))

const readLinked = (row: { id: string; type: string; title: string | null; trashed_at: string | null }): Linked => ({
  id: row.id,
  type: row.type,
  title: row.title ?? '',
  trashed: row.trashed_at !== null,
})

/** What these IDs are called, perhaps in another language. Those that don't exist are left out. */
export async function nameEntries(db: Database, brand: string, ids: string[], language?: string): Promise<Linked[]> {
  if (!ids.length) return []
  return (await linked(db, brand, language).where('entries.id', 'in', ids).execute()).map(readLinked)
}

/** Entries of these types with some words in their title. Without any, the newest. */
export async function searchTitles(
  db: Database,
  brand: string,
  { types, text, limit }: { types: string[]; text: string; limit: number },
): Promise<Linked[]> {
  if (!types.length) return []
  const words = plain(text).split(/\s+/).filter(Boolean)
  let query = linked(db, brand)
    .where('entries.trashed_at', 'is', null)
    .where('entries.type_id', 'in', types)
    .orderBy('entries.id', 'desc')
    .limit(limit)
  for (const word of words) {
    const pattern = `%${word.replace(/[\\%_]/g, '\\$&')}%`
    query = query.where(
      from => sql<boolean>`${titleIn(from as unknown as From, 'main.sort')} like ${pattern} escape '\\'`,
    )
  }
  return (await query.execute()).map(readLinked)
}

/** What links to an entry, from these types only, and not with one of the hidden fields. */
export async function linksTo(
  db: Database,
  brand: string,
  id: string,
  { types, hidden, after, limit }: { types: string[]; hidden: string[]; after: string; limit: number },
): Promise<LinkBack[]> {
  if (!types.length) return []
  const links = db
    .selectFrom('links')
    .where('to_id', '=', id)
    .$if(hidden.length > 0, query => query.where('field_id', 'not in', hidden))
  const rows = await linked(db, brand)
    .select(['entries.extra', 'types.fields'])
    .where('entries.id', 'in', links.select('from_id'))
    .where('entries.trashed_at', 'is', null)
    .where('entries.type_id', 'in', types)
    .$if(after !== '', query => query.where('entries.id', '<', after))
    .orderBy('entries.id', 'desc')
    .limit(limit)
    .execute()
  const by = await links.select(['from_id', 'field_id']).execute()
  return rows.map(({ extra, fields, ...row }) => {
    const all: { id: string; name: string }[] = [...readJson(fields), ...readJson(extra)]
    const used = by.filter(each => each.from_id === row.id).map(each => each.field_id)
    return { ...readLinked(row), fields: all.filter(each => used.includes(each.id)).map(each => each.name) }
  })
}

/**
 * Whether anything apart from these entries, and those that are put back as they were, links to them, in a field, a
 * text or a note. Or whether what was made with them has anything else in it now: entries or views in their types, or
 * plans and sends on their channels.
 */
export async function anythingElseAt(
  db: Database,
  brand: string,
  { entries, back, types, views, channels }: Record<'entries' | 'back' | 'types' | 'views' | 'channels', string[]>,
): Promise<boolean> {
  const ours = new Set([...entries, ...back])
  for (let i = 0; i < entries.length; i += 500) {
    const part = entries.slice(i, i + 500)
    const linked = await db
      .selectFrom('links')
      .select('from_id as id')
      .where('brand_id', '=', brand)
      .where('to_id', 'in', part)
      .execute()
    const noted = await db
      .selectFrom('log_links')
      .innerJoin('log', 'log.id', 'log_links.log_id')
      .select('log.entry_id as id')
      .where('log_links.brand_id', '=', brand)
      .where('log_links.to_id', 'in', part)
      .execute()
    if ([...linked, ...noted].some(each => !ours.has(each.id))) return true
  }
  if (channels.length) {
    for (const table of ['releases', 'sends'] as const) {
      const on = await db
        .selectFrom(table)
        .select('entry_id as id')
        .where('brand_id', '=', brand)
        .where('channel_id', 'in', channels)
        .execute()
      if (on.some(each => !ours.has(each.id))) return true
    }
  }
  if (!types.length) return false
  const inTypes = await db
    .selectFrom('entries')
    .select('id')
    .where('brand_id', '=', brand)
    .where('type_id', 'in', types)
    .execute()
  const seen = await db
    .selectFrom('views')
    .select('id')
    .where('brand_id', '=', brand)
    .where('type_id', 'in', types)
    .execute()
  return inTypes.some(each => !ours.has(each.id)) || seen.some(each => !views.includes(each.id))
}
