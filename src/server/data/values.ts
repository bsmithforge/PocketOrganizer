// The values of one field, across every entry of its type.

import { type RawBuilder, sql } from 'kysely'
import { rules, wordsIn } from '../../shared/fields/index.ts'
import { entriesIn, filesIn } from '../../shared/text/links.ts'
import { isPostgres } from './column-types.ts'
import type { Database } from './database.ts'
import { type LetGo, settle } from './files.ts'
import { mainLanguage } from './languages.ts'
import { readJson } from './tables.ts'
import type { StoredField } from './types.ts'

export interface FieldValue {
  entry: string
  language: string
  value: unknown
  /** The files that a formatted text uses. Whoever wrote it was allowed to open them. */
  files?: string[]
}

type Place = 'entries' | 'versions' | 'texts' | 'links' | 'files'
/**
 * Where a field keeps the values of the language a type was first written in. Every other language keeps
 * its values in its own version, also those of a field that stopped varying, which come back if it varies again.
 */
export const placeOf = ({ kind, perLanguage }: Pick<StoredField, 'kind' | 'perLanguage'>): Place =>
  kind === 'link'
    ? 'links'
    : kind === 'file'
      ? 'files'
      : kind === 'rich_text'
        ? 'texts'
        : perLanguage
          ? 'versions'
          : 'entries'

const entriesOf = (db: Database, type: string) => db.selectFrom('entries').select('id').where('type_id', '=', type)
const placeIn = (field: StoredField, language: string) =>
  language !== mainLanguage && placeOf(field) === 'entries' ? 'versions' : placeOf(field)

/**
 * Reads every value of a field in every language, apart from links and files, also from entries in the trash.
 * Empty ones are left out.
 */
export async function readField(db: Database, type: string, field: StoredField): Promise<FieldValue[]> {
  const place = placeOf(field)
  if (place === 'texts') {
    const texts = await db
      .selectFrom('texts')
      .select(['entry_id as entry', 'language', 'text as value'])
      .where('field_id', '=', field.id)
      .where('entry_id', 'in', entriesOf(db, type))
      .orderBy('entry_id')
      .execute()
    const uses = await db
      .selectFrom('file_uses')
      .select(['entry_id', 'language', 'file_id'])
      .where('field_id', '=', field.id)
      .where('entry_id', 'in', entriesOf(db, type))
      .execute()
    const by = Map.groupBy(uses, each => `${each.entry_id} ${each.language}`)
    return texts.map(each => {
      const files = by.get(`${each.entry} ${each.language}`)
      return files ? { ...each, files: files.map(one => one.file_id) } : each
    })
  }
  // As text, because one of the databases would otherwise give back text without its quotes.
  const value = sql<string | null>`cast(${sql.ref('values')} -> ${sql.lit(field.id)} as text)`.as('value')
  const versions = await db
    .selectFrom('versions')
    .select(['entry_id as entry', 'language', value])
    .where('entry_id', 'in', entriesOf(db, type))
    .orderBy('entry_id')
    .execute()
  const shared =
    place === 'entries'
      ? await db
          .selectFrom('entries')
          .select(['id as entry', value])
          .where('type_id', '=', type)
          .orderBy('id')
          .execute()
      : []
  const rows = [...shared.map(each => ({ ...each, language: mainLanguage })), ...versions]
  return rows.filter(each => each.value !== null).map(each => ({ ...each, value: JSON.parse(each.value!) }))
}

/** Removes every value of a field, in every language unless one is named. "how" is about the files in it. */
export async function clearField(db: Database, type: string, field: StoredField, how: LetGo, only?: string) {
  const place = placeOf(field)
  const isNamed = only !== undefined
  const named = only ?? mainLanguage
  await db
    .deleteFrom('words')
    .where('field_id', '=', field.id)
    .where('entry_id', 'in', entriesOf(db, type))
    .$if(isNamed, query => query.where('language', '=', named))
    .execute()
  if (place === 'texts')
    await db
      .deleteFrom('texts')
      .where('field_id', '=', field.id)
      .where('entry_id', 'in', entriesOf(db, type))
      .$if(isNamed, query => query.where('language', '=', named))
      .execute()
  // Formatted text can have links and files too.
  if (place === 'links' || place === 'texts')
    await db
      .deleteFrom('links')
      .where('field_id', '=', field.id)
      .where('from_id', 'in', entriesOf(db, type))
      .$if(isNamed, query => query.where('language', '=', named))
      .execute()
  if (place === 'files' || place === 'texts') {
    const removed = await db
      .deleteFrom('file_uses')
      .where('field_id', '=', field.id)
      .where('entry_id', 'in', entriesOf(db, type))
      .$if(isNamed, query => query.where('language', '=', named))
      .returning('file_id')
      .execute()
    const files = removed.map(each => each.file_id)
    await settle(db, files, how)
  }
  if (place === 'links' || place === 'files' || place === 'texts') return
  const without = (column: string): RawBuilder<string> =>
    isPostgres(db)
      ? sql`${sql.ref(column)} - ${sql.lit(field.id)}`
      : sql`json_remove(${sql.ref(column)}, ${sql.lit(`$."${field.id}"`)})`
  const change = { values: without('values'), sort: without('sort') }
  // Other languages keep their values in their own versions, whatever the field does.
  if (place === 'versions' || !isNamed || named !== mainLanguage)
    await db
      .updateTable('versions')
      .set(change)
      .where('entry_id', 'in', entriesOf(db, type))
      .$if(isNamed, query => query.where('language', '=', named))
      .execute()
  if (place === 'entries' && named === mainLanguage)
    await db.updateTable('entries').set(change).where('type_id', '=', type).execute()
}

