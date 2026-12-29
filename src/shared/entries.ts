// What the API says about entries, for the server and the interface alike.

import type { Problem } from './errors.ts'
import type { FileInfo } from './files.ts'
import type { Grid, Missing } from './sending.ts'
import type { Translations } from './translations.ts'
import type { Kind } from './types.ts'
import type { GroupValue } from './views.ts'

/** How many entries can be changed at once. */
export const mostAtOnce = 100

/** What became of several entries changed at once. */
export interface Outcome {
  /** Those that changed, or already were as asked. */
  done: string[]
  /** Those that stayed as they were, and why. */
  failed: { id: string; problems: Problem[] }[]
}

/** After marking several sent: also each send that was recorded, to take it back, and what was empty in it. */
export interface SentOutcome extends Outcome {
  sends: { id: string; entry: string; missing: Missing[] }[]
}

/** Values by the key of their field. Empty ones are left out. */
export type Values = Record<string, unknown>

/** A field that only one entry has. */
export interface ExtraField {
  id: string
  name: string
  kind: Kind
  unit?: string
  running?: boolean
  /** Missing while it is empty. */
  value?: unknown
  /** Its value in other languages. Only text that doesn't keep every value has them. */
  translations?: Translations
  /** When it last got a value, if it runs or used to. */
  last?: Last
}

/** When something was last added to the log. */
export interface Last {
  /** A moment, or only a day such as 2026-12-15. */
  at: string
  by: { id: string; name: string }
  /** Who wrote it, as a file brought in from elsewhere names them. "by" is then whoever brought it in. */
  writer?: string
  /** How many there are altogether. */
  count: number
}

/** Kinds that need no settings. Formatted text and choices belong to a type. */
export const extraKinds = [
  'text',
  'long_text',
  'number',
  'toggle',
  'date',
  'date_time',
  'tags',
  'link',
  'file',
  'url',
  'email',
  'phone',
] as const satisfies Kind[]

/**
 * Whether a field of an entry's own has its value in each language. It belongs to that one entry, so it
 * is translated beside the original, as a note or a file is. Other kinds are the same in every language.
 */
export const isTranslatable = ({ kind, running }: Pick<ExtraField, 'kind' | 'running'>) =>
  !running && (kind === 'text' || kind === 'long_text')

/** Who else has an entry open, for whoever has it open too. */
export interface Opening {
  others: { id: string; name: string }[]
  /** Of the entry now. A different one means that someone changed it. */
  marker: string
}

/** Whether a version marker is later than another. Each of its numbers only grows. */
export function isLater(marker: string, than: string) {
  const [a, b] = [marker.split('-').map(Number), than.split('-').map(Number)]
  return a.some((each, i) => each > (b[i] ?? 0)) && a.every((each, i) => each >= (b[i] ?? 0))
}

/** What a link points at. */
export interface Linked {
  id: string
  /** The ID of its type. */
  type: string
  title: string
  trashed: boolean
}

/** Who did something, and when. */
export interface Trace {
  at: string
  by: { id: string; name: string }
}

export interface Entry {
  id: string
  /** The ID of its type. */
  type: string
  /** Its short name in files and the API. */
  key: string
  title: string
  values: Values
  /** Everything its links point at. Entries you can't see are left out, here and in its values. */
  linked: Linked[]
  /** Every file in it, also those in its text. */
  files: FileInfo[]
  /** Send it back when changing this entry. */
  marker: string
  added: Trace
  changed: Trace
  /** When it was put in the trash. */
  trashed?: string
  /** Fields that only this one has. */
  extra: ExtraField[]
  /** When each running field last got a value, by the key of the field. */
  last: Record<string, Last>
  /** The same for its notes, also those written elsewhere that link here. */
  lastNote?: Last
  /** The code of the language it is shown in. Only for types with languages. */
  language?: string
  /** The other languages it has text of its own in. Only for types with languages. */
  translated?: string[]
  /** How many of the fields that vary by language are written in each language after the first, by code. */
  written?: Record<string, number>
  /** The language its title is in, when it has none yet in the one it is shown in. */
  titleIn?: string
}

/** An entry in a list. Formatted text is left out. In groups by tag, it is there once for each of its tags. */
export interface ListedEntry extends Entry {
  group?: GroupValue
  /** Where it goes. Only for types with Sending. */
  grid?: Grid
}

export interface SearchResult extends Linked {
  /**
   * Where the words are, unless its title has them all. A note has no field. Words found only in
   * another language name it.
   */
  found?: { field?: string; text: string; language?: string } | undefined
  /** Only the summary and first picture when compact. Left out when only titles are looked at. */
  card?: Carded
}

/** What a card needs of an entry, apart from its name: its values without formatted text, links and files. */
export type Carded = Pick<Entry, 'values' | 'linked' | 'files' | 'extra'>

/** Something that links to an entry, and the names of the fields it does that with. */
export interface LinkBack extends Linked {
  fields: string[]
}

/** How long deleted entries can still be brought back. */
export const daysInTrash = 30

/** Writing counts as one session until nothing changed for this long. */
export const sessionMinutes = 30

export const mostExtra = 50
