// Finds the entries of a list, whatever it is filtered, sorted and grouped by.

import { type SqlBool, sql } from 'kysely'
import { plain } from '../../shared/keys.ts'
import type { GroupValue } from '../../shared/views.ts'
import { isPostgres } from './column-types.ts'
import type { Database } from './database.ts'
import {
  type Around,
  type Asked,
  addMonths,
  type Column,
  listOf,
  type Piece,
  pieces,
  type Step,
  words,
} from './find-parts.ts'
import { mainLanguage } from './languages.ts'
import type { StoredType } from './types.ts'

export type { Around, Asked, Column } from './find-parts.ts'

export interface Found {
  rows: { id: string; group: GroupValue }[]
  /** Where the next page goes on, or null at the end. */
  next: Place | null
}
/** The values of each step, and the ID of an entry. */
export type Place = (string | number)[]

/** Whether a place belongs to an order. It comes back from outside, so it could be anything. */
const fitsIn = (steps: Step[], place: Place) =>
  place.length === steps.length + 1 &&
  place.every((each, i) => typeof each === (steps[i]?.text || i === steps.length ? 'string' : 'number'))

/** Everything after some place, in an order with several steps. */
const isAfter = (steps: Step[], place: Place): Piece<SqlBool> =>
  steps.reduceRight<Piece<SqlBool>>(
    (rest, { down }, i) => {
      const step = sql.ref(`found.step${i}`)
      const beyond = down ? sql<SqlBool>`${step} < ${place[i]}` : sql<SqlBool>`${step} > ${place[i]}`
      return sql`(${beyond} or (${step} = ${place[i]} and ${rest}))`
    },
    sql`found.id < ${place.at(-1)}`,
  )

async function page(
  db: Database,
  { steps, from, group }: { steps: Step[]; from: Piece; group?: Piece | undefined },
  { after, limit }: { after: Place | null; limit: number },
) {
  const columns = steps.map(({ by }, i) => sql`, ${by} as ${sql.ref(`step${i}`)}`)
  const order = steps.map(({ down }, i) => sql`${sql.ref(`found.step${i}`)} ${down ? sql`desc` : sql`asc`}, `)
  const all = sql`select entries.id as id, ${group ?? sql`null`} as "group" ${sql.join(columns, sql``)} ${from}`
  // Also counts what is on other pages: in the same group, or altogether.
  const same = group ? sql`partition by every."group"` : sql``
  const counted = sql`select every.*, count(*) over (${same}) as size from (${all}) as every`
  type Row = { id: string; group: GroupValue; size?: number | string } & Record<`step${number}`, string | number>
  const { rows } = await sql<Row>`
    select * from (${group || !after ? counted : all}) as found
    ${after ? sql`where ${isAfter(steps, after)}` : sql``}
    order by ${sql.join(order, sql``)} found.id desc limit ${sql.lit(limit + 1)}`.execute(db)
  const last = rows[limit - 1]
  const next = rows.length > limit && last ? [...steps.map((_, i) => last[`step${i}`]!), last.id] : null
  const shown = rows.slice(0, limit)
  const groups = new Map(group ? shown.map(each => [each.group, Number(each.size)]) : [])
  return { rows: shown.map(({ id, group }) => ({ id, group })), groups, next, total: Number(shown[0]?.size ?? 0) }
}

const wantedBy = (
  { fits, says }: ReturnType<typeof pieces>,
  { match, conditions, text }: Pick<Asked, 'match' | 'conditions' | 'text'>,
  type: StoredType,
) => {
  const each = conditions.map(condition => sql<SqlBool>`(${fits(condition)})`)
  return [
    ...(each.length ? [sql<SqlBool>`(${sql.join(each, match === 'all' ? sql` and ` : sql` or `)})`] : []),
    ...says(text, [type]),
  ]
}

/** The months that the entries of a type can fall into, in order. */
async function monthsOf(
  db: Database,
  { moment, from }: ReturnType<typeof pieces>,
  { type, trashed }: { type: string; trashed: boolean },
  column: Column,
): Promise<string[]> {
  const at = moment(column)
  const { rows } = await sql<{ month: string | null }>`
    select distinct substr(${at}, 1, 7) as month ${from([type], trashed, [])}`.execute(db)
  // These are months in UTC. Where the brand is, it may already be the next one, or still the last.
  const near = rows.flatMap(({ month }) => (month ? [-1, 0, 1].map(each => addMonths(month, each)) : []))
  return [...new Set(near)].sort()
}

