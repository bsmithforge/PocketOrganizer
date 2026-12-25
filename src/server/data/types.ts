// Types, and the fields each one has.

import type { Openness } from '../../shared/access.ts'
import type { EntryType, Field, LanguageFiles } from '../../shared/types.ts'
import type { Database } from './database.ts'
import { newId } from './ids.ts'
import { readJson } from './tables.ts'

/** Whether it varies by language also decides where its values are kept. See values.ts. */
export type StoredField = Field

export interface StoredType extends Omit<EntryType, 'fields' | 'level' | 'entries'> {
  fields: StoredField[]
}

/** Every type in a brand, with only what decides who can see it. */
export async function typesIn(db: Database, brand: string): Promise<Openness[]> {
  const rows = await db
    .selectFrom('types')
    .select(['id', 'private'])
    .where('brand_id', '=', brand)
    .orderBy('id')
    .execute()
  return rows.map(each => ({ id: each.id, private: each.private === 1 }))
}

export async function listTypes(db: Database, brand: string, id?: string): Promise<StoredType[]> {
  const rows = await db
    .selectFrom('types')
    .select(['id', 'key', 'name', 'plural', 'icon', 'color', 'private', 'fields', 'guidance', 'languages', 'language'])
    .select(['translations', 'sending', 'channels', 'calendar', 'dates', 'lanes', 'language_files', 'marker'])
    .where('brand_id', '=', brand)
    .$if(id !== undefined, query => query.where('id', '=', id!))
    .orderBy('id')
    .execute()
  return rows.map(({ lanes, language_files, ...each }) => ({
    ...each,
    ...(lanes ? { lanes } : {}),
    ...(language_files ? { languageFiles: language_files as LanguageFiles } : {}),
    private: each.private === 1,
    languages: each.languages === 1,
    sending: each.sending === 1,
    channels: readJson(each.channels),
    calendar: each.calendar === 1,
    dates: readJson(each.dates),
    fields: readJson(each.fields),
    translations: readJson(each.translations),
  }))
}

/** How many entries each type has, apart from those in the trash, and how many are in the trash. */
export async function countEntries(db: Database, brand: string): Promise<Map<string, Counts>> {
  const rows = await db
    .selectFrom('entries')
    .select(({ fn }) => [
      'type_id',
      fn.countAll<number | string>().as('all'),
      fn.count<number | string>('trashed_at').as('trashed'),
    ])
    .where('brand_id', '=', brand)
    .groupBy('type_id')
    .execute()
  return new Map(
    rows.map(each => [
      each.type_id,
      { entries: Number(each.all) - Number(each.trashed), trashed: Number(each.trashed) },
    ]),
  )
}

export interface Counts {
  entries: number
  trashed: number
}

/** Whether a type has any entries at all, also in the trash. */
export const hasEntries = async (db: Database, type: string) =>
  (await db.selectFrom('entries').select('id').where('type_id', '=', type).limit(1).executeTakeFirst()) !== undefined

const titleOf = (fields: StoredField[]) => fields.find(each => each.title)!.id

export async function addType(
  db: Database,
  brand: string,
  { languageFiles, ...type }: Omit<StoredType, 'id' | 'marker'>,
  madeBy: string,
) {
  const id = newId()
  await db
    .insertInto('types')
    .values({
      ...type,
      language_files: languageFiles === 'first_language_first' ? languageFiles : null,
      id,
      brand_id: brand,
      private: type.private ? 1 : 0,
      languages: type.languages ? 1 : 0,
      sending: type.sending ? 1 : 0,
      channels: JSON.stringify(type.channels),
      calendar: type.calendar ? 1 : 0,
      dates: JSON.stringify(type.dates),
      lanes: type.lanes ?? null,
      translations: JSON.stringify(type.translations),
      // A type can link to itself before it has an ID.
      fields: JSON.stringify(type.fields).replaceAll('"self"', JSON.stringify(id)),
      title_field: titleOf(type.fields),
      marker: 1,
      created_by: madeBy,
      created_at: new Date().toISOString(),
    })
    .execute()
  return id
}

/** Returns false when someone else changed the type first. */
export async function changeType(
  db: Database,
  brand: string,
  { id, marker, fields, languageFiles, ...type }: StoredType,
) {
  const { numUpdatedRows } = await db
    .updateTable('types')
    .set({
      ...type,
      language_files: languageFiles === 'first_language_first' ? languageFiles : null,
      private: type.private ? 1 : 0,
      languages: type.languages ? 1 : 0,
      sending: type.sending ? 1 : 0,
      channels: JSON.stringify(type.channels),
      calendar: type.calendar ? 1 : 0,
      dates: JSON.stringify(type.dates),
      lanes: type.lanes ?? null,
      translations: JSON.stringify(type.translations),
      fields: JSON.stringify(fields),
      title_field: titleOf(fields),
      marker: marker + 1,
    })
    .where('brand_id', '=', brand)
    .where('id', '=', id)
    .where('marker', '=', marker)
    .executeTakeFirst()
  return numUpdatedRows > 0n
}

export async function removeType(db: Database, brand: string, id: string) {
  await db.deleteFrom('types').where('brand_id', '=', brand).where('id', '=', id).execute()
}
