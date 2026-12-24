// How a collection's files are written. The app's own way is one shape, and a folder someone brings has another.

import { createHash } from 'node:crypto'
import { plain } from '../../shared/keys.ts'
import type { Field } from '../../shared/types.ts'

/** The names at the top of a file that aren't fields. A field can't have one of these as its key. */
export const reserved = ['type', 'id', 'key', 'language', 'releases', 'log', 'extra']

export interface Shape {
  /**
   * What each of these is called at the top of a file. A shape can do without any of them, such as for a folder
   * whose files have nothing at their top, and then finds out which entry a file is in another way.
   */
  names: Partial<Record<'type' | 'id' | 'key' | 'language' | 'releases' | 'log' | 'extra' | 'version', string>>
  /** The name of each field in its files, by the ID of the field. Fields left out go by their key. */
  fields: Record<string, string>
  /** The field whose value is the text below the top, by its ID, or the type's first formatted text. */
  text: 'main' | string | null
}

/** The app's own: the entry's ID at the top, fields by their keys, and its first formatted text below them. */
export const ownShape: Shape = {
  names: {
    type: 'type',
    id: 'id',
    key: 'key',
    language: 'language',
    extra: 'extra',
    releases: 'releases',
    log: 'log',
    version: '_version',
  },
  fields: {},
  text: 'main',
}

export const nameOf = (shape: Shape, field: Pick<Field, 'id' | 'key'>) => shape.fields[field.id] ?? field.key

/** The field a name at the top stands for: by its name in files, or by what it is called, if only one fits. */
export function fieldNamed<T extends Pick<Field, 'id' | 'key' | 'name'>>(shape: Shape, fields: T[], name: string) {
  const exact = fields.find(each => nameOf(shape, each) === name)
  if (exact) return exact
  const called = fields.filter(each => plain(each.name).trim() === plain(name).trim())
  return called.length === 1 ? called[0] : undefined
}

/** The field below the top. */
export const textField = <T extends Pick<Field, 'id' | 'kind' | 'hidden'>>(shape: Shape, fields: T[]) =>
  shape.text === 'main'
    ? fields.find(each => each.kind === 'rich_text' && !each.hidden)
    : fields.find(each => each.id === shape.text && !each.hidden)

/**
 * A suggestion until the maintainer agrees: a file downloaded by itself ends its fields with "_version", the start of a
 * fingerprint of the file as it was given out. The app keeps a copy of that file, found again by it, so that what
 * changed in the app since can be told from what changed in the file. The name starts with "_", as no key can.
 */
export const versionOf = (file: string) => createHash('sha256').update(file).digest('hex').slice(0, 8)
