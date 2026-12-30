// Sending: the places things go, what is planned for each entry, and what each cell of its grid says.

import { type Access, atLeast, can, type Level } from './access.ts'
import { localTime } from './fields/date.ts'
import type { FileInfo } from './files.ts'
import type { Field, Option } from './types.ts'

export interface Channel {
  id: string
  name: string
  /** The codes of the languages it takes. Empty for all of them. */
  languages: string[]
  /** Whether it takes formatted text, or only plain text. */
  formatted: boolean
  /** Hidden, with everything kept. */
  removed: boolean
  marker: number
}

export const mostChannels = 50

/** What the ID of a channel that files bring in starts with until it is here, before its name. */
export const newChannel = 'new:'

/** What a channel is called, also one that files bring in. */
export const channelNamed = (channels: Channel[], id: string) =>
  channels.find(each => each.id === id)?.name ?? (id.startsWith(newChannel) ? id.slice(newChannel.length) : '')

/** One of the usual channels of a type. */
export interface TypeChannel {
  id: string
  /** Entries added before this don't have it, unless they were given it. Empty for every entry. */
  since: string | null
}

/** When a release is planned. */
export interface Plan {
  /** The day, in the place's time zone. */
  day: string
  /** The moment, when it has a time. */
  at?: string
}

/** One entry, in one language, headed for one channel: a cell of its grid. */
export interface Release {
  /** The code of a language. */
  language: string
  /** The ID of a channel. */
  channel: string
  /** False once someone said it isn't going there. */
  going: boolean
  planned: Plan | null
  /** Stops it from our side, whatever its plan says. */
  hold: boolean
  /** Text of its own for this channel. Without it, the channel takes the entry's. */
  text: string | null
  /** 0 for a cell that nobody has changed yet. */
  marker: number
  changed?: { at: string; by: { id: string; name: string } }
  /** Once it was sent. */
  sent?: Sent
}

/** What the sends of a cell come to. */
export interface Sent {
  times: number
  /** When the last one went out. */
  last: string
  /** Whether what would go out now differs from what the last one copied. */
  changed: boolean
}

/** A field as it went out, with what is needed to show it: its name then, and the options it used. */
export interface CopiedField extends Pick<Field, 'id' | 'key' | 'name' | 'kind' | 'unit' | 'many'> {
  options?: Option[]
  /** As it was stored: the IDs of options, entries and files. */
  value: unknown
}

/** An entry that what went out linked to. One whose type shares nothing has only its ID. */
export interface CopiedEntry {
  id: string
  /** Left out for those who can't see its type. */
  type?: string
  title?: string
  fields: CopiedField[]
}

/** An exact copy of what went out. */
export interface Copy {
  /** The shared fields that had something, in the language it went out in. */
  fields: CopiedField[]
  /** The channel's own text, when it had one. */
  text?: string
  linked: CopiedEntry[]
  /** As they were described then. */
  files: Omit<FileInfo, 'translations' | 'added'>[]
}

/** A required field that was empty. */
export interface Missing {
  id: string
  name: string
}

/** One time a release went out. */
export interface Send {
  id: string
  language: string
  channel: string
  at: string
  /** Where it can be seen, such as the post itself. */
  link: string | null
  note: string
  missing: Missing[]
  copy: Copy
  /** The files of the copy that are still kept. One that was removed for good is only described. */
  kept: string[]
  marker: number
  added: { at: string; by: { id: string; name: string } }
  changed: { at: string; by: { id: string; name: string } }
  /** Who sent it, as a file brought in from elsewhere names them. Whoever brought it in added it. */
  writer?: string
}

/** What a cell would send now, for posting it by hand: the title first, then each text. */
export interface Post {
  /** Send this back when recording a copy, so a later edit can't be recorded in its place. */
  version: string
  /** Whether the channel takes formatted text. */
  formatted: boolean
  /** Formatted text is Markdown, and any other is plain. */
  parts: { markdown: boolean; text: string }[]
}

export interface Grid {
  /** The channels this entry shows, in order. */
  channels: string[]
  /** The cells that someone changed. Any other is going, with nothing planned. */
  releases: Release[]
}

/** A cell as it is before anyone changes it. */
export const untouched = (language: string, channel: string): Release => ({
  language,
  channel,
  going: true,
  planned: null,
  hold: false,
  text: null,
  marker: 0,
})

/** Planning and holding take the permission for it. Writing for a channel is writing, so it takes Edit. */
export const canPlan = (access: Access, level: Level) => can(access, 'send') && atLeast(level, 'view')
export const canWriteFor = (level: Level) => atLeast(level, 'edit')

/** Whether a channel takes a language. */
export const takes = (channel: Pick<Channel, 'languages'>, language: string) =>
  !channel.languages.length || channel.languages.includes(language)

/** The day it is now in a time zone. */
export const today = (zone: string, now = new Date()) => localTime(now.toISOString(), zone).slice(0, 10)

/** A day is due once it starts, and a time once it is reached. */
/** Whether plans are due. Working out the day once is quicker for many. */
export function dueBy(zone: string, now = new Date()) {
  const day = today(zone, now)
  return ({ day: on, at }: Plan) => (at ? Date.parse(at) <= now.getTime() : on <= day)
}

export const isDue = (plan: Plan, zone: string, now = new Date()) => dueBy(zone, now)(plan)

/** What a cell says. The first that applies wins. Something on hold is never due. */
export interface Label {
  is: 'not_going' | 'due' | 'planned' | 'changed' | 'sent' | 'no_text' | 'to_do'
  planned?: Plan
  sent?: Pick<Sent, 'times' | 'last'>
  hold: boolean
}

export function labelOf(
  { going, planned, hold, text, sent }: Release,
  { written, zone, now = new Date() }: { written: boolean; zone: string; now?: Date },
): Label {
  if (!going && !sent) return { is: 'not_going', hold: false }
  if (going && planned) return { is: !hold && isDue(planned, zone, now) ? 'due' : 'planned', planned, hold }
  if (sent) return { is: sent.changed ? 'changed' : 'sent', sent: { times: sent.times, last: sent.last }, hold }
  return { is: written || text ? 'to_do' : 'no_text', hold }
}

/** A new field goes out with a send if its type sends, apart from ways to reach someone. */
export const sharedFirst = (kind: Field['kind'], sending: boolean) => sending && kind !== 'email' && kind !== 'phone'
