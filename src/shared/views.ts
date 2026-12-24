// How a list can be shaped: filtered, sorted, grouped, and with which columns. A view is a saved shape.

import type { Linked, ListedEntry } from './entries.ts'
import { isDay } from './fields/date.ts'
import { isEmpty, rules } from './fields/index.ts'
import { plain } from './keys.ts'
import type { Shape, Test } from './shape.ts'
import type { Translations } from './translations.ts'
import type { EntryType, Field, Kind } from './types.ts'

export * from './shape.ts'

export const mostOf = { conditions: 20, sort: 3, columns: 30, values: 50, shape: 4000, views: 100, words: 200 }

/**
 * Some facts that every entry has aren't fields: when something happened, and who did it.
 * "last" is when something was last added to the log, if ever. "language" is what it is written in.
 * "cell" is one cell of its grid: where it goes in one language, when, and whether it went.
 */
export type PartKind = Kind | 'moment' | 'person' | 'last' | 'language' | 'cell'

/** Anything a list can be shaped by. */
export interface Part extends Pick<Field, 'options' | 'unit' | 'to' | 'many'> {
  /**
   * What shapes and the API call it. A field of the type goes by its ID, and the API takes its key
   * too. One that only some entries have is "extra:number:shirt size", and a fact "entry:added".
   * With "log:" before it, it is when a running field last got a value.
   */
  ref: string
  kind: PartKind
  /** Missing for facts, which the interface names itself. */
  name?: string
  /** The field that names each entry. */
  title?: boolean
}

export const facts = {
  'entry:added': 'moment',
  'entry:changed': 'moment',
  'entry:added_by': 'person',
  'entry:changed_by': 'person',
  'entry:noted': 'last',
} as const satisfies Record<string, PartKind>
export type Fact = keyof typeof facts
export const isFact = (ref: string): ref is Fact => Object.hasOwn(facts, ref)

/** The languages an entry has text of its own in. Only for types written in several. */
export const writtenPart = 'entry:written'

/** One cell of the grid of every entry: a channel in one language, such as "channel:<ID>:fr". */
export const cellPart = (channel: string, language: string) => `channel:${channel}:${language}`
export function cellOf(ref: string) {
  const [, channel, language] = /^channel:([^:]+):([^:]+)$/.exec(ref) ?? []
  return channel && language ? { channel, language } : undefined
}

/** What a cell can say, in the order a list is grouped in. See labelOf. */
export const cellStates = ['due', 'planned', 'changed', 'sent', 'to_do', 'no_text', 'not_going'] as const

/** What a list can say about a cell. The interface names its states. */
export const partOfCell = ({ channel, language }: { channel: string; language: string }): Part => ({
  ref: cellPart(channel, language),
  kind: 'cell',
  options: cellStates.map(id => ({ id, name: id, hidden: false })),
})

/** A field that at least one entry of a type has for itself. Those with the same name and kind count as one. */
export interface ExtraPart {
  ref: string
  name: string
  kind: Kind
  unit?: string
  /** Whether it runs in any of them. */
  running?: boolean
  entries: number
}

/** Where the values of such a field are found. Capitals, accents and quotes make no difference. */
export const extraKey = (kind: Kind, name: string) =>
  `${kind}:${plain(name).replace(/["\\]/g, '').replace(/\s+/g, ' ').trim()}`

/** Everything the entries of a type can be shaped by. The cells are those of its grid that are known. */
export const partsOf = (
  type: Pick<EntryType, 'fields' | 'languages'>,
  extra: ExtraPart[] = [],
  cells: { channel: string; language: string }[] = [],
): Part[] => [
  ...type.fields
    .filter(each => !each.hidden)
    .flatMap(({ id, ...field }) => [{ ref: id, ...field }, ...(field.running ? [lastOf(id, field.name)] : [])]),
  ...extra.flatMap(({ ref, name, kind, unit, running }) => [
    { ref, name, kind, many: true, ...(unit ? { unit } : {}) },
    ...(running ? [lastOf(ref, name)] : []),
  ]),
  ...cells.map(partOfCell),
  ...Object.entries(facts).map(([ref, kind]) => ({ ref, kind })),
  ...(type.languages ? [{ ref: writtenPart, kind: 'language' as const }] : []),
]

const lastOf = (ref: string, name: string): Part => ({ ref: `log:${ref}`, name, kind: 'last' })

const always: Test[] = ['not_empty', 'empty']
const words: Test[] = ['contains', 'is', 'starts_with', ...always]
const pick: Test[] = ['any_of', 'none_of', ...always]
const days: Test[] = ['on', 'before', 'after', 'between', 'next_days', 'last_days', ...always]