/** One page of a list, and how many entries there are in each of its groups. Nothing if the place isn't one of this list. */
export async function findEntries(
  db: Database,
  around: Around,
  type: StoredType,
  asked: Asked,
  { after, limit }: { after: Place | null; limit: number },
): Promise<(Found & { groups: { value: GroupValue; entries: number }[]; total: number | undefined }) | undefined> {
  const make = pieces(db, around)
  const wanted = wantedBy(make, asked, type)
  const first = make.lasts.length
  const { group } = asked
  const byMonth = group?.column.kind === 'moment' || group?.column.kind === 'last'
  const here = { type: type.id, trashed: asked.trashed }
  const months = byMonth ? await monthsOf(db, make, here, group.column) : []
  const grouping = group && make.groupBy(type.id, group, months)
  const steps = [...(grouping?.steps ?? []), ...asked.sort.flatMap((each, i) => make.sortBy(each, i))]
  if (after && !fitsIn(steps, after)) return undefined

  const links = asked.sort.flatMap(({ column }, i) => (column.kind === 'link' ? [make.joinFirst(column, i)] : []))
  const joins = [...(grouping ? [grouping.join] : []), ...links]
  const from = make.from([type.id], asked.trashed, wanted, joins.length ? { join: sql.join(joins, sql` `) } : {})
  const found = await page(db, { steps, from, group: grouping?.value }, { after, limit })
  const isToggle = group?.column.kind === 'toggle'
  const read = (value: GroupValue) => (isToggle ? value === 1 : value)

  return {
    next: found.next,
    rows: found.rows.map(each => ({ ...each, group: read(each.group) })),
    groups: [...found.groups].map(([value, entries]) => ({ value: read(value), entries })),
    // An entry can be in several groups, but counts once.
    total: after
      ? undefined
      : group
        ? await countFound(db, make.from([type.id], asked.trashed, wanted, { first }))
        : found.total,
  }
}

export interface FoundLane {
  value: string | null
  rows: string[]
  entries: number
  next: Place | null
}

/**
 * The first entries of every lane of a board, and how many each lane holds, all in one go. Or, with a lane, the
 * page of it after some place. They are in the order of the sort, or else in the order people put them in. A value that isn't one of the options, such as one that was removed, is in none.
 * Nothing if the place isn't one of this lane.
 */
export async function findLanes(
  db: Database,
  around: Around,
  type: StoredType,
  asked: Omit<Asked, 'group'>,
  { column, options }: { column: Column; options: string[] },
  { lane, after, limit }: { lane?: string | null | undefined; after: Place | null; limit: number },
): Promise<FoundLane[] | undefined> {
  const make = pieces(db, around)
  const wanted = wantedBy(make, asked, type)
  // Without a sort of its own, a board is in the order people put its entries in. See order.ts.
  const arranged: Step = { by: make.exact(sql`coalesce(entries.place, entries.id)`), down: true, text: true }
  const steps = asked.sort.length ? asked.sort.flatMap((each, i) => make.sortBy(each, i)) : [arranged]
  if (after && !fitsIn(steps, after)) return undefined
  const { text } = make.inside(column)
  const value: Piece<string | null> = options.length
    ? sql`case when ${text} in (${listOf(options)}) then ${text} end`
    : sql`cast(null as text)`
  const links = asked.sort.flatMap(({ column }, i) => (column.kind === 'link' ? [make.joinFirst(column, i)] : []))
  const join = links.length ? { join: sql.join(links, sql` `) } : {}

  if (lane !== undefined) {
    const only = lane === null ? sql<SqlBool>`${value} is null` : sql<SqlBool>`${value} = ${lane}`
    const from = make.from([type.id], asked.trashed, [...wanted, only], join)
    const found = await page(db, { steps, from, group: value }, { after, limit })
    return [{ value: lane, rows: found.rows.map(each => each.id), entries: found.total, next: found.next }]
  }

  const from = make.from([type.id], asked.trashed, wanted, join)
  const columns = steps.map(({ by }, i) => sql`, ${by} as ${sql.ref(`step${i}`)}`)
  const order = steps.map(({ down }, i) => sql`${sql.ref(`every.step${i}`)} ${down ? sql`desc` : sql`asc`}, `)
  type Row = { id: string; lane: string | null; place: number | string; size: number | string } & Record<
    `step${number}`,
    string | number
  >
  // One more than fits shows whether a lane goes on.
  const { rows } = await sql<Row>`
    select * from (
      select every.*, count(*) over (partition by every.lane) as size,
        row_number() over (partition by every.lane order by ${sql.join(order, sql``)} every.id desc) as place
      from (select entries.id as id, ${value} as lane ${sql.join(columns, sql``)} ${from}) as every
    ) as found where found.place <= ${sql.lit(limit + 1)}
    order by found.place`.execute(db)
  return [null, ...options].map(each => {
    const all = rows.filter(row => row.lane === each)
    const last = all[limit - 1]
    return {
      value: each,
      rows: all.slice(0, limit).map(row => row.id),
      entries: Number(all[0]?.size ?? 0),
      next: all.length > limit && last ? [...steps.map((_, i) => last[`step${i}`]!), last.id] : null,
    }
  })
}

