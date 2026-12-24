// Which values a list can change where they show, and how one is saved there: the same way as on the entry's page.

import type { Entry, ListedEntry } from '../../shared/entries.ts'
import type { EntryType, Field, Kind } from '../../shared/types.ts'
import { ask, onRefused, queries, send } from '../api.ts'
import { partsOf } from '../entry/draft.ts'
import { endFor } from '../entry/ends.ts'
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

/**
 * A saver for one value of one entry, which starts from the version marker the list has. Where a date starts comes
 * with where it ends, which moves along with it.
 */
export function saverFor(
  type: EntryType,
  field: Field,
  entry: Entry,
  server: Server,
  onSaved?: (entry: Entry) => void,
) {
  const end = type.fields.find(each => each.id === endFor(type, field.id) && !each.hidden && !each.running)
  return createSaver({
    entry,
    title: type.fields.find(each => each.title)!.id,
    server,
    partsOf: each => partsOf(each, end ? [field, end] : [field]),
    ...(onSaved ? { onSaved } : {}),
  })
}

/** An entry just saved here. */
export interface Kept {
  entry: Entry
}

/** Whether a version marker is later than another. Each of its numbers only grows. */
export function isLater(marker: string, than: string) {
  const [a, b] = [marker.split('-').map(Number), than.split('-').map(Number)]
  return a.some((each, i) => each > (b[i] ?? 0)) && a.every((each, i) => each >= (b[i] ?? 0))
}

/**
 * What a cell starts from: the entry just saved, until the list has caught up with it. A change made meanwhile then
 * goes on from what was saved, rather than asking about a change of one's own. The list can load an answer from
 * before the last save, so whichever is later counts.
 */
export const startOf = (kept: Kept | undefined, entry: ListedEntry): Entry =>
  kept && isLater(kept.entry.marker, entry.marker) ? kept.entry : entry

const longestWait = 30_000
const at = (id: string, language: string | undefined) =>
  `/entries/${id}${language ? `?language=${encodeURIComponent(language)}` : ''}`

/** Changes entries of a list, in the language it is shown in. */
export const serverFor = (language: string | undefined): Server => {
  const signal = () => AbortSignal.timeout(longestWait)
  return {
    // A list only changes entries that are there already.
    add: () => Promise.reject(new Error('unexpected')),
    change: (id, body) => send<Entry>('PATCH', at(id, language), body, signal()).catch(onRefused),
    read: id => ask<Entry>(at(id, language), { signal: signal() }).catch(onRefused),
  }
}

/** What else shows a saved entry: its history, and where it goes. */
export const afterSave = (saved: Entry) => {
  void queries.invalidateQueries({ queryKey: ['log'] })
  void queries.invalidateQueries({ queryKey: ['releases', saved.id] })
}