/** What each kind can be filtered by. The first is the one people start with. */
export const testsOf: Record<PartKind, Test[]> = {
  text: words,
  long_text: ['contains', ...always],
  rich_text: ['contains', ...always],
  number: ['equals', 'above', 'below', 'between', ...always],
  // One that was never touched counts as no, so there is nothing to call empty.
  toggle: ['yes', 'no'],
  date: days,
  date_time: days,
  choice: pick,
  choices: pick,
  tags: pick,
  link: pick,
  file: always,
  url: words,
  email: words,
  phone: words,
  moment: ['on', 'before', 'after', 'between', 'last_days'],
  person: ['any_of', 'none_of'],
  // People mostly look for what was forgotten.
  last: ['not_last_days', 'last_days', 'on', 'before', 'after', 'between', ...always],
  // And for what isn't translated yet.
  language: ['none_of', 'any_of'],
  // What it says, or when it is planned.
  cell: ['any_of', 'none_of', 'on', 'before', 'after', 'between', 'next_days', 'last_days', 'empty', 'not_empty'],
}

/** Every entry would have a group of its own by these. */
export const canGroup = ({ kind, title }: Part) =>
  !title && !['long_text', 'rich_text', 'file', 'language'].includes(kind)
/** Formatted text is too long for a table, and pictures would be too large. */
export const canShow = ({ kind, title }: Part) => !title && !['rich_text', 'file', 'language'].includes(kind)

/** Files have no order of their own, and neither has a list of languages. */
export const canSort = ({ kind }: Part) => kind !== 'file' && kind !== 'language'

export const needsValue = (test: Test) => !['yes', 'no', 'empty', 'not_empty'].includes(test)

/** Gives the value of a condition its one standard form, or nothing if it doesn't fit. */
export function checkValue({ kind, options = [] }: Part, is: Test, value: unknown): unknown {
  const day = (each: unknown) => (typeof each === 'string' && isDay(each) ? each : undefined)
  const number = (each: unknown) => (typeof each === 'number' && Number.isFinite(each) ? each : undefined)
  const one: (each: unknown) => string | number | undefined = kind === 'number' ? number : day
  switch (is) {
    case 'contains':
    case 'is':
    case 'starts_with': {
      if (typeof value !== 'string' || value.length > mostOf.words) return undefined
      // A phone number has nothing to compare once everything but its digits is gone.
      const left = is === 'contains' ? plain(value).trim() : rules[kind as Kind].sort!(value)
      return left ? value.trim() : undefined
    }
    case 'between': {
      if (!Array.isArray(value) || value.length !== 2) return undefined
      const [from, to] = value.map(one)
      if (from === undefined || to === undefined) return undefined
      return from <= to ? [from, to] : [to, from]
    }
    case 'next_days':
    case 'last_days':
    case 'not_last_days':
      return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 36_500 ? value : undefined
    case 'any_of':
    case 'none_of': {
      if (!Array.isArray(value) || isEmpty(value) || value.length > mostOf.values) return undefined
      if (!value.every(each => typeof each === 'string' && each)) return undefined
      const known = (id: string) => options.some(each => each.id === id)
      if ((kind === 'choice' || kind === 'choices' || kind === 'cell') && !value.every(known)) return undefined
      return [...new Set(value)]
    }
    default:
      return one(value)
  }
}

export interface View {
  id: string
  /** The ID of its type. */
  type: string
  name: string
  /** Whether everyone who can see the type has it too. */
  shared: boolean
  /** Entries that its conditions mention and that you can't see are called "other". */
  shape: Shape
  /** Its name in other languages. */
  translations: Translations
  marker: number
  by: { id: string; name: string }
  /** Whether you may change or delete it. */
  canChange: boolean
}

/** What a group stands for: an option, an entry, a person, a tag, a month such as 2026-12, a number or a text. */
export type GroupValue = string | number | boolean | null
export interface Group {
  value: GroupValue
  entries: number
}

export interface EntryList {
  items: ListedEntry[]
  next: string | null
  /** How many entries each group on this page has altogether. */
  groups: Group[]
  /** How many there are altogether. Only with the first page. */
  total?: number
  /** What the conditions link to. */
  linked: Linked[]
}

/** One lane of a board: the entries that have one option of its field, or none. */
export interface Lane {
  /** The ID of the option, or null for the entries without one, which are Unassigned. */
  value: string | null
  /** How many entries it holds altogether that fit the shape and the words. */
  entries: number
  items: ListedEntry[]
  /** Ask again with this lane and this as "after" for more. */
  next: string | null
}

export interface Board {
  /** The ID of the single choice field whose options are the lanes. */
  field: string
  /** Unassigned first, then one for each option in its order. */
  lanes: Lane[]
  /** What the conditions link to. */
  linked: Linked[]
}

/** A board made with a field of its own: the type with that field, and the board saved as a view. */
export interface MadeBoard {
  type: EntryType
  view: View
}
