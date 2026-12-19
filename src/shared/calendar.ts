// What the calendar shows: the dates of entries, plans to send them, and what went out.

import { localTime, momentAt } from './fields/date.ts'

/** One of the dates of a type that the calendar shows. */
export interface CalendarDate {
  /** A field with a day, or with a day and time. */
  field: string
  /** A field of the same kind, where it ends. */
  end?: string
  /** A field with a short text that says where. */
  place?: string
  /** On the same day every year, such as a birthday. */
  yearly: boolean
}

/** How many dates of a type can be on the calendar. */
export const mostDates = 10

/** One request covers about two months at most, and stops after this many. */
export const mostDays = 62
export const mostItems = 1000

interface About {
  /** The entry's ID, type and name. */
  entry: string
  type: string
  title: string
}
/** A day such as 2026-12-15, or a moment such as 2026-12-15T13:00:00.000Z, which has a zone. */
export type DateItem = About & {
  kind: 'date'
  field: string
  start: string
  end?: string
  zone?: string
  place?: string
  yearly?: true
}
export type PlanItem = About & {
  kind: 'planned'
  channel: string
  language: string
  /** The day, in the place's time zone, and the moment when it has a time. */
  day: string
  at?: string
  due?: true
  hold?: true
}
export type SentItem = About & { kind: 'sent'; channel: string; language: string; at: string; send: string }
export type CalendarItem = DateItem | PlanItem | SentItem

export interface CalendarPage {
  items: CalendarItem[]
  /** When there was too much, the last day that is complete. */
  until?: string
}

/** What is planned to go out, due first, and how many more there are. */
export interface ToSend {
  items: PlanItem[]
  more: number
}

export const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
export const daysFrom = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

const isLeap = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
/** The same day in another year. 29 February is 28 February when there is none. */
export function inYear(day: string, year: number) {
  const md = day.slice(5)
  const yyyy = String(year).padStart(4, '0')
  return md === '02-29' && !isLeap(year) ? `${yyyy}-02-28` : `${yyyy}-${md}`
}

/** The months and days, such as "12-31", of the days from one to another, for finding what comes every year. */
export function monthDays(from: string, to: string) {
  const all = new Set<string>()
  for (let day = from; day <= to; day = addDays(day, 1)) {
    all.add(day.slice(5))
    if (day.endsWith('-02-28') && !isLeap(Number(day.slice(0, 4)))) all.add('02-29')
  }
  return [...all]
}

/**
 * When a date falls between two days, as starts and ends. One that comes every year can fall there more than once.
 * Moments are moved by whole years on their own clock, so that 9:00 in Paris stays 9:00 there.
 */
export function occurrences(
  { start, end, zone, yearly }: { start: string; end?: string | undefined; zone?: string | undefined; yearly: boolean },
  from: string,
  to: string,
): { start: string; end?: string }[] {
  const startDay = (each: string) => (zone ? localTime(each, zone).slice(0, 10) : each)
  const endDay = end ? startDay(end) : undefined
  const fits = (first: string, last = first) => first <= to && last >= from
  if (!yearly) return fits(startDay(start), endDay) ? [end ? { start, end } : { start }] : []
  const found: { start: string; end?: string }[] = []
  const first = Number(startDay(start).slice(0, 4))
  const length = endDay ? daysFrom(startDay(start), endDay) : 0
  // One that lasts longer than a year can have started several years before.
  const since = Number(from.slice(0, 4)) - 1 - Math.floor(length / 365)
  for (let year = Math.max(first, since); year <= Number(to.slice(0, 4)); year++) {
    const day = inYear(startDay(start), year)
    const moved = zone ? momentAt(`${day} ${localTime(start, zone).slice(11)}`, zone) : day
    const last = addDays(day, length)
    if (!fits(day, last)) continue
    if (!end) found.push({ start: moved })
    else if (!zone) found.push({ start: moved, end: last })
    else {
      const later = Date.parse(end) - Date.parse(start)
      found.push({ start: moved, end: new Date(Date.parse(moved) + later).toISOString() })
    }
  }
  return found
}
