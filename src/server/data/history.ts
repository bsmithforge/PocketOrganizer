// Earlier versions of entries. Each one holds what the entry said before someone worked on it, so what
// they made of it is in the next one, or in the entry itself.

import { type RawBuilder, sql } from 'kysely'
import { isEmpty } from '../../shared/fields/index.ts'
import { isPostgres } from './column-types.ts'
import { type Database, save } from './database.ts'
import type { StoredEntry, StoredExtra, Writing } from './entries.ts'
import { settle } from './files.ts'
import { newId } from './ids.ts'
import { mainLanguage } from './languages.ts'
import { readJson } from './tables.ts'
import type { StoredField } from './types.ts'

/**
 * Everything that is written in an entry, in one form wherever it is stored: links and files are lists
 * of IDs, and formatted text is Markdown. So it can still be read after a field has moved elsewhere.
 */
export interface Content {
  /** By the ID of the field. */
  values: Record<string, unknown>
  /** The fields of its type that were running, so that nobody takes them for empty ones. */
  running?: string[]
  extra: StoredExtra[]
}

export type RevisionKind = 'added' | 'changed' | 'restored' | 'aside'

export interface Revision {
  id: string
  number: number
  kind: RevisionKind
  /** What the entry said before. Only what they wrote, if it was put aside. */
  before: Content | undefined
  by: { id: string; name: string }
  since: string
  at: string
  from: string | null
}

type Parts = Pick<StoredEntry, 'shared' | 'own' | 'extra' | 'texts' | 'links' | 'files'>

/**
 * What running fields say is left out. The log has that, and what someone deletes there for good must
 * not be found here.
 */
export function contentOf({ shared, own, texts, links, files, extra }: Parts, fields: StoredField[]): Content {
  const pointers = (kind: string, id: string) => (kind === 'link' ? links[id] : kind === 'file' ? files[id] : undefined)
  const values: Content['values'] = { ...shared, ...own, ...texts }
  for (const { id, kind } of fields) if (pointers(kind, id)?.length) values[id] = pointers(kind, id)
  const running = runningOf(fields)
  return {
    values: Object.fromEntries(Object.entries(values).filter(([id, value]) => value !== '' && !running.includes(id))),
    ...(running.length ? { running } : {}),
    extra: extra.map(({ value, ...each }) => {
      const said = pointers(each.kind, each.id) ?? value
      return each.running || isEmpty(said) ? each : { ...each, value: said }
    }),
  }
}
const runningOf = (fields: { id: string; running?: boolean }[]) =>
  fields.filter(each => each.running).map(each => each.id)

/** The files that belong to such content, by field. */
export function filesWritten({ files, extra }: Parts, fields: StoredField[]): Writing['files'] {
  const running = [...runningOf(fields), ...runningOf(extra)]
  return Object.fromEntries(Object.entries(files).filter(([id]) => !running.includes(id)))
}

/** Each language has its own. What all languages share is in that of the first one. */
const revisions = (db: Database, entry: string, language: string) =>
  db
    .selectFrom('revisions')
    .where('revisions.entry_id', '=', entry)
    .where('revisions.language', '=', language)
    .orderBy('revisions.number', 'desc')

/** The last time someone worked on an entry in a language, and the highest number there is. */
export const lastRevision = (db: Database, entry: string, language = mainLanguage) =>
  revisions(db, entry, language)
    .where('kind', '!=', 'aside')
    .select(['id', 'kind', 'made_by', 'ended_at'])
    .select(({ selectFrom }) =>
      selectFrom('revisions as every')
        .select(({ fn }) => fn.max('every.number').as('number'))
        .where('every.entry_id', '=', entry)
        .where('every.language', '=', language)
        .$asScalar()
        .$notNull()
        .as('number'),
    )
    .limit(1)
    .executeTakeFirst()

/** The newest first. What was put aside doesn't count towards the number that is kept. */
export async function readRevisions(
  db: Database,
  entry: string,
  most: number,
  language = mainLanguage,
): Promise<Revision[]> {
  const read = (kind: '=' | '!=') =>
    revisions(db, entry, language)
      .where('kind', kind, 'aside')
      .innerJoin('users', 'users.id', 'revisions.made_by')
      .select(['revisions.id', 'number', 'kind', 'before', 'started_at as since', 'ended_at as at'])
      .select(['restored_from as from', 'users.id as user', 'users.name'])
      .limit(most)
      .execute()
  const rows = [...(await read('!=')), ...(await read('='))].sort((a, b) => b.number - a.number)
  return rows.map(({ user, name, before, ...row }) => ({
    ...row,
    before: before === null ? undefined : readJson(before),
    by: { id: user, name },
  }))
}

export interface NewRevision {
  /** Chosen by whoever sends it, so that sending the same again doesn't add another. */
  id?: string
  entry: string
  /** "main" unless it is another language's own. */
  language?: string
  number: number
  kind: RevisionKind
  before?: Content
  files?: Writing['files']
  by: string
  from?: string
}

/**
 * Makes other saves of an entry wait, so that only one at a time can count on from the highest number.
 * Changing the entry does the same. The built-in database only does one save at a time anyway.
 */
export async function holdEntry(db: Database, id: string) {
  if (isPostgres(db)) await db.selectFrom('entries').select('id').where('id', '=', id).forNoKeyUpdate().execute()
}

