import type { Field } from '../types.ts'
import type { Rules } from './rules.ts'

/** A moment, and the time zone it belongs to. An event in Paris keeps Paris time wherever it is read. */
export interface Moment {
  /** In UTC, such as 2026-12-15T14:00:00.000Z */
  at: string
  zone: string
}

export function isZone(zone: unknown): zone is string {
  try {
    return typeof zone === 'string' && Boolean(new Intl.DateTimeFormat('en', { timeZone: zone }))
  } catch {
    return false
  }
}

export const isDay = (text: string) => {
  const time = /^\d{4}-\d\d-\d\d$/.test(text) ? Date.parse(`${text}T00:00:00Z`) : Number.NaN
  // Without this, 31 February would quietly become 3 March.
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(text)
}

/** Making one of these takes longer than using it, and an export writes thousands of times. */
const clocks = new Map<string, Intl.DateTimeFormat>()
const clockIn = (zone: string) => {
  let clock = clocks.get(zone)
  if (!clock) {
    clock = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
    clocks.set(zone, clock)
  }
  return clock
}

/** Clock time in a zone, such as 2026-12-15 14:00 */
export function localTime(at: string, zone: string) {
  const parts = clockIn(zone).formatToParts(new Date(at))
  const part = (type: string) => parts.find(each => each.type === type)!.value
  const seconds = part('second') === '00' ? '' : `:${part('second')}`
  return `${part('year').padStart(4, '0')}-${part('month')}-${part('day')} ${part('hour')}:${part('minute')}${seconds}`
}

/** The moment when a clock in some zone shows this time. */
export function momentAt(local: string, zone: string): string {
  const wanted = Date.parse(`${local.replace(' ', 'T')}Z`)
  const shown = (time: number) => Date.parse(`${localTime(new Date(time).toISOString(), zone).replace(' ', 'T')}Z`)
  // The second step settles times close to a change of clocks.
  let time = wanted - (shown(wanted) - wanted)
  time -= shown(time) - wanted
  return new Date(time).toISOString()
}

/** Plain days are stored as written, so a birthday never moves. */
export const date: Rules<string> = {
  expected: 'a date, such as 2026-12-15',
  check: value => (typeof value === 'string' && isDay(value) ? value : undefined),
  toText: value => value,
  fromText: text => text.match(/^(\d{4}-\d\d-\d\d)(?:[T ]\d\d:\d\d.*)?$/)?.[1],
}

/** A date and time, or a day alone, which means the whole day. A day has no time zone, as a plain date hasn't. */
export type When = Moment | string

export const isMoment = (value: unknown): value is Moment =>
  typeof value === 'object' && value !== null && 'at' in value

/** A day alone, or a day and time. */
export const isWhen = (value: unknown): value is When => isMoment(value) || (typeof value === 'string' && isDay(value))

/** The day of a date and time, by the clock of its own time zone. */
export const theDay = (value: When) => (isMoment(value) ? localTime(value.at, value.zone).slice(0, 10) : value)

/** Whether an end comes before its start. A day alone ends with that day, so it only counts by days. */
export function endsBefore(start: When, end: When) {
  return isMoment(start) && isMoment(end) ? Date.parse(end.at) < Date.parse(start.at) : theDay(end) < theDay(start)
}

export const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
export const daysFrom = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

/**
 * Where an end goes when its start moves, so that it lasts as long as before, as calendars do. Times move by the
 * time in between, and anything with a day alone by whole days. Adding or taking away a time moves nothing.
 */
export function moveEnd(was: When, now: When, end: When): When {
  if (isMoment(was) && isMoment(now) && isMoment(end))
    return { at: new Date(Date.parse(end.at) + Date.parse(now.at) - Date.parse(was.at)).toISOString(), zone: end.zone }
  const days = daysFrom(theDay(was), theDay(now))
  if (!days) return end
  if (!isMoment(end)) return addDays(end, days)
  return {
    at: momentAt(`${addDays(theDay(end), days)} ${localTime(end.at, end.zone).slice(11)}`, end.zone),
    zone: end.zone,
  }
}

export const dateTime: Rules<When> = {
  expected: 'a date, such as 2026-12-15, or a date and time with its offset, such as 2026-12-15T14:00:00+01:00',
  check: (value, _, zone) => {
    if (typeof value === 'string' && isDay(value)) return value
    const moment = typeof value === 'string' ? { at: value, zone } : (value as Partial<Moment>)
    if (typeof moment.at !== 'string' || !isZone(moment.zone)) return undefined
    const isExact = /^(\d{4}-\d\d-\d\d)T\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.exec(moment.at)
    const time = isExact && isDay(isExact[1]!) ? Date.parse(moment.at) : Number.NaN
    return Number.isNaN(time) ? undefined : { at: new Date(time).toISOString(), zone: moment.zone }
  },
  // The day and the month it belongs to are those of its own time zone, as everyone sees it. A day alone comes
  // before the times of that day.
  sort: value => (isMoment(value) ? localTime(value.at, value.zone) : value),
  toText: (value, _, usual) =>
    isMoment(value) ? localTime(value.at, value.zone) + (value.zone === usual ? '' : ` ${value.zone}`) : value,
  fromText: (text, _, usual) => {
    const found = /^(\d{4}-\d\d-\d\d)(?:[T ](\d\d:\d\d(?::\d\d)?)(?:\.\d+)?)?(Z|[+-]\d\d:\d\d)?(?: ([\w/+-]+))?$/.exec(
      text,
    )
    if (!found) return undefined
    const [, day, time, offset, zone = usual] = found
    if (!isDay(day!)) return undefined
    if (!time) return day
    if (!/^([01]\d|2[0-3]):[0-5]\d/.test(time) || !isZone(zone)) return undefined
    return offset ? { at: `${day}T${time}${offset}`, zone } : { at: momentAt(`${day} ${time}`, zone), zone }
  },
}

/** A moment alone, such as when something was sent, which can't be a day alone. */
export function checkMoment(value: unknown, zone: string): Moment | undefined {
  const found = typeof value === 'string' && isDay(value) ? undefined : dateTime.check(value, {} as Field, zone)
  return isMoment(found) ? found : undefined
}
