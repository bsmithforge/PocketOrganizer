// What is known about files, and where they are used. A file that nothing uses is deleted after a while.

import { type ExpressionBuilder, sql } from 'kysely'
import { daysInTrash } from '../../shared/entries.ts'
import type { FileInfo } from '../../shared/files.ts'
import type { Translations } from '../../shared/translations.ts'
import { isPostgres } from './column-types.ts'
import type { Database } from './database.ts'
import { readJson, type Tables } from './tables.ts'

export interface NewFile extends Omit<FileInfo, 'added' | 'description' | 'translations'> {
  hash: string
  by: string
}

/** Who wants to open a file, and what they can see. */
export interface Eyes {
  user: string
  /** The types whose entries they can see, and among those the ones they can change. */
  seen: string[]
  edited: string[]
  /** Fields that were removed from a type. What is in them can't be seen by anyone. */
  hidden: string[]
}

const afterWait = () => new Date(Date.now() + daysInTrash * 24 * 60 * 60 * 1000).toISOString()

/** Adds a file that nothing uses yet. */
export async function addFile(db: Database, brand: string, { id, name, type, size, by, ...file }: NewFile) {
  await db
    .insertInto('files')
    .values({
      ...{ id, brand_id: brand, name, type, size, hash: file.hash },
      width: file.width ?? null,
      height: file.height ?? null,
      description: '',
      added_by: by,
      added_at: new Date().toISOString(),
      remove_at: afterWait(),
      let_go_by: null,
    })
    .execute()
}

type From = ExpressionBuilder<Tables, 'files'>
const isUsed = ({ or, exists, selectFrom }: From) =>
  or([
    exists(selectFrom('file_uses').select('file_id').whereRef('file_uses.file_id', '=', 'files.id')),
    exists(selectFrom('log_files').select('file_id').whereRef('log_files.file_id', '=', 'files.id')),
    exists(selectFrom('revision_files').select('file_id').whereRef('revision_files.file_id', '=', 'files.id')),
    exists(selectFrom('send_files').select('file_id').whereRef('send_files.file_id', '=', 'files.id')),
    exists(selectFrom('brands').select('logo').whereRef('brands.logo', '=', 'files.id')),
  ])

/** One that is about to be deleted counts as gone. */
const isThere = ({ or, eb }: From) =>
  or([eb('files.remove_at', 'is', null), eb('files.remove_at', '>', new Date().toISOString())])

/** The files with these fingerprints, of what they hold. Many at once. */
export async function filesWithHashes(db: Database, brand: string, hashes: string[]) {
  if (!hashes.length) return []
  return db
    .selectFrom('files')
    .select(['id', 'hash'])
    .where('brand_id', '=', brand)
    .where('hash', 'in', hashes)
    .orderBy('added_at')
    .execute()
}

/**
 * Which of these files someone may open: those used by an entry they can see. One that nothing uses
 * is only for whoever added it, or took it out of the last place that did.
 */
