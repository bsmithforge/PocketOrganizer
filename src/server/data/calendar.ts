// The dates that fall between two days, for every type at once. They are read from the values of entries.

import { type RawBuilder, type SqlBool, sql } from 'kysely'
import { addDays, monthDays } from '../../shared/calendar.ts'
import { isPostgres } from './column-types.ts'
import type { Database } from './database.ts'
import { mainLanguage } from './languages.ts'

/** One date of a type that is on the calendar. */
export interface DateRule {
  type: string
  field: string
  end: string | null
  place: string | null
  yearly: boolean
  /** Whether it has a time. */
  moment: boolean
}

export interface FoundDate {
  entry: string
  type: string
  field: string
  title: string
  /** As stored. */
  start: unknown
  end: unknown
  place: string | null
}

/**
 * Whatever might fall between two days, in the order of the rules. Times can be a day off on someone else's
 * clock, so for them it looks two days further each way. occurrences() says exactly when each falls.
 */
export async function datesIn(db: Database, brand: string, rules: DateRule[], from: string, to: string) {
  if (rules.length === 0) return []
  // Days have to be compared letter by letter.
  const exact = (text: RawBuilder<string>) => (isPostgres(db) ? sql<string>`(${text}) collate "C"` : text)
  // Quoted, because "values" means something else to SQLite.
  const [shared, own] = [sql.ref('entries.values'), sql.ref('main.values')]
  const branches = rules.map((rule, i) => {
    const [first, last] = rule.moment ? [addDays(from, -2), addDays(to, 2)] : [from, to]
    // A time is compared as its own clock has it, which is how it is sorted.
    const column = rule.moment ? 'sort' : 'values'
    const text = (field: string) =>
      sql<string>`coalesce(${sql.ref(`entries.${column}`)} ->> cast(${field} as text), ${sql.ref(`main.${column}`)} ->> cast(${field} as text))`
    const json = (field: string) =>
      sql<string>`coalesce(cast(${shared} -> cast(${field} as text) as text), cast(${own} -> cast(${field} as text) as text))`
    const start = text(rule.field)
    const end = rule.end ? sql<string>`coalesce(${text(rule.end)}, ${start})` : start
    const day = (each: RawBuilder<string>) => exact(sql<string>`substr(${each}, 1, 10)`)
    const md = (each: RawBuilder<string>) => exact(sql<string>`substr(${each}, 6, 5)`)
    const year = (each: RawBuilder<string>) => sql<number>`cast(substr(${each}, 1, 4) as integer)`
    const inDays = sql<SqlBool>`${md(start)} in (${sql.join(monthDays(first, last))})`
    const fits = !rule.yearly
      ? sql<SqlBool>`${day(start)} <= ${last} and ${day(end)} >= ${first}`
      : !rule.end
        ? inDays
        : // Started before the first day and still going then: within a year, or across its end, or a year or longer.
          sql<SqlBool>`(${inDays}
            or (${md(start)} <= ${md(end)} and ${md(start)} <= ${first.slice(5)} and ${md(end)} >= ${first.slice(5)})
            or (${md(start)} > ${md(end)} and (${md(start)} <= ${first.slice(5)} or ${md(end)} >= ${first.slice(5)}))
            or ${year(end)} - ${year(start)} >= 2
            or (${year(end)} - ${year(start)} = 1 and ${md(end)} >= ${md(start)}))`
    return db
      .selectFrom('entries')
      .innerJoin('versions as main', join =>
        join.onRef('main.entry_id', '=', 'entries.id').on('main.language', '=', mainLanguage),
      )
      .innerJoin('types', 'types.id', 'entries.type_id')
      .select(['entries.id as entry', 'entries.type_id as type'])
      .select(sql<number>`${sql.lit(i)}`.as('rule'))
      .select(sql<string>`coalesce(${own} ->> types.title_field, '')`.as('title'))
      .select(json(rule.field).as('start'))
      .select((rule.end ? json(rule.end) : sql<string | null>`null`).as('end'))
      .select(
        (rule.place
          ? sql<
              string | null
            >`coalesce(${shared} ->> cast(${rule.place} as text), ${own} ->> cast(${rule.place} as text))`
          : sql<string | null>`null`
        ).as('place'),
      )
      .where('entries.brand_id', '=', brand)
      .where('entries.type_id', '=', rule.type)
      .where('entries.trashed_at', 'is', null)
      .where(sql<SqlBool>`${start} is not null`)
      .where(fits)
  })
  const rows = await branches
    .slice(1)
    .reduce((all, each) => all.unionAll(each), branches[0]!)
    .execute()
  return rows.map(
    (row): FoundDate => ({
      entry: row.entry,
      type: row.type,
      field: rules[Number(row.rule)]!.field,
      title: row.title,
      start: JSON.parse(row.start),
      end: row.end === null ? null : JSON.parse(row.end),
      place: row.place,
    }),
  )
}

