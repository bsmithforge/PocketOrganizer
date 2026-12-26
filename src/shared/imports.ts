// What the API says about bringing in a zip of files, for the server and the interface alike.

import type { FileChange, FileUnknown } from './as-file.ts'
import type { Problem } from './errors.ts'
import type { Kind } from './types.ts'

/** What bringing in one file, or one entry's files, would do. */
export type ImportIs = 'added' | 'changed' | 'same' | 'missing' | 'unreadable'

export interface ImportCard {
  /** The path of its file in the zip, which stands for it in choices. An entry that is missing has the path it was given out as. */
  path: string
  is: ImportIs
  /** The key in the zip of the type it is in. See ImportType. */
  type: string
  /** The entry here, for one that is changed, the same or missing. */
  entry?: string
  title: string
  /** Its values that lists show, by the keys of their fields, as the API gives them. Only for one that is added. */
  values?: Record<string, unknown>
  /** What it changes, for one that is changed. Those with `clash` wait for a choice. */
  changes?: FileChange[]
  /** Names its file has that its type doesn't. */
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
  /** The fields of one that would be made, by their keys. */
  fields?: { key: string; name: string; kind: Kind }[]
  /** Why its entries can't come in, such as for someone who may only look at them. */
  refused?: Problem[]
  /** Names its entries have that it doesn't, with how many entries have each. */
  unknown: { name: string; kind: Kind; count: number }[]
  /** Whether those names can be added to it as fields, which needs the right to change types. */
  canAdd: boolean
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
  place: { timeZone?: string; languages: string[]; channels: string[]; refused?: Problem[] }
  types: ImportType[]
  counts: ImportCounts
  /** The first cards, with clashes and names a type doesn't have first. The rest are asked for after the last. */
  cards: ImportCard[]
  next: string | null
  /** How many files that entries use come with it. */
  files: number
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
  /** For each clash, by the path of its file and then its part: keep what the file says, or what the app has. */
  keep?: Record<string, Record<string, 'file' | 'here'>>
  /**
   * For each name a type doesn't have, by the type's key in the zip and then the name: add it to the type as a field,
   * keep it as a field of each entry's own, or leave it out.
   */
  unknown?: Record<string, Record<string, 'type' | 'keep' | 'leave'>>
  /** The paths of missing entries to put in the trash. The others stay as they are. */
  trash?: string[]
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