export async function openable(db: Database, brand: string, ids: string[], eyes: Eyes): Promise<string[]> {
  if (!ids.length) return []
  const { user, seen, edited, hidden } = eyes
  // An empty list is an error in one of the databases.
  const some = (list: string[]) => [...list, '']
  const rows = await db
    .selectFrom('files')
    .select('files.id')
    .where('files.brand_id', '=', brand)
    .where('files.id', 'in', ids)
    .where(isThere)
    .where(from => {
      const { or, and, eb, exists, not, selectFrom } = from
      const mine = or([eb('files.added_by', '=', user), eb('files.let_go_by', '=', user)])
      const inFields = selectFrom('file_uses')
        .innerJoin('entries', 'entries.id', 'file_uses.entry_id')
        .select('file_uses.file_id')
        .whereRef('file_uses.file_id', '=', 'files.id')
        .where('file_uses.field_id', 'not in', some(hidden))
        .where('entries.type_id', 'in', some(seen))
        .where(({ or, eb }) => or([eb('entries.trashed_at', 'is', null), eb('entries.type_id', 'in', some(edited))]))
      const inLogs = selectFrom('log_files')
        .innerJoin('log', 'log.id', 'log_files.log_id')
        .innerJoin('entries', 'entries.id', 'log.entry_id')
        .select('log_files.file_id')
        .whereRef('log_files.file_id', '=', 'files.id')
        .where(({ or, eb }) => or([eb('log.field_id', 'is', null), eb('log.field_id', 'not in', some(hidden))]))
        .where('entries.type_id', 'in', some(seen))
        .where(({ or, and, eb }) =>
          or([
            and([eb('entries.trashed_at', 'is', null), eb('log.removed_at', 'is', null)]),
            eb('entries.type_id', 'in', some(edited)),
          ]),
        )
      // Only those who could bring it back. To anyone else it is gone.
      const inHistory = selectFrom('revision_files')
        .innerJoin('revisions', 'revisions.id', 'revision_files.revision_id')
        .innerJoin('entries', 'entries.id', 'revisions.entry_id')
        .select('revision_files.file_id')
        .whereRef('revision_files.file_id', '=', 'files.id')
        .where('revision_files.field_id', 'not in', some(hidden))
        .where('entries.type_id', 'in', some(edited))
      // What went out is no secret to those who see where it went from.
      const inSends = selectFrom('send_files')
        .innerJoin('sends', 'sends.id', 'send_files.send_id')
        .innerJoin('entries', 'entries.id', 'sends.entry_id')
        .select('send_files.file_id')
        .whereRef('send_files.file_id', '=', 'files.id')
        .where('entries.type_id', 'in', some(seen))
        .where(({ or, eb }) => or([eb('entries.trashed_at', 'is', null), eb('entries.type_id', 'in', some(edited))]))
      return or([and([not(isUsed(from)), mine]), exists(inFields), exists(inLogs), exists(inHistory), exists(inSends)])
    })
    .execute()
  return rows.map(each => each.id)
}

/** What is known about these files, in the same order. Anyone who sees it must be allowed to. */
export async function describeFiles(db: Database, ids: Iterable<string>): Promise<FileInfo[]> {
  const all = [...new Set(ids)]
  const found = new Map<string, FileInfo>()
  for (let i = 0; i < all.length; i += 500) {
    const rows = await db
      .selectFrom('files')
      .innerJoin('users', 'users.id', 'files.added_by')
      .select(['files.id', 'files.name', 'files.type', 'files.size', 'files.width', 'files.height'])
      .select(['files.description', 'files.translations', 'files.added_at', 'files.added_by', 'users.name as adder'])
      .where('files.id', 'in', all.slice(i, i + 500))
      .where(isThere)
      .execute()
    for (const { width, height, added_at: at, added_by: id, adder: name, translations, ...row } of rows)
      found.set(row.id, {
        ...row,
        ...(width && height ? { width, height } : {}),
        translations: readJson(translations),
        added: { at, by: { id, name } },
      })
  }
  return all.flatMap(each => found.get(each) ?? [])
}

export const contentOf = (db: Database, id: string) =>
  db.selectFrom('files').select(['name', 'type', 'size', 'hash']).where('id', '=', id).executeTakeFirstOrThrow()

export const changeFile = (
  db: Database,
  id: string,
  { translations, ...change }: { name?: string; description?: string; translations?: Translations },
) =>
  db
    .updateTable('files')
    .set({ ...change, ...(translations ? { translations: JSON.stringify(translations) } : {}) })
    .where('id', '=', id)
    .execute()

/** One place that uses a file. A note has no field. */
export interface Use {
  entry: string
  type: string
  field: string | null
  trashed: boolean
  /** It was taken out of the log, where only editors still see it. */
  removed: boolean
  /** Only an earlier version of the entry has it, or also has it. */
  past: boolean
}