/** What is planned on these days, in the place's time zone, and not on hold or not. Removed channels are left out. */
/** What is planned on channels that weren't removed, for entries that aren't in the trash. */
const plannedCells = (db: Database, brand: string, types: string[], from: string, to: string) =>
  db
    .selectFrom('releases')
    .innerJoin('entries', 'entries.id', 'releases.entry_id')
    .innerJoin('channels', 'channels.id', 'releases.channel_id')
    .select(['releases.entry_id as entry', 'entries.type_id as type', 'releases.language'])
    .select(['releases.channel_id as channel', 'releases.planned_on', 'releases.planned_at', 'releases.hold'])
    .where('releases.brand_id', '=', brand)
    .where('entries.type_id', 'in', types)
    .where('entries.trashed_at', 'is', null)
    .where('channels.removed_at', 'is', null)
    .where('releases.going', '=', 1)
    .where('releases.planned_on', '>=', from)
    .where('releases.planned_on', '<=', to)

/** An entry's name in the language of what is planned or sent, when it has one there, and otherwise in the first. */
const titleThere = sql<string>`coalesce(nullif(${sql.ref('own.values')} ->> types.title_field, ''), ${sql.ref('main.values')} ->> types.title_field, '')`

export async function plansIn(db: Database, brand: string, types: string[], from: string, to: string) {
  if (types.length === 0) return []
  return plannedCells(db, brand, types, from, to)
    .innerJoin('versions as main', join =>
      join.onRef('main.entry_id', '=', 'entries.id').on('main.language', '=', mainLanguage),
    )
    .leftJoin('versions as own', join =>
      join.onRef('own.entry_id', '=', 'entries.id').onRef('own.language', '=', 'releases.language'),
    )
    .innerJoin('types', 'types.id', 'entries.type_id')
    .select(titleThere.as('title'))
    .execute()
}

/** Everything planned, without the names of the entries, which only a few of them need. */
export async function allPlanned(db: Database, brand: string, types: string[]) {
  if (types.length === 0) return []
  return plannedCells(db, brand, types, '0000-01-01', '9999-12-31').execute()
}

/** The names of some entries in some languages: in that language when they have one there, and otherwise in the first. */
export async function titlesIn(db: Database, brand: string, wanted: { entry: string; language: string }[]) {
  const named = new Map<string, string>()
  const titleOf = (entry: string, language: string) =>
    named.get(`${entry} ${language}`) || named.get(`${entry} ${mainLanguage}`) || ''
  if (wanted.length === 0) return titleOf
  const rows = await db
    .selectFrom('versions')
    .innerJoin('entries', 'entries.id', 'versions.entry_id')
    .innerJoin('types', 'types.id', 'entries.type_id')
    .select(['entries.id', 'versions.language'])
    .select(sql<string>`coalesce(${sql.ref('versions.values')} ->> types.title_field, '')`.as('title'))
    .where('entries.brand_id', '=', brand)
    .where('entries.id', 'in', [...new Set(wanted.map(each => each.entry))])
    .where('versions.language', 'in', [...new Set([mainLanguage, ...wanted.map(each => each.language)])])
    .execute()
  for (const row of rows) named.set(`${row.id} ${row.language}`, row.title)
  return titleOf
}

/** Everything that went out between two moments. Removed channels are left out. */
export async function sendsIn(db: Database, brand: string, types: string[], from: string, to: string) {
  if (types.length === 0) return []
  return db
    .selectFrom('sends')
    .innerJoin('entries', 'entries.id', 'sends.entry_id')
    .innerJoin('versions as main', join =>
      join.onRef('main.entry_id', '=', 'entries.id').on('main.language', '=', mainLanguage),
    )
    .leftJoin('versions as own', join =>
      join.onRef('own.entry_id', '=', 'entries.id').onRef('own.language', '=', 'sends.language'),
    )
    .innerJoin('types', 'types.id', 'entries.type_id')
    .innerJoin('channels', 'channels.id', 'sends.channel_id')
    .select(['sends.id', 'sends.entry_id as entry', 'entries.type_id as type', 'sends.language'])
    .select(['sends.channel_id as channel', 'sends.at'])
    .select(titleThere.as('title'))
    .where('sends.brand_id', '=', brand)
    .where('entries.type_id', 'in', types)
    .where('entries.trashed_at', 'is', null)
    .where('channels.removed_at', 'is', null)
    .where('sends.at', '>=', from)
    .where('sends.at', '<', to)
    .execute()
}
