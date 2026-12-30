// Many new entries at once, in the same few queries for each batch, as bringing in a large zip needs. Each is written
// as adding one entry writes it. See addEntry. What they link to and the files they use come last, once all are there.

import { copiesOf } from './copies.ts'
import type { Database } from './database.ts'
import type { StoredEntry, Writing } from './entries.ts'
import { filesOfAll, settle } from './files.ts'
import type { Content } from './history.ts'
import { bySide, type InLanguage, mainLanguage } from './languages.ts'
import type { StoredField } from './types.ts'

/** The most values one query holds, well under what each database takes. */
const mostValues = 10_000

/** Rows in groups that each fit in one query. */
function* groupsOf<T extends object>(rows: T[]) {
  if (!rows.length) return
  const size = Math.max(1, Math.floor(mostValues / Object.keys(rows[0]!).length))
  for (let i = 0; i < rows.length; i += size) yield rows.slice(i, i + size)
}

export interface NewEntry {
  id: string
  writing: Writing
}

/** New entries of one type, with what they hold in the language it is written in first, apart from links and files. */
export async function addEntries(
  db: Database,
  brand: string,
  { id: type, fields }: { id: string; fields: StoredField[] },
  entries: NewEntry[],
  by: string,
) {
  const at = new Date().toISOString()
  const made = entries.map(each => ({ ...each, copies: copiesOf(fields, each.writing) }))
  const rows = made.map(({ id, writing, copies }) => ({
    ...{ id, brand_id: brand, type_id: type, key: writing.key, key_follows: writing.keyFollows ? 1 : 0 },
    ...{ values: JSON.stringify(writing.shared), sort: JSON.stringify(copies.sort.shared) },
    ...{ extra: JSON.stringify(writing.extra), extra_values: JSON.stringify(copies.extra), once: null, marker: 1 },
    ...{ created_by: by, created_at: at, changed_by: by, changed_at: at },
  }))
  for (const some of groupsOf(rows)) await db.insertInto('entries').values(some).execute()
  const versions = made.map(({ id, writing, copies }) => ({
    ...{ brand_id: brand, entry_id: id, language: mainLanguage, marker: 1 },
    ...{ values: JSON.stringify(writing.own), sort: JSON.stringify(copies.sort.own) },
  }))
  for (const some of groupsOf(versions)) await db.insertInto('versions').values(some).execute()
  await addTexts(
    db,
    made.map(({ id, writing }) => ({ id, language: mainLanguage, texts: writing.texts })),
  )
  await addWords(
    db,
    made.map(({ id, copies }) => ({ id, language: mainLanguage, words: copies.words })),
  )
}

/**
 * What new entries hold in another language, as saving it there first writes it. Only the fields that vary by
 * language are written, since what all languages share was written with the first.
 */
export async function addLanguage(
  db: Database,
  brand: string,
  fields: StoredField[],
  at: InLanguage,
  entries: NewEntry[],
) {
  const own = (texts: Record<string, string>) =>
    Object.fromEntries(Object.entries(texts).filter(([field]) => at.varies.includes(field)))
  const made = entries.map(({ id, writing }) => ({
    id,
    writing,
    copies: copiesOf(fields, { shared: {}, own: writing.own, extra: [], texts: own(writing.texts) }),
  }))
  const versions = made.map(({ id, writing, copies }) => ({
    ...{ brand_id: brand, entry_id: id, language: at.key, marker: 1 },
    ...{ values: JSON.stringify(writing.own), sort: JSON.stringify(copies.sort.own) },
  }))
  for (const some of groupsOf(versions)) await db.insertInto('versions').values(some).execute()
  await addTexts(
    db,
    made.flatMap(({ id, writing }) => bySide(at, writing.texts).map(([language, texts]) => ({ id, language, texts }))),
  )
  await addWords(
    db,
    made.map(({ id, copies }) => ({ id, language: at.key, words: copies.words })),
  )
}