export async function usesOf(db: Database, file: string): Promise<Use[]> {
  const inFields = await db
    .selectFrom('file_uses')
    .innerJoin('entries', 'entries.id', 'file_uses.entry_id')
    .select(['entries.id as entry', 'entries.type_id as type', 'entries.trashed_at', 'file_uses.field_id as field'])
    // Several languages of one text can use it.
    .distinct()
    .where('file_uses.file_id', '=', file)
    .orderBy('entries.id', 'desc')
    .execute()
  const inLogs = await db
    .selectFrom('log_files')
    .innerJoin('log', 'log.id', 'log_files.log_id')
    .innerJoin('entries', 'entries.id', 'log.entry_id')
    .select(['entries.id as entry', 'entries.type_id as type', 'entries.trashed_at', 'log.field_id as field'])
    .select('log.removed_at')
    .where('log_files.file_id', '=', file)
    .orderBy('entries.id', 'desc')
    .execute()
  const inHistory = await db
    .selectFrom('revision_files')
    .innerJoin('revisions', 'revisions.id', 'revision_files.revision_id')
    .innerJoin('entries', 'entries.id', 'revisions.entry_id')
    .select([
      'entries.id as entry',
      'entries.type_id as type',
      'entries.trashed_at',
      'revision_files.field_id as field',
    ])
    .distinct()
    .where('revision_files.file_id', '=', file)
    .orderBy('entries.id', 'desc')
    .execute()
  const inSends = await db
    .selectFrom('send_files')
    .innerJoin('sends', 'sends.id', 'send_files.send_id')
    .innerJoin('entries', 'entries.id', 'sends.entry_id')
    .select(['entries.id as entry', 'entries.type_id as type', 'entries.trashed_at'])
    .distinct()
    .where('send_files.file_id', '=', file)
    .orderBy('entries.id', 'desc')
    .execute()
  return [
    ...inFields.map(each => ({ ...each, removed: false, past: false })),
    ...inLogs.map(({ removed_at, ...each }) => ({ ...each, removed: removed_at !== null, past: false })),
    ...inHistory.map(each => ({ ...each, removed: false, past: true })),
    // Something that went out had it, which is in the past too.
    ...inSends.map(each => ({ ...each, field: null, removed: false, past: true })),
  ].map(({ trashed_at, ...each }) => ({ ...each, trashed: trashed_at !== null }))
}

/**
 * Makes other saves wait before they work out whether these files are still used. Otherwise two at
 * once wouldn't see each other's changes. The built-in database only does one save at a time anyway.
 */
async function holdFiles(db: Database, ids: string[]): Promise<string[]> {
  if (!isPostgres(db)) return []
  const rows = await db
    .selectFrom('files')
    .select(['id', 'remove_at'])
    .where('id', 'in', ids)
    .orderBy('id')
    .forNoKeyUpdate()
    .execute()
  // Those that are being deleted now. This may have waited for that.
  const now = new Date().toISOString()
  return rows.filter(each => each.remove_at !== null && each.remove_at <= now).map(each => each.id)
}

/** Takes files out of everything that uses them. */
async function dropUses(db: Database, ids: string[]) {
  await db.deleteFrom('file_uses').where('file_id', 'in', ids).execute()
  await db.deleteFrom('log_files').where('file_id', 'in', ids).execute()
  await db.deleteFrom('revision_files').where('file_id', 'in', ids).execute()
  // What went out still describes it, and says it was removed.
  await db.deleteFrom('send_files').where('file_id', 'in', ids).execute()
  await db.updateTable('brands').set({ logo: null }).where('logo', 'in', ids).execute()
}

/**
 * Takes a file out of everything that uses it, and has it deleted next. Entries that used it
 * have changed, so their markers go up.
 */
export async function giveUpFile(db: Database, id: string) {
  const { entries, logs } = {
    entries: db.selectFrom('file_uses').select('entry_id').where('file_id', '=', id),
    logs: db.selectFrom('log_files').select('log_id').where('file_id', '=', id),
  }
  await db
    .updateTable('entries')
    .set(({ eb }) => ({ marker: eb('marker', '+', 1) }))
    .where('id', 'in', entries)
    .execute()
  await db
    .updateTable('log')
    .set(({ eb }) => ({ marker: eb('marker', '+', 1) }))
    .where('id', 'in', logs)
    .execute()
  // After the entries, because every other save holds its entry first too. The other way round, both could wait for ever.
  await holdFiles(db, [id])
  await dropUses(db, [id])
  await db.updateTable('files').set({ remove_at: new Date().toISOString() }).where('id', '=', id).execute()
}

/** How files stopped being used: taken out by someone, who can still change their mind, or deleted for good. */
export type LetGo = { by: string | undefined } | 'for good'

