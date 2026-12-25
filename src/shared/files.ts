// What the API says about files, for the server and the interface alike.

import type { Linked, Trace } from './entries.ts'
import type { Translations } from './translations.ts'

export interface FileInfo {
  id: string
  name: string
  /** What its content is, such as "image/jpeg". Found out by looking, not by its name. */
  type: string
  /** In bytes. */
  size: number
  /** Of a picture, the way up it is shown. */
  width?: number
  height?: number
  /** What a picture shows, or what is said in a recording, for people who can't see or hear it. */
  description: string
  /** Its name and description in other languages. */
  translations: Translations
  added: Trace
}

/** An entry that a file is used in, and the names of the fields. Notes have none. */
export interface FileUse extends Linked {
  fields: string[]
  inNotes: boolean
  /** Only an earlier version of it still has the file. */
  isPast: boolean
}

export interface FileDetails extends FileInfo {
  /** Up to 50 of the entries that use it. */
  uses: FileUse[]
  /** How many you can see altogether. Where else it is used isn't said, as if it weren't. */
  entries: number
  canChange: boolean
  /** Whether you may delete it for good, everywhere it is used. */
  canDelete: boolean
}

export const mostOfFile = { name: 200, description: 2000 }

export type Shown = 'picture' | 'audio' | 'video' | 'document' | 'other'

const pictures = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif']

/** How a file can be shown in a page. None of these can hold a script that runs there. */
export function shownAs(type: string): Shown {
  if (pictures.includes(type)) return 'picture'
  if (['audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/flac', 'audio/aac', 'audio/mp4', 'audio/webm'].includes(type))
    return 'audio'
  if (['video/mp4', 'video/webm', 'video/ogg', 'video/quicktime'].includes(type)) return 'video'
  return type === 'application/pdf' ? 'document' : 'other'
}

export const contentOf = (id: string) => `/api/v1/files/${id}/content`
