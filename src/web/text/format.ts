// Dates and numbers, the way people write them where this browser is from.

import i18next from 'i18next'
import { isMoment, type Moment, theDay, type When } from '../../shared/fields/date.ts'

/** The browser's own variety of the language the interface is in, such as British English. */
export function locale() {
  const base = (code: string) => code.split('-')[0]
  return navigator.languages.find(each => base(each) === base(i18next.language)) ?? i18next.language
}

export const formatNumber = (value: number) =>
  new Intl.NumberFormat(locale(), { maximumFractionDigits: 20, useGrouping: 'min2' }).format(value)

/** Such as 2.4 MB. Counts in thousands, the way most computers show it. */
export function formatSize(bytes: number) {
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte']
  const step = Math.min(Math.floor(Math.log2(Math.max(bytes, 1)) / 10), 3)
  return new Intl.NumberFormat(locale(), {
    style: 'unit',
    unit: units[step],
    unitDisplay: step ? 'short' : 'long',
    maximumFractionDigits: step > 1 ? 1 : 0,
  }).format(bytes / 1024 ** step)
}

/** A plain day has no time zone, so it has to stay the same everywhere. */
export const formatDay = (day: string) =>
  new Intl.DateTimeFormat(locale(), { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`))

export const zoneName = (zone: string) => zone.split('/').at(-1)!.replaceAll('_', ' ')

/** A moment as the clocks in its own time zone show it. The zone is only named when it isn't the usual one. */
export function formatMoment({ at, zone }: Moment, usual: string) {
  const style = { dateStyle: 'medium', timeStyle: 'short', timeZone: zone } as const
  const text = new Intl.DateTimeFormat(locale(), style).format(new Date(at))
  return zone === usual ? text : `${text} (${zoneName(zone)})`
}

const shortly = (when: When, days: string[], year: string): Intl.DateTimeFormatOptions => ({
  month: 'short',
  day: 'numeric',
  ...(days.every(day => day.startsWith(year)) ? {} : { year: 'numeric' }),
  ...(isMoment(when) ? { hour: 'numeric', minute: '2-digit', timeZone: when.zone } : { timeZone: 'UTC' }),
})
const dateOf = (when: When) => new Date(isMoment(when) ? when.at : `${when}T00:00:00Z`)

/** A day, or a day and time by its own clock, in few letters, such as "Dec 26, 7:00 PM". The year only when it isn't this one. */
export const formatBrief = (when: When, year: string) =>
  new Intl.DateTimeFormat(locale(), shortly(when, [theDay(when)], year)).format(dateOf(when))

/** From one day or time to another, saying once what they share: "Dec 23 – 25", "Dec 26, 7:00 – 11:30 PM". Both are days, or times in one zone. */
export const formatSpan = (start: When, end: When, year: string) =>
  new Intl.DateTimeFormat(locale(), shortly(start, [theDay(start), theDay(end)], year)).formatRange(
    dateOf(start),
    dateOf(end),
  )

/** When something happened, as the clock of whoever is looking shows it. */
export const formatTime = (at: string) =>
  new Intl.DateTimeFormat(locale(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at))
/** When something in the log was so, which can be only a day. */
export const formatWhen = (at: string) => (at.includes('T') ? formatTime(at) : formatDay(at))
export const formatDate = (at: string) =>
  new Intl.DateTimeFormat(locale(), { dateStyle: 'medium' }).format(new Date(at))

/** Only the time of day, by the clock here or in a time zone. */
export const formatClock = (at: string, zone?: string) =>
  new Intl.DateTimeFormat(locale(), { timeStyle: 'short', ...(zone ? { timeZone: zone } : {}) }).format(new Date(at))

/** A day such as "18 Dec". */
export const formatShortDay = (day: string) =>
  new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    new Date(`${day}T00:00:00Z`),
  )

/** A day such as "Friday 18 December", with its year when it is wanted. */
export const formatLongDay = (day: string, withYear = false) =>
  new Intl.DateTimeFormat(locale(), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(withYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`))

/** Such as "Jo, Kim and Sam". */
export const formatList = (words: string[]) => new Intl.ListFormat(locale()).format(words)

/** A language by its code, such as "French" for "fr". A browser that doesn't know it gets the code. */
export function languageName(code: string) {
  try {
    return new Intl.DisplayNames(locale(), { type: 'language' }).of(code) ?? code
  } catch {
    return code
  }
}

/** A month such as 2026-12. */
export const formatMonth = (month: string) =>
  new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${month}-01T00:00:00Z`),
  )

/** How long ago something was, such as "5 minutes ago". After a week, only its day. */
export function formatAgo(at: string) {
  const minutes = Math.round((Date.now() - Date.parse(at)) / 60_000)
  const ago = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto', style: 'short' })
  if (minutes < 60) return minutes < 1 ? ago.format(0, 'second') : ago.format(-minutes, 'minute')
  if (minutes < 24 * 60) return ago.format(-Math.round(minutes / 60), 'hour')
  const days = Math.round(minutes / (24 * 60))
  return days <= 7 ? ago.format(-days, 'day') : formatDate(at)
}

/** Languages that write every noun with a capital, even inside a sentence. */
const capitalNouns = ['de', 'lb']

/**
 * A name in the middle of a sentence, such as "person" in "New person: Ada". A name that isn't one capital and then
 * small letters, such as "DVD" or "iPhone app", stays as it is, and so does any name in a language that wants it.
 */
export const inSentence = (name: string, language?: string) =>
  /^\p{Lu}\p{Ll}/u.test(name) && !capitalNouns.includes(language?.split('-')[0] ?? '')
    ? name[0]!.toLocaleLowerCase(language) + name.slice(1)
    : name