async function countFound(db: Database, from: Piece) {
  const { rows } = await sql<{ count: number | string }>`select count(*) as count ${from}`.execute(db)
  return Number(rows[0]!.count)
}

/** Entries of several types that say something. Those that are called that come first. */
export async function findWords(
  db: Database,
  around: Around,
  types: StoredType[],
  text: string,
  at: { after: Place | null; limit: number },
): Promise<Found | undefined> {
  if (!types.length || !words(text).length) return { rows: [], next: null }
  const { says, from, has } = pieces(db, around)
  const title = sql`(select coalesce(main.sort ->> types.title_field, '') from types where types.id = entries.type_id)`
  const named = words(text).map(word => has(title, word))
  const steps = [{ by: sql`case when ${sql.join(named, sql` and `)} then 0 else 1 end`, down: false }]
  if (at.after && !fitsIn(steps, at.after)) return undefined
  return page(
    db,
    {
      steps,
      from: from(
        types.map(each => each.id),
        false,
        says(text, types),
      ),
    },
    at,
  )
}

/** Where other languages than the first of some entries have any of some words: in which language, and which field. */
export async function otherWords(
  db: Database,
  ids: string[],
  words: string[],
): Promise<{ entry: string; language: string; field: string }[]> {
  if (!ids.length || !words.length) return []
  const like = (word: string) => `%${word.replace(/[\\%_]/g, '\\$&')}%`
  return db
    .selectFrom('words')
    .select(['entry_id as entry', 'language', 'field_id as field'])
    .where('entry_id', 'in', ids)
    .where('language', '<>', mainLanguage)
    .where(({ or, eb }) => or(words.map(each => eb(sql.ref('words.text'), 'like', sql`${like(each)} escape '\\'`))))
    .execute()
}

/** The different values that a field has, the most common first. For choosing one of them. */
export async function findValues(
  db: Database,
  around: Around,
  type: string,
  column: Column,
  { text, limit }: { text: string; limit: number },
): Promise<{ value: string; entries: number }[]> {
  const { from, inside, fact, each, exact } = pieces(db, around)
  const several = column.kind === 'tags'
  const join = several
    ? sql`cross join ${isPostgres(db) ? sql`lateral` : sql``} ${each(inside(column).json)} as part`
    : sql``
  const value = several ? sql.ref('part.value') : fact(column)
  const { rows } = await sql<{ value: string; entries: number | string }>`
    select found.value as value, count(*) as entries from (select ${value} as value ${from([type], false, [], { join })}) as found
    group by found.value order by count(*) desc, ${exact(sql`found.value`)}`.execute(db)
  return rows
    .filter(each => words(text).every(word => plain(each.value).includes(word)))
    .slice(0, limit)
    .map(each => ({ value: each.value, entries: Number(each.entries) }))
}
