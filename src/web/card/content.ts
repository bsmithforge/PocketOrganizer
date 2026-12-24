// What an entry's card says: its picture, the line under its name, its steps and what comes next.
// Worked out from the entry and its type alone, so that the card is the same wherever it shows.

import { daysFrom, inYear } from '../../shared/calendar.ts'
import { pictureOf, summaryOf } from '../../shared/cards.ts'
import type { Carded, Entry } from '../../shared/entries.ts'
import { isMoment, localTime, type When } from '../../shared/fields/date.ts'
import { isEmpty } from '../../shared/fields/rules.ts'
import type { FileInfo } from '../../shared/files.ts'
import {
  type Channel,
  dueBy,
  type Grid,
  type Plan,
  type Release,
  takes,
  today as todayIn,
} from '../../shared/sending.ts'
import type { EntryType, Field, Option } from '../../shared/types.ts'

export { pictureOf }

/** Something an entry needs, or that comes next for it. The first is the most pressing. */
export type Next =
  | { is: 'needed'; field: Field }
  | { is: 'unwritten'; language: string }
  | { is: 'due' | 'planned'; channel: string; language: string; planned: Plan }
  | {
      is: 'date'
      field: Field
      /** The day, by the reader's clock, and how many days away. "at" is the moment, when it has a time. */
      day: string
      days: number
      at?: string
      /** When it is under way: when it ends, in the same way. */
      until?: { day: string; days: number; at?: string }
    }

export interface Card {
  /** The first picture in a field for files, if there is one. */
  picture?: FileInfo
  /** The fields shown in lists that have something, for the line under the name. */
  summary: Field[]
  steps?: Steps
  next: Next[]
}

export interface Steps {
  field: Field
  options: Option[]
  /** Which of them the entry is at. -1 before the first. */
  at: number
}

interface Context {
  /** The place's time zone, which says when sends are due. */
  zone: string
  /** The reader's time zone, which says what day a date is on, and how far away. The place's when left out. */
  here?: string | undefined
  now?: Date
  /** Where it goes. Lists of types that send have it, and the page reads it apart. */
  grid?: Grid | undefined
  /** To leave out plans for channels that no longer take a language. */
  channels?: Pick<Channel, 'id' | 'languages'>[] | undefined
  /** Lists leave formatted text out, so it can't be known to be empty. */
  listed?: boolean
}

/** How far ahead a date counts as coming next. */
export const daysAhead = 30

/** What a card needs of an entry. Lists, search and the page all have it. */
export type CardEntry = Carded & Partial<Pick<Entry, 'trashed' | 'translated' | 'language'>>

export function cardOf(entry: CardEntry, type: EntryType, context: Context): Card {
  const shown = type.fields.filter(each => !each.hidden)
  const steps = stepsOf(entry, type)
  return {
    ...pictureOf(entry, type),
    summary: summaryOf(entry, type),
    ...(steps ? { steps } : {}),
    next: entry.trashed ? [] : nextOf(entry, type, shown, context),
  }
}

/** The single choice that the type shows as steps, such as a stage. Someone switches it on for one field. */
export const stepsField = (type: EntryType) =>
  type.fields.find(each => each.steps && each.kind === 'choice' && !each.hidden && each.options?.length)

function stepsOf(entry: CardEntry, type: EntryType): Steps | undefined {
  const field = stepsField(type)
  if (!field) return undefined
  const value = entry.values[field.key]
  // A removed option stays in its place while an entry is at it.
  const options = (field.options ?? []).filter(each => !each.hidden || each.id === value)
  return { field, options, at: options.findIndex(each => each.id === value) }
}

/**
 * Languages that something is planned in, but that have nothing written yet. Only those, because translating
 * is often optional, and naming every language on every card would be noise.
 */
function unwritten(type: EntryType, planned: Release[], written: (language: string) => boolean) {
  if (!type.languages) return []
  return [...new Set(planned.map(each => each.language))].filter(each => !written(each))
}

