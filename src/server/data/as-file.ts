// Entries as files: what other entries are called in them, and the copies of the files given out.

import type { Database } from './database.ts'
import { newId } from './ids.ts'
import { readJson } from './tables.ts'

/** An entry as a file names it: by the short names of its type and of itself. */
export interface Named {
  id: string
  type: string
  name: string
  trashed: boolean
}

/** The entries with these IDs, or these names such as "person/jo-park", in one go. */
export async function entriesNamed(
  db: Database,
  brand: string,
  { ids, names }: { ids: string[]; names: string[] },
): Promise<Named[]> {
  const pairs = names.map(each => each.split('/') as [string, string])
  if (!ids.length && !pairs.length) return []
  const rows = await db
    .selectFrom('entries')
    .innerJoin('types', 'types.id', 'entries.type_id')
    .select(['entries.id', 'entries.type_id', 'entries.key', 'types.key as type_key', 'entries.trashed_at'])
    .where('entries.brand_id', '=', brand)
    .where(({ and, eb, or }) =>
      or([
        ...(ids.length ? [eb('entries.id', 'in', ids)] : []),
        ...pairs.map(([type, key]) => and([eb('types.key', '=', type), eb('entries.key', '=', key)])),
      ]),
    )
    .execute()
  return rows.map(row => ({
    id: row.id,
    type: row.type_id,
    name: `${row.type_key}/${row.key}`,
    trashed: row.trashed_at !== null,
  }))
}

/** The last copies of each file that each person was given are kept. */
const kept = 5

export interface Download {
  brand: string
  entry: string
  /** As it is stored. See languages.ts. */
  language: string
  user: string
  version: string
  file: string
  state: unknown
}

/** Keeps a copy of a file someone was given. The same file given again only counts as newer. */
export async function keepDownload(db: Database, given: Download) {
  const made_at = new Date().toISOString()
  await db
    .insertInto('downloads')
    .values({
      id: newId(),
      brand_id: given.brand,
      entry_id: given.entry,
      language: given.language,
      user_id: given.user,
      version: given.version,
      file: given.file,
      state: JSON.stringify(given.state),
      made_at,
    })
    .onConflict(conflict => conflict.columns(['entry_id', 'language', 'user_id', 'version']).doUpdateSet({ made_at }))
    .execute()
  const mine = db
    .selectFrom('downloads')
    .select('id')
    .where('entry_id', '=', given.entry)
    .where('language', '=', given.language)
    .where('user_id', '=', given.user)
  await db
    .deleteFrom('downloads')
    .where('entry_id', '=', given.entry)
    .where('language', '=', given.language)
    .where('user_id', '=', given.user)
    .where('id', 'not in', mine.orderBy('made_at', 'desc').orderBy('id', 'desc').limit(kept))
    .execute()
}

/** The copy that someone was given of a file with this version, if it is still kept. Only theirs counts. */
export async function findDownload(
  db: Database,
  { entry, language, user, version }: Pick<Download, 'entry' | 'language' | 'user' | 'version'>,
): Promise<{ file: string; state: unknown; madeAt: string } | undefined> {
  const row = await db
    .selectFrom('downloads')
    .select(['file', 'state', 'made_at'])
    .where('entry_id', '=', entry)
    .where('language', '=', language)
    .where('user_id', '=', user)
    .where('version', '=', version)
    .executeTakeFirst()
  return row && { file: row.file, state: readJson(row.state), madeAt: row.made_at }
}

/** Takes out the copies that hold what is deleted for good: of an entry, of every entry of a type, or naming a file. */
export async function forgetCopies(db: Database, of: { entry: string } | { type: string } | { naming: string }) {
  let query = db.deleteFrom('downloads')
  if ('entry' in of) query = query.where('entry_id', '=', of.entry)
  else if ('type' in of)
    query = query.where('entry_id', 'in', db.selectFrom('entries').select('id').where('type_id', '=', of.type))
  else query = query.where('file', 'like', `%${of.naming}%`)
  await query.execute()
}
