// The languages a place writes in, and where the text of each is kept.

import { sql } from 'kysely'
import type { Database } from './database.ts'

/**
 * Where a type keeps the language it was first written in, together with what all languages share.
 * Each other language is kept under its code. So switching languages on or off moves nothing.
 * A query on a table with languages names one, unless it is about all of them, as when deleting.
 */
export const mainLanguage = 'main'

/** The language to read or write, and the fields that have their own value in it. */
export interface InLanguage {
  /** "main", or the code of another language. */
  key: string
  /** The IDs of the fields that vary by language. */
  varies: string[]
}
export const inMain: InLanguage = { key: mainLanguage, varies: [] }

/** Where a field keeps its text, its links and its files, in this language. */
export const keyFor = ({ key, varies }: InLanguage, field: string) => (varies.includes(field) ? key : mainLanguage)

/** Splits what belongs to fields by where each is kept. */
export function bySide<T>(at: InLanguage, record: Record<string, T>): [string, Record<string, T>][] {
  const sides = Map.groupBy(Object.entries(record), ([field]) => keyFor(at, field))
  return [...sides].map(([key, entries]) => [key, Object.fromEntries(entries)])
}

/** Sets the languages in order. One that is left out is removed, and its text is kept in case it comes back. */
export async function writeLanguages(db: Database, brand: string, codes: string[], language: string) {
  await db
    .insertInto('languages')
    .values(codes.map((code, place) => ({ brand_id: brand, code, place, removed_at: null })))
    .onConflict(conflict =>
      conflict
        .columns(['brand_id', 'code'])
        .doUpdateSet(({ ref }) => ({ place: ref('excluded.place'), removed_at: null })),
    )
    .execute()
  await db
    .updateTable('languages')
    .set({ removed_at: new Date().toISOString() })
    .where('brand_id', '=', brand)
    .where('code', 'not in', codes)
    .where('removed_at', 'is', null)
    .execute()
  await db.updateTable('brands').set({ default_language: language }).where('id', '=', brand).execute()
}

/** Whether any entry of a type has something in a language. Anything in one starts with its version. */
export async function isWrittenIn(db: Database, type: string, code: string) {
  const found = await db
    .selectFrom('versions')
    .select('entry_id')
    .where('language', '=', code)
    .where('entry_id', 'in', db.selectFrom('entries').select('id').where('type_id', '=', type))
    .limit(1)
    .executeTakeFirst()
  return found !== undefined
}

/** The languages other than the first that an entry has something of its own in, in the fields that vary. */
export const writtenIn = async (db: Database, entry: string, varies: string[]): Promise<Set<string>> =>
  (await writtenBy(db, [entry], varies)).get(entry) ?? new Set()

/** The same for several entries, by their ID. */
export async function writtenBy(db: Database, entries: string[], varies: string[]): Promise<Map<string, Set<string>>> {
  const found = new Map<string, Set<string>>()
  for (const [entry, languages] of await fieldsWritten(db, entries, varies)) found.set(entry, new Set(languages.keys()))
  return found
}

/** Which of the fields that vary each language other than the first has a value in, by entry and by language. */
export async function fieldsWritten(
  db: Database,
  entries: string[],
  varies: string[],
): Promise<Map<string, Map<string, Set<string>>>> {
  const found = new Map<string, Map<string, Set<string>>>()
  if (!varies.length || !entries.length) return found
  const rows = await db
    .selectFrom('versions')
    .select(['entry_id', 'language', sql<string>`cast(${sql.ref('values')} as text)`.as('values')])
    .select(sql<string | null>`null`.as('field'))
    .where('entry_id', 'in', entries)
    .where('language', '<>', mainLanguage)
    .unionAll(
      db
        .selectFrom('texts')
        .select(['entry_id', 'language', sql<string>`''`.as('values'), 'field_id as field'])
        .where('entry_id', 'in', entries)
        .where('language', '<>', mainLanguage)
        .where('text', '<>', ''),
    )
    .execute()
  // What a language kept for a field that no longer varies doesn't count.
  for (const { entry_id, language, values, field } of rows)
    for (const each of (field ? [field] : Object.keys(JSON.parse(values))).filter(one => varies.includes(one))) {
      const languages = found.get(entry_id) ?? found.set(entry_id, new Map()).get(entry_id)!
      languages.set(language, (languages.get(language) ?? new Set()).add(each))
    }
  return found
}
