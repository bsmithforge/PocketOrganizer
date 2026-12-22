// What goes out with a send: an exact copy of the shared fields, and a fingerprint to see later whether they changed.

import { createHash } from 'node:crypto'
import { isEmpty } from '../../shared/fields/index.ts'
import type { CopiedEntry, CopiedField, Copy, Missing, Post } from '../../shared/sending.ts'
import { translated } from '../../shared/translations.ts'
import type { Person } from '../access.ts'
import type { Database } from '../data/database.ts'
import { type Held, heldBy, readMany, type StoredEntry } from '../data/entries.ts'
import { describeFiles } from '../data/files.ts'
import { type InLanguage, inMain, mainLanguage } from '../data/languages.ts'
import { sentCells, writePrints } from '../data/sending.ts'
import { listTypes, type StoredField, type StoredType } from '../data/types.ts'
import { storedValue } from './entries.ts'

/** The fields of a type that go out, with what they hold in this language. Empty ones go nowhere. */
const sharedIn = (type: StoredType, entry: Held) =>
  type.fields.flatMap(field => {
    if (!field.shared || field.hidden) return []
    const value = storedValue(field, entry)
    return isEmpty(value) ? [] : [{ field, value }]
  })

/**
 * Of what an entry would send in one language: its own shared values, as they are stored, and the
 * channel's own text. What linked entries say isn't part of it, so changing an author changes no post.
 */
export const fingerprintOf = (type: StoredType, entry: Held, text: string | null) =>
  createHash('sha256')
    .update(JSON.stringify([sharedIn(type, entry).map(({ field, value }) => [field.id, value]), text]))
    .digest('base64url')

/**
 * Works out again what cells that went out would send now, once what they send may have changed: the
 * entry, the channel's own text, or which fields of the type are shared. Lists compare it with the last send.
 */
export async function reprint(db: Database, type: StoredType, of: { entries: string[] } | { type: string }) {
  // Nothing of a type that doesn't send is shown. Turning it on again works out every cell.
  if (!type.sending) return
  const cells = await sentCells(db, of)
  const varies = type.fields.filter(each => each.perLanguage).map(each => each.id)
  const keys = [...new Set(cells.map(each => each.language))]
  const ats = keys.map(key => (key === mainLanguage ? inMain : { key, varies }))
  const ids = [...new Set(cells.map(each => each.entry))]
  for (let i = 0; i < ids.length; i += 500) {
    const some = new Set(ids.slice(i, i + 500))
    const held = await heldBy(db, [...some], ats)
    const printed = cells.flatMap(cell => {
      const entry = some.has(cell.entry) && held.get(cell.entry)?.get(cell.language)
      return entry ? [{ ...cell, print: fingerprintOf(type, entry, cell.text) }] : []
    })
    await writePrints(db, printed)
  }
}

/** The required fields that are empty in this language. */
export const missingIn = (type: StoredType, entry: Held, code: string): Missing[] =>
  type.fields
    .filter(each => each.required && !each.hidden && isEmpty(storedValue(each, entry)))
    .map(each => ({ id: each.id, name: translated(each, 'name', code) }))

/** A field as it went out, named as it was in that language, with only the options it used. */
function copied(field: StoredField, value: unknown, code: string): CopiedField {
  const used = new Set([value].flat())
  return {
    id: field.id,
    key: field.key,
    name: translated(field, 'name', code),
    kind: field.kind,
    ...(field.unit ? { unit: field.unit } : {}),
    ...(field.many === undefined ? {} : { many: field.many }),
    ...(field.options
      ? {
          options: field.options
            .filter(each => used.has(each.id))
            .map(each => ({ id: each.id, name: translated(each, 'name', code), hidden: false })),
        }
      : {}),
    value,
  }
}

/**
 * The files that shared fields use. Those of a text are only the ones it was allowed to use when it
 * was saved, not whatever it names: keeping a file lets everyone who sees the send open it.
 */
