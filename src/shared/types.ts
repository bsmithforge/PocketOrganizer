// What a type is: a kind of thing that people define and keep track of.

import type { Level } from './access.ts'
import type { CalendarDate } from './calendar.ts'
import type { TypeChannel } from './sending.ts'
import type { Translations } from './translations.ts'

/** Every kind of field. The order is the one people choose from. */
export const kinds = [
  'text',
  'long_text',
  'rich_text',
  'number',
  'toggle',
  'date',
  'date_time',
  'choice',
  'choices',
  'tags',
  'link',
  'file',
  'url',
  'email',
  'phone',
] as const
export type Kind = (typeof kinds)[number]

/** One option of a choice. Entries store its ID, so rewording it changes none of them. */
export interface Option {
  id: string
  name: string
  /** Removed, but still shown on entries that use it. */
  hidden: boolean
  /** Its name in other languages. */
  translations?: Translations
}

export interface Field {
  /** Never changes, because it is what entries store values under. */
  id: string
  /** Its name in files and the API. */
  key: string
  name: string
  kind: Kind
  /** The one field that names an entry. Always short text. */
  title: boolean
  help: string
  required: boolean
  /** A starting column in lists. */
  inList: boolean
  /** Removed from entries, with its values kept. */
  hidden: boolean
  /** Whether each new value is added with its date, instead of replacing the last one. */
  running?: boolean
  /** Whether each language has its own value. Only shown for types with languages. */
  perLanguage: boolean
  /** Whether it goes out with what is sent, and with entries that link here. */
  shared: boolean
  /** Its name and help in other languages. */
  translations?: Translations

  // The rest only exist for some kinds. See settingsOf.
  /** What a new entry starts with. For dates, "now" means the day or moment it is added. */
  default?: unknown
  options?: Option[]
  /** Shown after a number, such as "kg". */
  unit?: string
  /** The types a link can point to. Empty means any, and "other" stands for types you can't see. */
  to?: string[]
  /** Whether it can hold several. */
  many?: boolean
  /** Whether a single choice shows on each entry as steps, one after the other, such as a stage. */
  steps?: boolean
}

/** Whether a new field varies by language, until someone says otherwise. */
export const variesFirst = (kind: Kind) => kind === 'long_text' || kind === 'rich_text'

type Setting = 'default' | 'options' | 'unit' | 'to' | 'many'
export const settingsOf: Record<Kind, readonly Setting[]> = {
  text: ['default'],
  long_text: ['default'],
  rich_text: [],
  number: ['unit', 'default'],
  toggle: ['default'],
  date: ['default'],
  date_time: ['default'],
  choice: ['options', 'default'],
  choices: ['options', 'default'],
  tags: ['default'],
  link: ['to', 'many'],
  file: ['many'],
  url: ['default'],
  email: [],
  phone: [],
}

/** Kinds that can become one another. Links and files point at something, so words can't replace them. */
export const canConvert = (from: Kind, to: Kind) =>
  from !== to && ![from, to].some(each => ['link', 'file'].includes(each))

/** How a type with languages writes its entries as files. The first is the default. */
export const languageLayouts = ['each_language', 'first_language_first'] as const
export type LanguageFiles = (typeof languageLayouts)[number]

/** Long texts would fill the log, and they have a history of their own. */
export const canRun = (kind: Kind) => kind !== 'long_text' && kind !== 'rich_text'

/** Whether someone can give a field a value: not a link that only points at types they can't see. */
export const canFill = ({ kind, to = [] }: { kind: string; to?: string[] | undefined }) =>
  kind !== 'link' || !to.length || to.some(each => each !== 'other')

export interface EntryType {
  id: string
  /** Its name in addresses, files and the API. */
  key: string
  /** One of them, such as "Song". */
  name: string
  /** Several, such as "Songs". */
  plural: string
  /** A name from our icons, or an emoji. */
  icon: string
  color: string
  /** Only for Owners and the people who were picked. */
  private: boolean
  fields: Field[]
  /** Advice for whoever writes the entries. */
  guidance: string
  /** Whether its entries are written in several languages. */
  languages: boolean
  /** The code of the language it was first written in, such as "en". Without languages, its only one. */
  language: string
  /** Its names and guidance in other languages. These can be there also while it has no languages. */
  translations: Translations
  /** Whether its entries are sent somewhere, with a grid of where each one goes. */
  sending: boolean
  /** Where its entries usually go, in order. */
  channels: TypeChannel[]
  /** Whether its dates are on the calendar. */
  calendar: boolean
  /** Which of them, kept also while the calendar is off. */
  dates: CalendarDate[]
  /**
   * The ID of the single choice field whose options are the lanes of its boards, unless a board chose another.
   * Without one, they are the field that shows as steps, or else the first.
   */
  lanes?: string
  /** How its entries are written as files in several languages, when it isn't one file for each. Kept without languages. */
  languageFiles?: LanguageFiles
  marker: number
  /** What you may do with its entries. */
  level: Level
  /** How many there are, apart from those in the trash. */
  entries: number
  /** How many are in the trash. Only for someone who may change types and edit entries of this one. */
  trashed?: number
}

export const most = {
  types: 200,
  fields: 100,
  options: 300,
  name: 100,
  help: 300,
  guidance: 10_000,
  unit: 20,
  files: 100,
}

/** What would happen to the values of a field if its kind changed. */
export interface Conversion {
  /** Values that stay as they are, in their new form. */
  fits: number
  /** Values that would lose something, such as formatting. */
  loses: number
  /** Values that can't be converted. */
  fails: number
  /** A few of those that lose something or fail. */
  examples: { entry: string; value: string; loses: boolean }[]
}
