// Entries as files: what other entries are called in them, and the copies of the files given out.

import { sql } from 'kysely'
import type { Database } from './database.ts'
import { newId } from './ids.ts'
import { readJson } from './tables.ts'

/** An entry as a file names it: by the short names of its type and of itself. */
export interface Named {
  id: string
  type: string
  name: string
  /** Its own short name, without its type's. */
  key: string
  trashed: boolean
}

/** The entries with these IDs, or these names such as "person/jo-park", in one go. */
export async function entriesNamed(
  db: Database,
  brand: string,
  { ids, names }: { ids: string[]; names: string[] },
): Promise<Named[]> {
  if (!ids.length && !names.length) return []
  const pairs = names.map(each => each.split('/') as [string, string])
  // Asked as two lists rather than a condition for each name, which SQLite can only take so many of in one query.
  // Each name then picks out its own entry.
  const types = [...new Set(pairs.map(([type]) => type))]
  const keys = [...new Set(pairs.map(([, key]) => key))]
  const wanted = new Set(ids)
  const named = new Set(names)
  const rows = await db
    .selectFrom('entries')
    .innerJoin('types', 'types.id', 'entries.type_id')
    .select(['entries.id', 'entries.type_id', 'entries.key', 'types.key as type_key', 'entries.trashed_at'])
    .where('entries.brand_id', '=', brand)
    .where(({ and, eb, or }) =>
      or([
        ...(ids.length ? [eb('entries.id', 'in', ids)] : []),
        ...(pairs.length ? [and([eb('types.key', 'in', types), eb('entries.key', 'in', keys)])] : []),
      ]),
    )
    .execute()
  return rows
    .filter(row => wanted.has(row.id) || named.has(`${row.type_key}/${row.key}`))
    .map(row => ({
      id: row.id,
      type: row.type_id,
      name: `${row.type_key}/${row.key}`,
      key: row.key,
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

/** The same for many files given at once, such as in a zip, in as many queries for many as for a few. */
export async function keepDownloads(db: Database, given: Download[]) {
  if (!given.length) return
  const made_at = new Date().toISOString()
  for (let i = 0; i < given.length; i += 100)
    await db
      .insertInto('downloads')
      .values(
        given.slice(i, i + 100).map(each => ({
          id: newId(),
          brand_id: each.brand,
          entry_id: each.entry,
          language: each.language,
          user_id: each.user,
          version: each.version,
          file: each.file,
          state: JSON.stringify(each.state),
          made_at,
        })),
      )
      .onConflict(conflict => conflict.columns(['entry_id', 'language', 'user_id', 'version']).doUpdateSet({ made_at }))
      .execute()
  const users = [...new Set(given.map(each => each.user))]
  const entries = [...new Set(given.map(each => each.entry))]
  for (let i = 0; i < entries.length; i += 1000) {
    const ranked = db
      .selectFrom('downloads')
      .select('id')
      .select(
        sql<number>`row_number() over (partition by entry_id, language, user_id order by made_at desc, id desc)`.as(
          'place',
        ),
      )
      .where('user_id', 'in', users)
      .where('entry_id', 'in', entries.slice(i, i + 1000))
    await db
      .deleteFrom('downloads')
      .where('id', 'in', db.selectFrom(ranked.as('ranked')).select('ranked.id').where('ranked.place', '>', kept))
      .execute()
  }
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

/** The copies that someone was given of these files, by entry, language and version, in one query for each 500. */
export async function findDownloads(
  db: Database,
  user: string,
  asked: Pick<Download, 'entry' | 'language' | 'version'>[],
): Promise<Map<string, string>> {
  const found = new Map<string, string>()
  for (let i = 0; i < asked.length; i += 500) {
    const some = asked.slice(i, i + 500)
    const rows = await db
      .selectFrom('downloads')
      .select(['entry_id', 'language', 'version', 'file'])
      .where('user_id', '=', user)
      .where('entry_id', 'in', [...new Set(some.map(each => each.entry))])
      .where('version', 'in', [...new Set(some.map(each => each.version))])
      .execute()
    for (const row of rows) found.set(copyKey({ entry: row.entry_id, ...row }), row.file)
  }
  return found
}
export const copyKey = ({ entry, language, version }: Pick<Download, 'entry' | 'language' | 'version'>) =>
  `${entry} ${language} ${version}`

/** Which of these IDs anything in the install has already, in any place, so that what is brought in gets another. */
export async function idsInUse(db: Database, table: 'entries' | 'files', ids: string[]): Promise<Set<string>> {
  const found = new Set<string>()
  for (let i = 0; i < ids.length; i += 1000) {
    const some = ids.slice(i, i + 1000)
    if (!some.length) continue
    for (const row of await db.selectFrom(table).select('id').where('id', 'in', some).execute()) found.add(row.id)
  }
  return found
}