const filesOf = (entry: Held, fields: { field: StoredField }[]) =>
  fields.flatMap(({ field }) =>
    field.kind === 'file' || field.kind === 'rich_text' ? (entry.files[field.id] ?? []) : [],
  )

/** Where a type keeps a language, or its first one if it isn't written in several. */
const atIn = (type: StoredType, code: string, languages: string[]): InLanguage =>
  type.languages && code !== type.language && languages.includes(code)
    ? { key: code, varies: type.fields.filter(each => each.perLanguage).map(each => each.id) }
    : inMain

/**
 * What entries that went out link to said: their title and shared fields, in the same language where
 * they have it. Links of their own aren't followed. One whose type shares nothing is only its ID.
 */
async function linkedIn(db: Database, person: Person, ids: string[], code: string) {
  if (!ids.length) return { linked: [], files: [] }
  const brand = person.brand.id
  const types = await listTypes(db, brand)
  const typeOf = (entry: StoredEntry) => types.find(each => each.id === entry.type)!
  const found = new Map((await readMany(db, brand, ids, true)).map(each => [each.id, each]))
  // Another language is read a type at a time, because each type has its own fields that vary.
  const others = Map.groupBy(
    [...found.values()].filter(each => atIn(typeOf(each), code, person.brand.languages).key !== mainLanguage),
    each => each.type,
  )
  for (const entries of others.values()) {
    const at = atIn(typeOf(entries[0]!), code, person.brand.languages)
    const ids = entries.map(entry => entry.id)
    for (const each of await readMany(db, brand, ids, true, at)) found.set(each.id, each)
  }
  const files: string[] = []
  const linked = ids.map((id): CopiedEntry => {
    const entry = found.get(id)
    if (!entry) return { id, fields: [] }
    const type = typeOf(entry)
    const title = type.fields.find(each => each.title)
    const shared = sharedIn(type, entry).filter(({ field }) => !field.title && field.kind !== 'link')
    if (!title?.shared && !shared.length) return { id, fields: [] }
    files.push(...filesOf(entry, shared))
    return {
      id,
      type: type.id,
      ...(title?.shared ? { title: entry.title } : {}),
      fields: shared.map(({ field, value }) => copied(field, value, code)),
    }
  })
  return { linked, files }
}

/** An exact copy of what an entry sends in one language, and the files it has, to keep. */
export async function copyOf(
  db: Database,
  person: Person,
  type: StoredType,
  entry: Held,
  code: string,
  text: string | null,
): Promise<{ copy: Copy; files: string[] }> {
  const shared = sharedIn(type, entry)
  const links = [
    ...new Set(shared.filter(({ field }) => field.kind === 'link').flatMap(({ value }) => value as string[])),
  ]
  const { linked, files: theirs } = await linkedIn(db, person, links, code)
  const described = await describeFiles(db, [...new Set([...filesOf(entry, shared), ...theirs])])
  const copy: Copy = {
    fields: shared.map(({ field, value }) => copied(field, value, code)),
    ...(text ? { text } : {}),
    linked,
    files: described.map(({ translations, added: _, ...file }) => ({
      ...file,
      name: translated({ ...file, translations }, 'name', code),
      description: translated({ ...file, translations }, 'description', code),
    })),
  }
  return { copy, files: described.map(each => each.id) }
}

/** What a cell would send now, to post by hand: the channel's own text, or the entry's shared texts. */
export function postOf(type: StoredType, entry: Held, text: string | null, formatted: boolean): Post {
  const version = `${formatted ? 'rich' : 'plain'}-${fingerprintOf(type, entry, text)}`
  if (text) return { version, formatted, parts: [{ markdown: false, text }] }
  const texts = sharedIn(type, entry)
    .filter(({ field }) => field.title || field.kind === 'long_text' || field.kind === 'rich_text')
    .sort((a, b) => Number(b.field.title) - Number(a.field.title))
  return {
    version,
    formatted,
    parts: texts.map(({ field, value }) => ({ markdown: field.kind === 'rich_text', text: value as string })),
  }
}