async function addTexts(db: Database, all: { id: string; language: string; texts: Record<string, string> }[]) {
  const rows = all.flatMap(({ id, language, texts }) =>
    Object.entries(texts).flatMap(([field_id, text]) => (text ? [{ entry_id: id, language, field_id, text }] : [])),
  )
  for (const some of groupsOf(rows)) await db.insertInto('texts').values(some).execute()
}

async function addWords(db: Database, all: { id: string; language: string; words: Record<string, string> }[]) {
  const rows = all.flatMap(({ id, language, words }) =>
    Object.entries(words).map(([field_id, text]) => ({ entry_id: id, language, field_id, text })),
  )
  for (const some of groupsOf(rows)) await db.insertInto('words').values(some).execute()
}

/** What new entries link to, and the files they use, in each language, once every entry they lead to is there. */
export async function addPointers(
  db: Database,
  brand: string,
  all: { id: string; at: InLanguage; writing: Pick<Writing, 'links' | 'files'> }[],
  by: string,
) {
  const links = all.flatMap(({ id, at, writing }) =>
    bySide(at, writing.links).flatMap(([language, fields]) =>
      Object.entries(fields).flatMap(([field_id, ids]) =>
        ids.map((to_id, place) => ({ brand_id: brand, from_id: id, field_id, language, to_id, place })),
      ),
    ),
  )
  for (const some of groupsOf(links)) await db.insertInto('links').values(some).execute()
  const uses = all.flatMap(({ id, at, writing }) =>
    bySide(at, writing.files).flatMap(([language, fields]) =>
      Object.entries(fields).flatMap(([field_id, ids]) =>
        ids.map((file_id, place) => ({ brand_id: brand, entry_id: id, field_id, language, file_id, place })),
      ),
    ),
  )
  for (const some of groupsOf(uses)) await db.insertInto('file_uses').values(some).execute()
  await settle(
    db,
    uses.map(each => each.file_id),
    { by },
  )
}

/** The first point in the story of each new entry, in each language, as adding or first writing in it keeps it. */
export async function addFirstRevisions(
  db: Database,
  brand: string,
  all: { id: string; entry: string; language: string; kind: 'added' | 'changed'; before?: Content }[],
  by: string,
) {
  const at = new Date().toISOString()
  const rows = all.map(({ id, entry, language, kind, before }) => ({
    ...{ id, brand_id: brand, entry_id: entry, language, number: 1, kind },
    ...{ before: before ? JSON.stringify(before) : null, made_by: by, started_at: at, ended_at: at },
    restored_from: null,
  }))
  for (const some of groupsOf(rows)) await db.insertInto('revisions').values(some).execute()
}

/** An entry that is about to be added, as reading one in memory needs it before anything is saved. */
export const blankEntry = (
  { id, type, key }: { id: string; type: string; key: string },
  by: { id: string; name: string },
  at: string,
): StoredEntry => ({
  ...{ id, type, key, keyFollows: false, title: '', shared: {}, own: {}, texts: {}, links: {}, files: {}, extra: [] },
  ...{ markers: [1, 1], added: { at, by }, changed: { at, by }, trashed: null },
})

/**
 * Deletes entries with their texts, their links, and the files that nothing else uses, as deleteEntry does one, in the
 * same queries for each batch. Entries that linked to them change too, so their markers go up.
 */
export async function deleteEntries(db: Database, brand: string, ids: string[]) {
  for (let i = 0; i < ids.length; i += 500) {
    const some = ids.slice(i, i + 500)
    await db
      .updateTable('entries')
      .set(({ eb }) => ({ marker: eb('marker', '+', 1) }))
      .where('brand_id', '=', brand)
      .where('id', 'in', db.selectFrom('links').select('from_id').where('to_id', 'in', some))
      .execute()
    const files = await filesOfAll(db, some)
    await db.deleteFrom('entries').where('brand_id', '=', brand).where('id', 'in', some).execute()
    await settle(db, files, 'for good')
  }
}
