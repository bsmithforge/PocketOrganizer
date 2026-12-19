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
/** Up to "most", when it is given, the first by day. */
export async function plansIn(db: Database, brand: string, types: string[], from: string, to: string, most?: number) {
  if (types.length === 0) return []
  return db
    .selectFrom('releases')
    .innerJoin('entries', 'entries.id', 'releases.entry_id')
    .innerJoin('versions as main', join =>
      join.onRef('main.entry_id', '=', 'entries.id').on('main.language', '=', mainLanguage),
    )
    .innerJoin('types', 'types.id', 'entries.type_id')
    .innerJoin('channels', 'channels.id', 'releases.channel_id')
    .select(['releases.entry_id as entry', 'entries.type_id as type', 'releases.language'])
    .select(['releases.channel_id as channel', 'releases.planned_on', 'releases.planned_at', 'releases.hold'])
    .select(sql<string>`coalesce(${sql.ref('main.values')} ->> types.title_field, '')`.as('title'))
    .where('releases.brand_id', '=', brand)
    .where('entries.type_id', 'in', types)
    .where('entries.trashed_at', 'is', null)
    .where('channels.removed_at', 'is', null)
    .where('releases.going', '=', 1)
    .where('releases.planned_on', '>=', from)
    .where('releases.planned_on', '<=', to)
    .$if(most !== undefined, query => query.orderBy('releases.planned_on').limit(most!))
    .execute()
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
    .innerJoin('types', 'types.id', 'entries.type_id')
    .innerJoin('channels', 'channels.id', 'sends.channel_id')
    .select(['sends.id', 'sends.entry_id as entry', 'entries.type_id as type', 'sends.language'])
    .select(['sends.channel_id as channel', 'sends.at'])
    .select(sql<string>`coalesce(${sql.ref('main.values')} ->> types.title_field, '')`.as('title'))
    .where('sends.brand_id', '=', brand)
    .where('entries.type_id', 'in', types)
    .where('entries.trashed_at', 'is', null)
    .where('channels.removed_at', 'is', null)
    .where('sends.at', '>=', from)
    .where('sends.at', '<', to)
    .execute()
}
