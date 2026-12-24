// The calendar: which dates of a type are on it, and what falls on a range of days.

import {
  addDays,
  type CalendarDate,
  type CalendarItem,
  type CalendarPage,
  daysFrom,
  mostDays,
  mostItems,
  occurrences,
  type PlanItem,
  type ToSend,
} from '../../shared/calendar.ts'
import { type Problem, Refused } from '../../shared/errors.ts'
import { isDay, isMoment, theDay, type When } from '../../shared/fields/date.ts'
import { dueBy, takes } from '../../shared/sending.ts'
import { levelFor, type Person } from '../access.ts'
import { allPlanned, datesIn, plansIn, sendsIn, titlesIn } from '../data/calendar.ts'
import { listChannels } from '../data/sending.ts'
import { listTypes, type StoredField, type StoredType } from '../data/types.ts'
import type { Tools } from '../tools.ts'
import type { FieldInput } from './field-check.ts'
import { codeOf, keyOf, rowsOf } from './sending.ts'

export interface DateInput {
  field: string
  end?: string | null | undefined
  place?: string | null | undefined
  yearly?: boolean | undefined
}

const isDate = (field: StoredField | undefined, removedToo: boolean): field is StoredField =>
  field !== undefined && (removedToo || !field.hidden) && (field.kind === 'date' || field.kind === 'date_time')
const isPlace = (field: StoredField | undefined, removedToo: boolean) =>
  field !== undefined && (removedToo || !field.hidden) && field.kind === 'text'

/**
 * A date as its fields are now: without an end or a place that no longer fits, and not at all when its own field
 * doesn't. On the calendar, a removed field doesn't fit. With its type it does, so that it comes back with the field.
 */
export function fitted(
  { field, end, place, yearly }: CalendarDate,
  fields: StoredField[],
  removedToo = false,
): CalendarDate | undefined {
  const start = fields.find(each => each.id === field)
  if (!isDate(start, removedToo)) return
  const last = end ? fields.find(each => each.id === end) : undefined
  const where = place ? fields.find(each => each.id === place) : undefined
  return {
    field,
    ...(isDate(last, removedToo) && last.kind === start.kind && end !== field ? { end } : {}),
    ...(isPlace(where, removedToo) ? { place } : {}),
    yearly,
  }
}

/**
 * The dates of a type that go on the calendar. Each names its fields by ID, key or name, because the fields of a new
 * type don't have an ID yet. Without any, those it had stay, apart from those whose fields are gone or changed kind.
 */
export function checkDates(
  given: DateInput[] | undefined,
  inputs: FieldInput[] | undefined,
  fields: StoredField[],
  had: CalendarDate[] = [],
): { dates: CalendarDate[]; problems: Problem[] } {
  if (given === undefined) return { dates: had.flatMap(each => fitted(each, fields, true) ?? []), problems: [] }
  const problems: Problem[] = []
  const find = (ref: string) => {
    const i = fields.findIndex(each => each.id === ref || each.key === ref)
    const at = i >= 0 ? i : (inputs ?? []).findIndex(each => each.name.trim() === ref.trim())
    return fields[at]
  }
  const dates = given.map(({ field, end, place, yearly }, i): CalendarDate => {
    const wrong = (part: string, message: string) =>
      problems.push({ code: 'invalid_value', field: `dates.${i}${part}`, message })
    const start = find(field)
    const last = end ? find(end) : undefined
    const where = place ? find(place) : undefined
    if (!isDate(start, true)) wrong('.field', 'There is no such field with a date.')
    else if (given.findIndex(each => find(each.field) === start) < i) wrong('.field', 'This date is there twice.')
    if (end && (!isDate(last, true) || last.kind !== start?.kind || last === start))
      wrong('.end', 'Where it ends has to be another field of the same kind.')
    if (place && !isPlace(where, true)) wrong('.place', 'Where it is has to be a field of short text.')
    return {
      field: start?.id ?? field,
      ...(last ? { end: last.id } : {}),
      ...(where ? { place: where.id } : {}),
      yearly: yearly ?? false,
    }
  })
  return { dates, problems }
}

/**
 * What falls on the days from one to another: the dates of types on the calendar, and what is planned and was sent
 * for types that send. Only what this person can see. Times come with two days to spare at each end, because the
 * day they fall on depends on the clock of whoever reads them, which can be 26 hours from another.
 */
