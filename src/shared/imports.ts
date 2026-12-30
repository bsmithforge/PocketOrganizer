// What the API says about bringing in a zip of files, for the server and the interface alike.

import type { FileChange, FileUnknown } from './as-file.ts'
import type { CalendarDate } from './calendar.ts'
import type { Carded, Linked } from './entries.ts'
import type { Problem } from './errors.ts'
import type { Field, Kind } from './types.ts'

/** What bringing in one file, or one entry's files, would do. */
export type ImportIs = 'added' | 'changed' | 'same' | 'missing' | 'unreadable'

export interface ImportCard {
  /** The path of its file in the zip, which stands for it in choices. An entry that is missing has the path it was given out as. */
  path: string
  is: ImportIs
  /** The key in the zip of the type it is in. See ImportType. */
  type: string
  /**
   * The entry here, for one that is changed, the same or missing. One that someone can't see any more, or that went,
   * is a card that can't be read, since it changed, and a missing one isn't listed.
   */
  entry?: string
  /** For one that is here, its name as it is now, as its card is. */
  title: string
  /** Its values that lists show, by the keys of their fields, as the API gives them. Only for one that is added. */
  values?: Record<string, unknown>
  /** For one that is here: its card as it is now, as search gives it, so that it looks as it does everywhere. */
  card?: Carded
  /**
   * What it changes, for one that is changed. Those with `clash` wait for a choice. With more than one file, each says
   * its own in `file`.
   */
  changes?: FileChange[]
  /**
   * Every entry that its changes and values link to, by name, as far as this person may see them. For one that comes in
   * with it, the type is the one here, or else its key in the zip.
   */
  linked?: Linked[]
  /** Names its files have that its type doesn't, each once. */
  unknown?: FileUnknown[]
  /** Why it can't be read. It stays out, and the rest come in. */
  mistakes?: Problem[]
  notices?: string[]
  /** For a type with a file for each language, the other files of the same entry. */
  also?: string[]
}

/** A type that entries come into: one that is here, or one that its file in the zip makes. */
export interface ImportType {
  /** Its key in the zip, which stands for it in choices. */
  key: string
  name: string
  plural: string
  /** The ID of the type here. Missing for one that would be made. */
  id?: string
  /** How one that would be made looks. A folder's suggested type says it even while it can't be made. */
  icon?: string
  color?: string
  /**
   * What the cards of what comes into one that would be made need: its fields, which of them show in lists, the
   * options and units that their values are said with, its dates, and the language it is written in first.
   */
  fields?: Pick<Field, 'key' | 'name' | 'kind' | 'title' | 'inList' | 'options' | 'unit'>[]
  /** Which of its dates are on the calendar, naming fields by their keys. */
  dates?: CalendarDate[]
  language?: string
  /** Why its entries can't come in, such as for someone who may only look at them. */
  refused?: Problem[]
  /** Names its entries have that it doesn't, with how many entries have each. */
  unknown: { name: string; kind: Kind; count: number }[]
  /** Whether those names can be added to it as fields, which needs the right to change types. */
  canAdd: boolean
  /** For a type suggested from a folder brought as it is: where each field comes from, and what else it found. */
  suggested?: ImportSuggested
  /**
   * For a folder brought into a type that sends: its channels, since the files don't say where their entries were sent.
   * See ImportChoices' "past".
   */
  past?: { id: string; name: string }[]
}

/** What is said of where new entries were sent before, once for each channel: already sent, not planned, or not going. */
export type ImportPast = 'sent' | 'not_planned' | 'not_going'
export const importPasts: ImportPast[] = ['sent', 'not_planned', 'not_going']

