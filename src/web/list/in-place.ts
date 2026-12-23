// Which values a list can change where they show, and how one is saved there: the same way as on the entry's page.

import type { Entry, ListedEntry } from '../../shared/entries.ts'
import type { EntryType, Field, Kind } from '../../shared/types.ts'
import { partsOf } from '../entry/draft.ts'
import { createSaver, type Server } from '../entry/saver.ts'

/** Values that are picked rather than written. Text is written on the entry's page. */
const picked: Kind[] = ['choice', 'toggle', 'date', 'date_time']

/** Whether someone may change this value in a list. Nothing in the trash changes. */
export const changesInPlace = (type: EntryType, field: Field | undefined, entry: ListedEntry): field is Field =>
  type.level === 'edit' &&
  field !== undefined &&
  !field.hidden &&
  !field.running &&
  !entry.trashed &&
  picked.includes(field.kind)

/** A saver for one value of one entry, which starts from the version marker the list has. */
export const saverFor = (
  type: EntryType,
  field: Field,
  entry: Entry,
  server: Server,
  onSaved?: (entry: Entry) => void,
) =>
  createSaver({
    entry,
    title: type.fields.find(each => each.title)!.id,
    server,
    partsOf: each => partsOf(each, [field]),
    ...(onSaved ? { onSaved } : {}),
  })

/** An entry just saved, and the marker the list had before it. */
export interface Kept {
  entry: Entry
  from: string
}

/**
 * What a cell starts from: the entry just saved, until the list has caught up with it. A change made meanwhile then
 * goes on from what was saved, rather than asking about a change of one's own.
 */
export const startOf = (kept: Kept | undefined, entry: ListedEntry): Entry =>
  kept && kept.from === entry.marker ? kept.entry : entry