/** Gives each language that a value is about to be written in its version, if nothing was written in it yet. */
export async function startVersions(db: Database, brand: string, values: FieldValue[]) {
  const rows = values
    .filter(each => each.language !== mainLanguage)
    .map(({ entry, language }) => ({ brand_id: brand, entry_id: entry, language, values: '{}', sort: '{}', marker: 0 }))
  for (let i = 0; i < rows.length; i += 200)
    await db
      .insertInto('versions')
      .values(rows.slice(i, i + 200))
      .onConflict(conflict => conflict.columns(['entry_id', 'language']).doNothing())
      .execute()
}

/** Stores values for a field that has none yet. Raises each marker, so that nobody saves over them unseen. */
export async function writeField(db: Database, field: StoredField, values: FieldValue[]) {
  for (const { entry, language, value, files = [] } of values) {
    const place = placeIn(field, language)
    const words = wordsIn(field.kind, value)
    const row = { entry_id: entry, language, field_id: field.id, text: words }
    if (words) await db.insertInto('words').values(row).execute()
    if (place === 'texts') {
      await db
        .insertInto('texts')
        .values({ entry_id: entry, language, field_id: field.id, text: value as string })
        .execute()
      await linkText(db, { entry, language, field: field.id }, value as string, files)
      await db
        .updateTable('versions')
        .set(({ eb }) => ({ marker: eb('marker', '+', 1) }))
        .where('entry_id', '=', entry)
        .where('language', '=', language)
        .execute()
      continue
    }
    const sort = rules[field.kind].sort?.(value)
    const add = (column: string, added: unknown): RawBuilder<string> =>
      isPostgres(db)
        ? sql`${sql.ref(column)} || ${JSON.stringify({ [field.id]: added })}::jsonb`
        : sql`json_set(${sql.ref(column)}, ${sql.lit(`$."${field.id}"`)}, json(${JSON.stringify(added)}))`
    const change = {
      values: add('values', value),
      ...(sort === undefined ? {} : { sort: add('sort', sort) }),
      marker: sql<number>`marker + 1`,
    }
    if (place === 'versions')
      await db
        .updateTable('versions')
        .set(change)
        .where('entry_id', '=', entry)
        .where('language', '=', language)
        .execute()
    else await db.updateTable('entries').set(change).where('id', '=', entry).execute()
  }
}

/** Remembers what a text links to, apart from what isn't there any more. */
async function linkText(
  db: Database,
  at: { entry: string; language: string; field: string },
  text: string,
  had: string[],
) {
  // Only those it had already. Using a file lets others open it, so a text alone must not be enough.
  const files = filesIn(text).filter(each => had.includes(each))
  if (files.length) {
    await db
      .insertInto('file_uses')
      .columns(['brand_id', 'entry_id', 'field_id', 'language', 'file_id', 'place'])
      .expression(
        db
          .selectFrom('files')
          .select(({ val, ref }) => [
            ref('brand_id').as('brand_id'),
            val(at.entry).as('entry_id'),
            val(at.field).as('field_id'),
            val(at.language).as('language'),
            ref('id').as('file_id'),
            sql<number>`0`.as('place'),
          ])
          .where('id', 'in', files),
      )
      .execute()
    await settle(db, files, { by: undefined })
  }
  const ids = entriesIn(text)
  if (!ids.length) return
  const rows = await db
    .selectFrom('entries')
    .innerJoin('entries as from', 'from.brand_id', 'entries.brand_id')
    .select(['entries.brand_id', 'from.id as from_id', 'entries.id as to_id'])
    .where('from.id', '=', at.entry)
    .where('entries.id', 'in', ids)
    .whereRef('entries.id', '!=', 'from.id')
    .execute()
  const links = rows.map(each => ({
    ...each,
    field_id: at.field,
    language: at.language,
    place: ids.indexOf(each.to_id),
  }))
  if (links.length) await db.insertInto('links').values(links).execute()
}

/** Moves the values of the first language when a field starts or stops varying by language. */
export async function moveField(db: Database, type: string, from: StoredField, to: StoredField) {
  const values = (await readField(db, type, from)).filter(each => each.language === mainLanguage)
  await clearField(db, type, from, { by: undefined }, mainLanguage)
  await writeField(db, to, values)
}

/** What entries are called, for showing a few of them. */
export async function titlesOf(db: Database, type: string, fields: StoredField[]): Promise<Map<string, string>> {
  const title = fields.find(each => each.title)!
  const found = await readField(db, type, title)
  const mine = found.filter(each => each.language === mainLanguage)
  return new Map(mine.map(each => [each.entry, each.value as string]))
}

/** The options of a choice that at least one entry uses, or used before if every value was kept. */
export async function usedOptions(db: Database, type: string, field: StoredField): Promise<Set<string>> {
  const found = await readField(db, type, field)
  const records = await db
    .selectFrom('log')
    .select(['earlier', sql<string | null>`cast(value as text)`.as('value')])
    .where('field_id', '=', field.id)
    .where('entry_id', 'in', entriesOf(db, type))
    .execute()
  const kept = records.flatMap(({ value, earlier }) => [
    value === null ? undefined : JSON.parse(value),
    ...readJson(earlier).map(each => each.value),
  ])
  return new Set([...found.map(each => each.value), ...kept].flatMap(each => (each ?? []) as string | string[]))
}
