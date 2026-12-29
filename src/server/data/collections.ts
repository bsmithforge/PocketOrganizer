// Folders someone brought as they are: the shape their files are written in, and each file as it last matched its
// entry, so that they can go back out in that shape with what didn't change exactly as it was.

import type { ExpressionBuilder } from 'kysely'
import type { Database } from './database.ts'
import { newId } from './ids.ts'
import { readJson, type Tables } from './tables.ts'

export interface CollectionFile {
  entry: string
  language: string
  /** The entry's short name when the file last matched it. */
  key: string
  path: string
  file: string
  state: unknown
  fingerprint: string
}

export interface Collection {
  id: string
  /** The type it was brought into. */
  type: string
  name: string
  shape: unknown
  marker: number
}

const most = 500

/** Keeps a folder that was brought in, with each of its files. */
export async function addCollection(
  db: Database,
  brand: string,
  collection: { type: string; name: string; shape: unknown; by: string },
  files: CollectionFile[],
): Promise<string> {
  const id = newId()
  await db
    .insertInto('collections')
    .values({
      id,
      brand_id: brand,
      type_id: collection.type,
      name: collection.name,
      shape: JSON.stringify(collection.shape),
      made_by: collection.by,
      made_at: new Date().toISOString(),
      marker: 1,
    })
    .execute()
  await addFiles(db, brand, id, files)
  return id
}

async function addFiles(db: Database, brand: string, collection: string, files: CollectionFile[]) {
  for (let i = 0; i < files.length; i += most)
    await db
      .insertInto('collection_files')
      .values(
        files.slice(i, i + most).map(each => ({
          collection_id: collection,
          brand_id: brand,
          entry_id: each.entry,
          language: each.language,
          entry_key: each.key,
          path: each.path,
          file: each.file,
          state: JSON.stringify(each.state),
          fingerprint: each.fingerprint,
          marker: 1,
        })),
      )
      .execute()
}

/** The folders brought into a type, each with its shape, the first first. */
export async function collectionsOf(db: Database, brand: string, type: string): Promise<Collection[]> {
  const rows = await db
    .selectFrom('collections')
    .selectAll()
    .where('brand_id', '=', brand)
    .where('type_id', '=', type)
    .orderBy('made_at')
    .execute()
  return rows.map(row => ({
    id: row.id,
    type: row.type_id,
    name: row.name,
    shape: readJson(row.shape),
    marker: row.marker,
  }))
}

const fileOf = (row: {
  entry_id: string
  language: string
  entry_key: string
  path: string
  file: string
  state: unknown
  fingerprint: string
}): CollectionFile => ({
  entry: row.entry_id,
  language: row.language,
  key: row.entry_key,
  path: row.path,
  file: row.file,
  state: readJson(row.state),
  fingerprint: row.fingerprint,
})

/** The files of a folder that was brought in, as they last matched their entries: all, or those of some entries. */
export async function collectionFiles(
  db: Database,
  brand: string,
  collection: string,
  entries?: string[],
): Promise<CollectionFile[]> {
  const found: CollectionFile[] = []
  const all = entries ?? [undefined]
  for (let i = 0; i < all.length; i += most) {
    const some = all.slice(i, i + most)
    let query = db
      .selectFrom('collection_files')
      .selectAll()
      .where('brand_id', '=', brand)
      .where('collection_id', '=', collection)
    if (entries) query = query.where('entry_id', 'in', some as string[])
    found.push(...(await query.execute()).map(fileOf))
  }
  return found
}

/** The files of a folder at these paths, as they last matched their entries. */
export async function collectionFilesAt(db: Database, brand: string, collection: string, paths: string[]) {
  const found: CollectionFile[] = []
  for (let i = 0; i < paths.length; i += most) {
    const rows = await db
      .selectFrom('collection_files')
      .selectAll()
      .where('brand_id', '=', brand)
      .where('collection_id', '=', collection)
      .where('path', 'in', paths.slice(i, i + most))
      .execute()
    found.push(...rows.map(fileOf))
  }
  return found
}