/** Comes after the entry itself was saved or held. */
export async function addRevision(
  db: Database,
  brand: string,
  { id = newId(), entry, language = mainLanguage, number, kind, before, files = {}, by, from }: NewRevision,
) {
  const at = new Date().toISOString()
  const added = await db
    .insertInto('revisions')
    .values({
      ...{ id, brand_id: brand, entry_id: entry, language, number, kind },
      before: before ? JSON.stringify(before) : null,
      ...{ made_by: by, started_at: at, ended_at: at, restored_from: from ?? null },
    })
    .onConflict(conflict => conflict.column('id').doNothing())
    .executeTakeFirst()
  const uses = Object.entries(files).flatMap(([field_id, ids]) =>
    ids.map(file_id => ({ brand_id: brand, revision_id: id, field_id, file_id })),
  )
  if (!added.numInsertedOrUpdatedRows || !uses.length) return
  await db.insertInto('revision_files').values(uses).execute()
  await settle(
    db,
    uses.map(each => each.file_id),
    { by },
  )
}

export const goOnWith = (db: Database, id: string) =>
  db.updateTable('revisions').set({ ended_at: new Date().toISOString() }).where('id', '=', id).execute()

/** Removes the oldest versions of entries that have more than are kept, in every language. */
export async function trimRevisions(db: Database) {
  const brands = await db.selectFrom('brands').select(['id', 'versions']).execute()
  // Counted apart, so that what was put aside never pushes out what an entry said.
  for (const { id, versions } of brands) for (const kind of ['=', '!='] as const) await trimKind(db, id, versions, kind)
}

async function trimKind(db: Database, brand: string, most: number, kind: '=' | '!=') {
  for (;;) {
    const long = await db
      .selectFrom('revisions')
      .select(['entry_id', 'language'])
      .where('brand_id', '=', brand)
      .where('kind', kind, 'aside')
      .groupBy(['entry_id', 'language'])
      .having(({ fn }) => fn.countAll(), '>', most)
      .limit(100)
      .execute()
    if (!long.length) return
    for (const { entry_id, language } of long)
      await save(db, async db => {
        const these = db
          .selectFrom('revisions')
          .where('entry_id', '=', entry_id)
          .where('language', '=', language)
          .where('kind', kind, 'aside')
        const newest = await these.select('number').orderBy('number', 'desc').limit(most).execute()
        const old = these.select('id').where('number', '<', newest.at(-1)!.number)
        const files = await db
          .selectFrom('revision_files')
          .select('file_id')
          .distinct()
          .where('revision_id', 'in', old)
          .execute()
        await db.deleteFrom('revisions').where('id', 'in', old).execute()
        await settle(
          db,
          files.map(each => each.file_id),
          { by: undefined },
        )
      })
  }
}

/** When a field that only one entry had belongs to its type now, it does in the versions of that entry as well. */
export async function moveInHistory(db: Database, entry: string, from: string, to: string) {
  const rows = await db
    .selectFrom('revisions')
    .select(['id', 'before'])
    .where('entry_id', '=', entry)
    .where('before', 'is not', null)
    .execute()
  for (const { id, before } of rows) {
    const { values, running = [], extra } = readJson(before!)
    const field = extra.find(each => each.id === from)
    if (!field) continue
    const runs = [...running, ...(field.running ? [to] : [])]
    const moved: Content = {
      values: field.value === undefined ? values : { ...values, [to]: field.value },
      ...(runs.length ? { running: runs } : {}),
      extra: extra.filter(each => each !== field),
    }
    await db
      .updateTable('revisions')
      .set({ before: JSON.stringify(moved) })
      .where('id', '=', id)
      .execute()
  }
  await db
    .updateTable('revision_files')
    .set({ field_id: to })
    .where('field_id', '=', from)
    .where('revision_id', 'in', db.selectFrom('revisions').select('id').where('entry_id', '=', entry))
    .execute()
}

/** Whether an earlier version of an entry of a type holds a value in a field, in any language. */
export async function heldBefore(db: Database, type: string, field: string) {
  const value = sql<string | null>`${sql.ref('before')} -> 'values' ->> cast(${field} as text)`
  const found = await db
    .selectFrom('revisions')
    .select('id')
    .where('entry_id', 'in', db.selectFrom('entries').select('id').where('type_id', '=', type))
    .where(value, 'is not', null)
    .where(value, 'not in', ['', '[]'])
    .limit(1)
    .executeTakeFirst()
  return found !== undefined
}

/** Takes a field that is deleted for good out of every version, in every language. */
export async function forgetField(db: Database, type: string, field: string) {
  const entries = db.selectFrom('entries').select('id').where('type_id', '=', type)
  const without: RawBuilder<string> = isPostgres(db)
    ? sql`${sql.ref('before')} #- array['values', ${field}]::text[]`
    : sql`json_remove(${sql.ref('before')}, ${`$.values."${field}"`})`
  await db
    .updateTable('revisions')
    .set({ before: without })
    .where('entry_id', 'in', entries)
    .where('before', 'is not', null)
    .execute()
  const removed = await db
    .deleteFrom('revision_files')
    .where('field_id', '=', field)
    .where('revision_id', 'in', db.selectFrom('revisions').select('id').where('entry_id', 'in', entries))
    .returning('file_id')
    .execute()
  await settle(
    db,
    removed.map(each => each.file_id),
    'for good',
  )
}

export interface StoredConversion {
  at: string
  was: StoredField
  became: StoredField
}

/** Remembers how a field changed its kind, so that versions from before can be read the same way. */
export const addConversion = (db: Database, type: string, was: StoredField, became: StoredField) =>
  db
    .insertInto('conversions')
    .values({
      ...{ id: newId(), type_id: type, at: new Date().toISOString() },
      was: JSON.stringify(was),
      became: JSON.stringify(became),
    })
    .execute()

export async function readConversions(db: Database, type: string): Promise<StoredConversion[]> {
  const rows = await db
    .selectFrom('conversions')
    .select(['at', 'was', 'became'])
    .where('type_id', '=', type)
    .orderBy('id')
    .execute()
  return rows.map(({ at, was, became }) => ({ at, was: readJson(was), became: readJson(became) }))
}
