// What an entry's card says: its picture, the line under its name, its steps and what comes next.
// Worked out from the entry and its type alone, so that the card is the same wherever it shows.

import { daysFrom, inYear } from '../../shared/calendar.ts'
import type { Carded, Entry } from '../../shared/entries.ts'
import { localTime, type Moment } from '../../shared/fields/date.ts'
import { isEmpty } from '../../shared/fields/rules.ts'
import { type FileInfo, shownAs } from '../../shared/files.ts'
import { type Channel, dueBy, type Grid, type Plan, type Release, takes, today } from '../../shared/sending.ts'
import type { EntryType, Field, Option } from '../../shared/types.ts'

/** Something an entry needs, or that comes next for it. The first is the most pressing. */
export type Next =
  | { is: 'needed'; field: Field }
  | { is: 'unwritten'; language: string }
  | { is: 'due' | 'planned'; channel: string; language: string; planned: Plan }
  | { is: 'date'; field: Field; day: string; days: number }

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
export type CardEntry = Carded & Partial<Pick<Entry, 'trashed' | 'translated'>>

export function cardOf(entry: CardEntry, type: EntryType, context: Context): Card {
  const shown = type.fields.filter(each => !each.hidden)
  const steps = stepsOf(entry, type)
  return {
    ...pictureOf(entry, type),
    summary: shown.filter(
      each => each.inList && !each.title && each.kind !== 'file' && !isEmpty(entry.values[each.key]),
    ),
    ...(steps ? { steps } : {}),
    next: entry.trashed ? [] : nextOf(entry, type, shown, context),
  }
}

/** Only the picture, for where the rest of the card is already said, such as a table. */
export function pictureOf(
  entry: Pick<CardEntry, 'values' | 'files' | 'extra'>,
  type: EntryType,
): Pick<Card, 'picture'> {
  const ids = [
    ...type.fields.filter(each => each.kind === 'file' && !each.hidden).map(each => entry.values[each.key]),
    ...entry.extra.filter(each => each.kind === 'file').map(each => each.value),
  ].flatMap(value => (Array.isArray(value) ? (value as string[]) : []))
  for (const id of ids) {
    const file = entry.files.find(each => each.id === id)
    if (file && shownAs(file.type) === 'picture') return { picture: file }
  }
  return {}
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
  const planned = (grid?.releases ?? [])
    .filter(each => grid!.channels.includes(each.channel) && each.going && each.planned && !each.hold && taken(each))
    .sort((a, b) => sooner(a.planned!, b.planned!))
  const isDue = dueBy(zone, now)
  const send = (is: 'due' | 'planned') => (each: Release) =>
    ({ is, channel: each.channel, language: each.language, planned: each.planned! }) as const

  return [
    ...needed,
    ...unwritten(type, planned, written).map(language => ({ is: 'unwritten', language }) as const),
    ...planned.filter(each => isDue(each.planned!)).map(send('due')),
    // The soonest is enough here. Where it goes shows the others.
    ...planned
      .filter(each => !isDue(each.planned!))
      .slice(0, 1)
      .map(send('planned')),
    ...datesOf(entry, type, today(here, now), here),
  ]
}

/** A day without a time is due from its start, so it comes before the times of that day. */
const sooner = (a: Plan, b: Plan) =>
  a.day.localeCompare(b.day) || Number(Boolean(a.at)) - Number(Boolean(b.at)) || (a.at ?? '').localeCompare(b.at ?? '')

/** The dates on the calendar that come within a month, soonest first. One that comes every year counts from its next. */
function datesOf(entry: CardEntry, type: EntryType, now: string, zone: string): Next[] {
  if (!type.calendar) return []
  return type.dates
    .flatMap(({ field: id, yearly }) => {
      const field = type.fields.find(each => each.id === id && !each.hidden)
      const value = field && entry.values[field.key]
      if (!field || isEmpty(value)) return []
      const on = typeof value === 'string' ? value : localTime((value as Moment).at, zone).slice(0, 10)
      const year = Number(now.slice(0, 4))
      const day = !yearly ? on : inYear(on, year) >= now ? inYear(on, year) : inYear(on, year + 1)
      const days = daysFrom(now, day)
      return days >= 0 && days <= daysAhead ? [{ is: 'date' as const, field, day, days }] : []
    })
    .sort((a, b) => a.days - b.days)
}