/** Whether most of the first files of a folder write their tops in TOML, as a new one then does too. */
export async function writesToml(db: Database, brand: string, collection: string) {
  const some = await db
    .selectFrom('collection_files')
    .select('file')
    .where('brand_id', '=', brand)
    .where('collection_id', '=', collection)
    .limit(50)
    .execute()
  return some.filter(each => each.file.replace(/^\uFEFF/, '').startsWith('+++')).length * 2 > some.length
}

/** Where each file of a folder is, by its entry and language, without what the files hold. */
export async function collectionPaths(db: Database, brand: string, collection: string) {
  return db
    .selectFrom('collection_files')
    .select(['entry_id as entry', 'language', 'path'])
    .where('brand_id', '=', brand)
    .where('collection_id', '=', collection)
    .execute()
}

/**
 * Puts files of a folder in place of those it had for the same entries and languages, or at the same paths, and gives
 * those it had, so that Undo can put them back.
 */
export async function replaceFiles(
  db: Database,
  brand: string,
  collection: string,
  files: CollectionFile[],
): Promise<CollectionFile[]> {
  const had: CollectionFile[] = []
  for (let i = 0; i < files.length; i += most) {
    const some = files.slice(i, i + most)
    const where = (eb: ExpressionBuilder<Tables, 'collection_files'>) =>
      eb.and([
        eb('brand_id', '=', brand),
        eb('collection_id', '=', collection),
        eb.or([
          eb(
            'path',
            'in',
            some.map(each => each.path),
          ),
          ...some.map(each => eb.and([eb('entry_id', '=', each.entry), eb('language', '=', each.language)])),
        ]),
      ])
    had.push(...(await db.selectFrom('collection_files').selectAll().where(where).execute()).map(fileOf))
    await db.deleteFrom('collection_files').where(where).execute()
  }
  await addFiles(db, brand, collection, files)
  await db
    .updateTable('collections')
    .set(eb => ({ marker: eb('marker', '+', 1) }))
    .where('brand_id', '=', brand)
    .where('id', '=', collection)
    .execute()
  return had
}

/** Takes the files of some entries out of a folder, as when they go to the trash, and gives what they were. */
export async function removeFiles(db: Database, brand: string, collection: string, entries: string[]) {
  const had = await collectionFiles(db, brand, collection, entries)
  for (let i = 0; i < entries.length; i += most)
    await db
      .deleteFrom('collection_files')
      .where('brand_id', '=', brand)
      .where('collection_id', '=', collection)
      .where('entry_id', 'in', entries.slice(i, i + most))
      .execute()
  return had
}

/** Puts back what a folder held before, as Undo does: the files it had in place of those it was given since. */
export async function putBack(
  db: Database,
  brand: string,
  collection: string,
  given: Pick<CollectionFile, 'entry' | 'language'>[],
  had: CollectionFile[],
) {
  for (let i = 0; i < given.length; i += most) {
    const some = given.slice(i, i + most)
    await db
      .deleteFrom('collection_files')
      .where('brand_id', '=', brand)
      .where('collection_id', '=', collection)
      .where(eb =>
        eb.or(some.map(each => eb.and([eb('entry_id', '=', each.entry), eb('language', '=', each.language)]))),
      )
      .execute()
  }
  await addFiles(db, brand, collection, had)
}

/** Changes how the files of a folder hold their entries, as when its type was given a field for a name they have. */
export async function shapeCollection(db: Database, brand: string, id: string, shape: unknown) {
  await db
    .updateTable('collections')
    .set({ shape: JSON.stringify(shape) })
    .where('brand_id', '=', brand)
    .where('id', '=', id)
    .execute()
}

export async function deleteCollection(db: Database, brand: string, id: string) {
  await db.deleteFrom('collection_files').where('brand_id', '=', brand).where('collection_id', '=', id).execute()
  await db.deleteFrom('collections').where('brand_id', '=', brand).where('id', '=', id).execute()
}
