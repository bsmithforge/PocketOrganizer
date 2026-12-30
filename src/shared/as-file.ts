// What the API says about an entry as a file, for the server and the interface alike.

import type { Entry, ExtraField, Linked } from './entries.ts'
import type { Problem } from './errors.ts'
import type { FileInfo } from './files.ts'
import type { Kind, LanguageFiles } from './types.ts'

/** An item of the log as a file brings it, with the key of its field, or the ID of one of the entry's own. */
export interface FileItem {
  at: string
  field?: string
  value?: unknown
  text: string
  links: string[]
}

/** Where it goes in one channel, as far as a file can say. */
export interface FileCell {
  going: boolean
  planned: string | null
  hold: boolean
  text: string | null
}

interface Changing<T> {
  /** Stands for this change when choosing which side of a clash to keep. */
  part: string
  /** The line of the file it is on. */
  line?: number
  /** What it is in the app now. Missing for something the file adds. */
  was?: T
  /** What the file makes it. Missing for something the file takes away. */
  becomes?: T
  /** Changed in the app too, since the file was given out. Nothing is saved until someone chooses. */
  clash?: boolean
  /**
   * In a file with every language, or in an import of an entry with more than one file, the code of the language it
   * changes, when it doesn't change every one.
   */
  language?: string
  /** In an import, for an entry with more than one file: the path of the file it is in, which choices go by. */
  file?: string
}

/** One thing a file would change. Values are as the API gives them, with IDs for options, entries and files. */
export type FileChange =
  | (Changing<unknown> & {
      about: 'value'
      /** The key of the field. */
      field: string
      /** It doesn't vary by language, so it changes every language. */
      everyLanguage?: boolean
      /** It keeps every value, so the new one is added to the log, for today. */
      running?: boolean
    })
  | (Changing<Omit<ExtraField, 'id' | 'last'>> & { about: 'extra'; name: string })
  | (Changing<FileItem> & { about: 'log' })
  | (Changing<FileCell> & { about: 'release'; channel: string })
  | (Changing<{ at: string; link: string | null; note: string }> & { about: 'sent'; channel: string })

/** A name at the top of a file that the type doesn't know. Someone says whether to keep it on this entry. */
export interface FileUnknown {
  name: string
  line: number
  /** Guessed from the value. */
  kind: Kind
  value: unknown
  /** In an import, for an entry with more than one file: the path of the first file that has it. */
  file?: string
}

/** What dropping a file on an entry's page would change. Nothing is saved yet. */
export interface FilePreview {
  /** Send it back to save, so that nothing is saved if the entry changed in between. */
  marker: string
  /** The code of the language the file is in, for a type with languages, unless it holds every language. */
  language?: string
  /** How the file holds its languages, when the type writes its files the other way. It is read all the same. */
  otherLayout?: LanguageFiles
  /** Whether it was compared with the copy of the file that was given out, so that changes made since stay. */
  known: boolean
  /** When that copy was given out. */
  downloaded?: string
  /** Each refuses the whole file. */
  mistakes: Problem[]
  changes: FileChange[]
  unknown: FileUnknown[]
  /** What is worth saying once, such as a time that was written with an offset. */
  notices: string[]
  /** Everything the changes link to, and every file in them. */
  linked: Linked[]
  files: FileInfo[]
}

/** What to do with what a file brings, once someone has looked. */
export interface FileChoices {
  marker: string
  /** For each clash, by its part: keep what the file says, or what the app has. */
  keep?: Record<string, 'file' | 'here'>
  /** For each name the type doesn't know: keep it as a field of this entry's own, or leave it out. */
  unknown?: Record<string, 'keep' | 'leave'>
}

/** What saving a file did. */
export interface FileSaved {
  entry: Entry
  /** How many changes were saved. */
  count: number
  /** Takes it all back, for a while, if nothing changed since. Missing when nothing changed. */
  undo?: string
}