/** A type suggested from a folder brought as it is, which can be changed before it is made. See ImportShape. */
export interface ImportSuggested {
  /** Each field, by the key that choices name it by, with where each entry's value comes from. */
  fields: {
    key: string
    name: string
    kind: Kind
    /** A name at the top of each file, its first heading, its file name, the day its name starts with, the folder it is in, or its text. */
    from: { top: string } | { heading: true } | { file: true } | { day: true } | { folder: true } | { text: true }
    perLanguage: boolean
    options?: string[]
    /** How many files have it. */
    files: number
    /** It names each entry, so it can't be left out, and it is always text. */
    title?: true
    /** It was left out, so it can be brought back. */
    left?: true
  }[]
  /** The folders inside it, each of which can be left out. */
  folders: string[]
  /** Where the name of each entry comes from first: a name at the top, its first heading, or its file name. */
  title: 'top' | 'heading' | 'file'
  /** The languages of its files, the first first, and whether each is said by a folder or by the end of a file name. */
  languages?: { by: 'folder' | 'name'; codes: string[] }
  /** Names at the top that hold names of their own, such as Hugo's "menu", which stay in the files as they are. */
  stays: string[]
  /** Whether it looks like it holds someone's personal details, such as email addresses, so it is private at first. */
  private: boolean
}

/** Changes to a type suggested from a folder, before it is made. */
export interface ImportShape {
  name?: string
  plural?: string
  private?: boolean
  /** For each field, by its key in ImportSuggested: another name or kind, or leaving it out. */
  fields?: Record<string, { name?: string; kind?: Kind; leave?: boolean }>
  /** Where each entry's name comes from when the top doesn't say it: its first heading, or its file name. */
  title?: 'heading' | 'file'
  /** The folders inside it whose files stay out. */
  leave?: string[]
}

export interface ImportCounts {
  added: number
  changed: number
  /** Changed here and in the file since it was given out, so they wait for a choice. */
  clashes: number
  same: number
  missing: number
  unreadable: number
}

/** What bringing in a zip would do. Nothing is saved yet. */
export interface ImportPreview {
  /** What to ask for it by. It is kept for an hour, only for whoever sent it. */
  id: string
  /** Send it back to bring it in, so that nothing comes in if anything changed in between. */
  marker: string
  /** What the place's own file would change: its time zone, and the languages and channels it adds. */
  place: {
    timeZone?: string
    languages: string[]
    /**
     * The languages that the files are in, that the place lacks and that may be added or left out, whether or not they
     * are being added. See ImportChoices' "languages".
     */
    lacking: string[]
    channels: string[]
    refused?: Problem[]
  }
  types: ImportType[]
  counts: ImportCounts
  /** The first cards, with clashes and names a type doesn't have first. The rest are asked for after the last. */
  cards: ImportCard[]
  next: string | null
  /** How many files that entries use come with it. */
  files: number
  /** The path of each of those files that is not here yet, such as a picture a file shows. */
  brings: string[]
  /** What is neither an entry nor the place's, which stays where it is. */
  stays: string[]
  notices: string[]
}

export interface ImportCards {
  cards: ImportCard[]
  next: string | null
}

/** What to do with what the zip brings, once someone has looked. */
export interface ImportChoices {
  marker: string
  /**
   * For each clash, by the path of its file and then its part: keep what the file says, or what the app has. The path
   * is the change's `file`, or the card's `path` when it says none.
   */
  keep?: Record<string, Record<string, 'file' | 'here'>>
  /**
   * For each name a type doesn't have, by the type's key in the zip and then the name: add it to the type as a field,
   * keep it as a field of each entry's own, or leave it out.
   */
  unknown?: Record<string, Record<string, 'type' | 'keep' | 'leave'>>
  /** The paths of missing entries to put in the trash. The others stay as they are. */
  trash?: string[]
  /** For a folder brought as it is, by its type's key: changes to the type suggested for it. */
  shape?: Record<string, ImportShape>
  /** Whether languages that a folder's files are in and the place doesn't have are added. Otherwise their files stay out. */
  languages?: boolean
  /**
   * For each type that asks, by its key and then the ID of a channel: where its new entries were before. Already sent
   * records a send at each entry's own day, or now, not going says it isn't going there, and not planned, the default,
   * leaves it as a new entry is.
   */
  past?: Record<string, Record<string, ImportPast>>
}

/** What bringing it in did. */
export interface ImportDone {
  added: number
  changed: number
  trashed: number
  /** The types it made. */
  types: number
  /** What is worth saying once, such as a view that couldn't be made. */
  notices: string[]
  /** Takes it all back, for a while, if nothing changed since. Missing when nothing changed. */
  undo?: string
}