function nextOf(entry: CardEntry, type: EntryType, shown: Field[], context: Context): Next[] {
  const { zone, here = zone, now = new Date(), grid, channels, listed } = context
  const needed: Next[] = shown
    .filter(each => each.required && !each.title && !(listed && each.kind === 'rich_text'))
    .filter(each => isEmpty(entry.values[each.key]))
    .map(field => ({ is: 'needed', field }))

  const written = (language: string) => language === type.language || (entry.translated ?? []).includes(language)
  const taken = (release: Release) => {
    const channel = channels?.find(each => each.id === release.channel)
    return !channels || (channel !== undefined && takes(channel, release.language))
  }
  // Something on hold is never due, and doesn't come next either.
  const going = (grid?.releases ?? [])
    .filter(each => grid!.channels.includes(each.channel) && each.going && each.planned && !each.hold && taken(each))
    .sort((a, b) => sooner(a.planned!, b.planned!))
  // Plans and sends are those of the language shown. The first language still names another language that is
  // planned and not written yet, so it isn't missed; another language speaks only for itself.
  const shownIn = entry.language ?? type.language
  const planned = going.filter(each => each.language === shownIn)
  const named = shownIn === type.language ? going : planned
  const isDue = dueBy(zone, now)
  const send = (is: 'due' | 'planned') => (each: Release) =>
    ({ is, channel: each.channel, language: each.language, planned: each.planned! }) as const

  return [
    ...needed,
    ...unwritten(type, named, written).map(language => ({ is: 'unwritten', language }) as const),
    ...planned.filter(each => isDue(each.planned!)).map(send('due')),
    // The soonest is enough here. Where it goes shows the others.
    ...planned
      .filter(each => !isDue(each.planned!))
      .slice(0, 1)
      .map(send('planned')),
    ...datesOf(entry, type, now, here),
  ]
}

/** A day without a time is due from its start, so it comes before the times of that day. */
const sooner = (a: Plan, b: Plan) =>
  a.day.localeCompare(b.day) || Number(Boolean(a.at)) - Number(Boolean(b.at)) || (a.at ?? '').localeCompare(b.at ?? '')

/**
 * The dates on the calendar that come within a month, soonest first. One that comes every year counts from its next.
 * One that has started and hasn't ended yet is under way, and says when it ends.
 */
function datesOf(entry: CardEntry, type: EntryType, now: Date, zone: string): Next[] {
  if (!type.calendar) return []
  const today = todayIn(zone, now)
  const filled = (id: string | undefined) => {
    const field = type.fields.find(each => each.id === id && !each.hidden)
    const value = field && entry.values[field.key]
    return field && !isEmpty(value) ? { field, value: value as When } : undefined
  }
  // A time falls on the day the reader's clock says, as on the calendar.
  const when = (value: When) => {
    const day = isMoment(value) ? localTime(value.at, zone).slice(0, 10) : value
    return { day, days: daysFrom(today, day), ...(isMoment(value) ? { at: value.at } : {}) }
  }
  return type.dates
    .flatMap(({ field: id, end: endId, yearly }): Extract<Next, { is: 'date' }>[] => {
      const start = filled(id)
      if (!start) return []
      const end = yearly ? undefined : filled(endId)
      if (end && hasEnded(end.value, now, today)) return []
      if (end && hasStarted(start.value, now, today))
        return [{ is: 'date', field: start.field, ...when(start.value), until: when(end.value) }]
      const { day: on, at } = when(start.value)
      const year = Number(today.slice(0, 4))
      const day = !yearly ? on : inYear(on, year) >= today ? inYear(on, year) : inYear(on, year + 1)
      const days = daysFrom(today, day)
      return days >= 0 && days <= daysAhead
        ? [{ is: 'date', field: start.field, day, days, ...(at && !yearly ? { at } : {}) }]
        : []
    })
    .sort((a, b) => a.days - b.days)
}

const hasStarted = (start: When, now: Date, today: string) =>
  isMoment(start) ? Date.parse(start.at) <= now.getTime() : start <= today
/** A day alone ends when that day does. */
const hasEnded = (end: When, now: Date, today: string) =>
  isMoment(end) ? Date.parse(end.at) <= now.getTime() : end < today