export async function calendarOf({ db }: Tools, person: Person, from: string, to: string): Promise<CalendarPage> {
  if (!isDay(from) || !isDay(to) || to < from || daysFrom(from, to) >= mostDays)
    throw new Refused({
      code: 'invalid_value',
      field: 'to',
      message: `A calendar shows up to ${mostDays} days at once.`,
    })
  const brand = person.brand.id
  const types = (await listTypes(db, brand)).filter(each => levelFor(person, each.id) !== 'none')
  const items: CalendarItem[] = []

  const rules = types
    .filter(type => type.calendar)
    .flatMap(type =>
      type.dates
        .flatMap(each => fitted(each, type.fields) ?? [])
        .map(each => ({
          type: type.id,
          field: each.field,
          end: each.end ?? null,
          place: each.place ?? null,
          yearly: each.yearly,
          // Those that can have a time are looked for on more days, because the day of a time depends on who reads it.
          moment: type.fields.find(field => field.id === each.field)!.kind === 'date_time',
        })),
    )
  for (const found of await datesIn(db, brand, rules, from, to)) {
    const rule = rules.find(each => each.type === found.type && each.field === found.field)!
    const [start, end, zone] = timesOf(found.start as When, found.end as When | null)
    const [first, last] = zone ? [addDays(from, -2), addDays(to, 2)] : [from, to]
    for (const each of occurrences({ start, end, zone, yearly: rule.yearly }, first, last))
      items.push({
        kind: 'date',
        entry: found.entry,
        type: found.type,
        title: found.title,
        field: found.field,
        ...each,
        ...(zone ? { zone } : {}),
        ...(found.place ? { place: found.place } : {}),
        ...(rule.yearly ? { yearly: true as const } : {}),
      })
  }

  const cells = await cellsOf(db, person, types)
  for (const plan of await plansIn(db, brand, cells.sending, addDays(from, -2), addDays(to, 2))) {
    const item = cells.planned(plan)
    if (item && (item.at || (item.day >= from && item.day <= to))) items.push(item)
  }
  const [after, before] = [`${addDays(from, -1)}T00:00:00.000Z`, `${addDays(to, 2)}T00:00:00.000Z`]
  for (const sent of await sendsIn(db, brand, cells.sending, after, before)) {
    const language = cells.shown(sent)
    if (language)
      items.push({
        kind: 'sent',
        entry: sent.entry,
        type: sent.type,
        title: sent.title,
        channel: sent.channel,
        language,
        at: sent.at,
        send: sent.id,
      })
  }
  return cut(items.toSorted((a, b) => whenOf(a).localeCompare(whenOf(b)) || a.title.localeCompare(b.title)))
}

/**
 * What is planned to go out and hasn't yet, for the types this person can see: what is due first, then the rest by
 * when it is planned.
 */
export async function toSendOf({ db }: Tools, person: Person, limit: number): Promise<ToSend> {
  const types = (await listTypes(db, person.brand.id)).filter(each => levelFor(person, each.id) !== 'none')
  const cells = await cellsOf(db, person, types)
  // All of them, since some are left out below and the others are counted. Only those that are shown need a name.
  const items = (await allPlanned(db, person.brand.id, cells.sending))
    .flatMap(each => cells.planned(each) ?? [])
    .toSorted(
      (a, b) => Number(!a.due) - Number(!b.due) || whenOf(a).localeCompare(whenOf(b)) || a.entry.localeCompare(b.entry),
    )
  const shown = items.slice(0, limit)
  const typeOf = new Map(types.map(each => [each.id, each]))
  const keyIn = (item: PlanItem) => keyOf(typeOf.get(item.type)!, item.language)
  const titleOf = await titlesIn(
    db,
    person.brand.id,
    shown.map(each => ({ entry: each.entry, language: keyIn(each) })),
  )
  return {
    items: shown.map(each => ({ ...each, title: titleOf(each.entry, keyIn(each)) })),
    more: Math.max(items.length - limit, 0),
  }
}

type Planned = Awaited<ReturnType<typeof allPlanned>>[number]

/** The cells of entries that the grid of each shows, for the types that send. */
async function cellsOf(db: Tools['db'], person: Person, types: StoredType[]) {
  const byId = new Map(types.map(each => [each.id, each]))
  const sending = types.filter(each => each.sending).map(each => each.id)
  const channels = new Map((sending.length ? await listChannels(db, person.brand.id) : []).map(each => [each.id, each]))
  const rows = new Map(types.map(each => [each.id, rowsOf(person, each)]))
  const isDue = dueBy(person.brand.timeZone)
  /** The code of the cell's language, if its grid shows it. */
  const shown = ({ type, language, channel }: { type: string; language: string; channel: string }) => {
    const code = codeOf(byId.get(type)!, language)
    const where = channels.get(channel)
    return rows.get(type)!.includes(code) && where !== undefined && takes(where, code) ? code : undefined
  }
  const planned = (plan: Planned & { title?: string }): PlanItem | undefined => {
    const language = shown(plan)
    if (!language) return
    const when = { day: plan.planned_on!, ...(plan.planned_at ? { at: plan.planned_at } : {}) }
    return {
      kind: 'planned',
      entry: plan.entry,
      type: plan.type,
      title: plan.title ?? '',
      channel: plan.channel,
      language,
      ...when,
      ...(plan.hold ? { hold: true as const } : isDue(when) ? { due: true as const } : {}),
    }
  }
  return { sending, shown, planned }
}

/**
 * A start and an end as moments with their zone, or as days. A day alone is the whole day, so when either has no time,
 * both count in days, each by the clock of its own zone.
 */
function timesOf(start: When, end: When | null): [string, string | undefined, string | undefined] {
  if (isMoment(start) && (end === null || isMoment(end))) return [start.at, end?.at, start.zone]
  return [theDay(start), end === null ? undefined : theDay(end), undefined]
}

const whenOf = (item: CalendarItem) =>
  item.kind === 'date' ? item.start : item.kind === 'planned' ? (item.at ?? item.day) : item.at

/** Past the most there can be, only whole days are given, and it says up to which one. */
function cut(items: CalendarItem[]): CalendarPage {
  if (items.length <= mostItems) return { items }
  const until = addDays(whenOf(items[mostItems]!).slice(0, 10), -1)
  return { items: items.filter(each => whenOf(each).slice(0, 10) <= until), until }
}
