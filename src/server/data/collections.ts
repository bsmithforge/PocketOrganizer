// Folders someone brought as they are: the shape their files are written in, and each file as it last matched its
// entry, so that they can go back out in that shape with what didn't change exactly as it was.

import type { Database } from './database.ts'
import { newId } from './ids.ts'
import { readJson } from './tables.ts'

export interface CollectionFile {
  entry: string
  language: string
  path: string
  file: string
  state: unknown
  fingerprint: string
}

/** Keeps a folder that was brought in, with each of its files. Many at once, a few hundred to each query. */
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
  for (let i = 0; i < files.length; i += 500)
    await db
      .insertInto('collection_files')
      .values(
        files.slice(i, i + 500).map(each => ({
          collection_id: id,
          brand_id: brand,
          entry_id: each.entry,
          language: each.language,
          path: each.path,
          file: each.file,
          state: JSON.stringify(each.state),
          fingerprint: each.fingerprint,
          marker: 1,
        })),
      )
      .execute()
  return id
}

/** The folders brought into a type, each with its shape. */
export async function collectionsOf(db: Database, brand: string, type: string) {
  const rows = await db
    .selectFrom('collections')
    .selectAll()
    .where('brand_id', '=', brand)
    .where('type_id', '=', type)
    .orderBy('made_at')
    .execute()
  return rows.map(row => ({ id: row.id, name: row.name, shape: readJson(row.shape), marker: row.marker }))
}

/** The files of a folder that was brought in, as they last matched their entries. */
export async function collectionFiles(db: Database, brand: string, collection: string): Promise<CollectionFile[]> {
  const rows = await db
    .selectFrom('collection_files')
    .selectAll()
    .where('brand_id', '=', brand)
    .where('collection_id', '=', collection)
    .execute()
  return rows.map(row => ({
    entry: row.entry_id,
    language: row.language,
    path: row.path,
    file: row.file,
    state: readJson(row.state),
    fingerprint: row.fingerprint,
  }))
}

export async function deleteCollection(db: Database, brand: string, id: string) {
  await db.deleteFrom('collection_files').where('brand_id', '=', brand).where('collection_id', '=', id).execute()
  await db.deleteFrom('collections').where('brand_id', '=', brand).where('id', '=', id).execute()
}