/** Works out whether these files are still used, after something that had them changed. */
export async function settle(db: Database, files: Iterable<string>, how: LetGo) {
  const all = [...new Set(files)].sort()
  const left =
    how === 'for good'
      ? { remove_at: new Date().toISOString(), let_go_by: null }
      : { remove_at: afterWait(), let_go_by: how.by ?? null }
  for (let i = 0; i < all.length; i += 500) {
    const some = all.slice(i, i + 500)
    // A file that is being deleted for good just now is gone, as if that had come first. Its content may be too.
    const gone = await holdFiles(db, some)
    if (gone.length) await dropUses(db, gone)
    await db
      .updateTable('files')
      .set({ remove_at: null, let_go_by: null })
      .where('id', 'in', some)
      .where('remove_at', 'is not', null)
      .where(isUsed)
      .execute()
    await db
      .updateTable('files')
      .set(left)
      .where('id', 'in', some)
      .where('remove_at', 'is', null)
      .where(from => from.not(isUsed(from)))
      .execute()
  }
}

/** The files that an entry uses, in its fields, its log, its history and what it sent. */
export const filesOf = (db: Database, entry: string) => filesOfAll(db, [entry])

/** The same for many entries at once. */
export async function filesOfAll(db: Database, entries: string[]): Promise<string[]> {
  if (!entries.length) return []
  const inFields = await db.selectFrom('file_uses').select('file_id').where('entry_id', 'in', entries).execute()
  const inLog = await db
    .selectFrom('log_files')
    .innerJoin('log', 'log.id', 'log_files.log_id')
    .select('log_files.file_id')
    .where('log.entry_id', 'in', entries)
    .execute()
  const inHistory = await db
    .selectFrom('revision_files')
    .innerJoin('revisions', 'revisions.id', 'revision_files.revision_id')
    .select('revision_files.file_id')
    .where('revisions.entry_id', 'in', entries)
    .execute()
  const inSends = await db
    .selectFrom('send_files')
    .innerJoin('sends', 'sends.id', 'send_files.send_id')
    .select('send_files.file_id')
    .where('sends.entry_id', 'in', entries)
    .execute()
  return [...inFields, ...inLog, ...inHistory, ...inSends].map(each => each.file_id)
}

/** Replaces the files in some fields of an entry. */
export async function writeFiles(
  db: Database,
  brand: string,
  entry: string,
  files: Record<string, string[]>,
  by: string | undefined,
  language: string,
) {
  const fields = Object.keys(files)
  if (!fields.length) return
  const before = await db
    .deleteFrom('file_uses')
    .where('entry_id', '=', entry)
    .where('field_id', 'in', fields)
    .where('language', '=', language)
    .returning('file_id')
    .execute()
  const rows = Object.entries(files).flatMap(([field_id, ids]) =>
    ids.map((file_id, place) => ({
      ...{ brand_id: brand, entry_id: entry, field_id, language },
      file_id,
      place,
    })),
  )
  if (rows.length) await db.insertInto('file_uses').values(rows).execute()
  await settle(
    db,
    [...before, ...rows].map(each => each.file_id),
    { by },
  )
}

/** Files whose time is up, a few at a time. */
export const filesToRemove = async (db: Database, limit: number) =>
  (
    await db
      .selectFrom('files')
      .select('id')
      .where('remove_at', '<=', new Date().toISOString())
      .where(from => from.not(isUsed(from)))
      .orderBy('id')
      .limit(limit)
      // Not those that a save is holding. It may use them again.
      .$if(isPostgres(db), query => query.forUpdate().skipLocked())
      .execute()
  ).map(each => each.id)

export const removeFiles = (db: Database, ids: string[]) =>
  db.deleteFrom('files').where('id', 'in', ids).where(sql<boolean>`remove_at is not null`).execute()

/** For a backup, which was copied while files were still being deleted. It forgets those as well. */
export async function forgetMissingFiles(db: Database, isThere: (id: string) => boolean) {
  const all = await db.selectFrom('files').select('id').execute()
  for (const { id } of all.filter(each => !isThere(each.id))) {
    await giveUpFile(db, id)
    await removeFiles(db, [id])
  }
}
