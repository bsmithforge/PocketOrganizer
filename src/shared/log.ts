// The log of an entry: its notes and the values of its running fields, newest first.

import type { Linked, Trace } from './entries.ts'
import type { FileInfo } from './files.ts'
import type { Translations } from './translations.ts'

export interface Said {
  /** When it was so: a moment, or only a day such as 2026-12-15. */
  at: string
  /** For a running field. Missing when it was emptied. */
  value?: unknown
  /** The note itself, as Markdown, or a remark beside a value in plain text. */
  text: string
  /** What a note links to. Entries you can't see are left out. */
  links: string[]
  /** The text in other languages, when someone translated it. */
  translations?: Translations
}

export interface LogItem extends Said {
  id: string
  /** The key of a running field, or the ID of one that only this entry has. Missing for a note. */
  field?: string
  /** Who wrote it down, and when. */
  added: Trace
  /** Who wrote it, as a file brought in from elsewhere names them. Whoever brought it in added it. */
  writer?: string
  /** What it said before each correction, the newest first, and who corrected it. */
  earlier: (Said & { corrected: Trace })[]
  /** Send it back when changing this. */
  marker: number
  /** Only people who could put it back see what was removed. */
  removed?: Trace
  /** The entry it was written in, for a note that links here. */
  from?: Linked
}

export interface Log {
  items: LogItem[]
  next: string | null
  /** Everything that the items link to. */
  linked: Linked[]
  /** Every file in them. */
  files: FileInfo[]
}

export const mostInLog = { text: 10_000, links: 50 }
