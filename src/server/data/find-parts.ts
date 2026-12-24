// The pieces that every question about entries is put together from.
// Both databases have to give exactly the same answer, so text is always compared by its characters.

import { type RawBuilder, type SqlBool, sql } from 'kysely'
import { addDays } from '../../shared/calendar.ts'
import { momentAt } from '../../shared/fields/date.ts'
import { plain } from '../../shared/keys.ts'
import { everyWay } from '../../shared/translations.ts'
import type { Field } from '../../shared/types.ts'
import type { PartKind, Shape, Test } from '../../shared/views.ts'
import { isPostgres } from './column-types.ts'
import type { Database } from './database.ts'
import { mainLanguage } from './languages.ts'
import { itemsOf } from './log.ts'
import type { StoredType } from './types.ts'

/** Where to find something that entries can be compared by. */
export interface Column {
  kind: PartKind
  /**
   * Values for all languages, those of one language, a field that only some entries have, a fact,
   * or when something was last added to the log: a note, a value of a field, or of an extra one.
   */
  place: 'entries' | 'versions' | 'extra' | 'fact' | 'log' | 'extra log' | 'cell'
  /**
   * The ID of the field, the kind and name of an extra one, or the name of the column for a fact.
   * Nothing for the notes in the log.
   */
  key: string
  /**
   * For a choice, the IDs of its options in order. For people, their IDs by name. For the languages
   * an entry is written in, the IDs of the fields that vary, and then the key is the first language.
   */
  order: string[]
  /** Whether each language has its own value. A list shown in another language reads that one. */
  varies?: true
  /** The title, which falls back to the first language's while another has none. */
  title?: true
  /** For a cell of the grid, whose key is the ID of its channel. */
  cell?: CellColumn
}

export interface CellColumn {
  /** Its language as it is stored, and its code. */
  key: string
  code: string
  /** The code of the type's first language, and the fields that vary, to see whether it is written in this one. */
  first: string
  varies: string[]
  /**
   * Whether every entry's grid has the channel: no if the type doesn't, or only entries added after
   * a moment. An entry that has anything for the channel has it anyway.
   */
  usual: 'all' | 'none' | { since: string }
  /** The languages of the grid, as they are stored. */
  rows: string[]
}

export interface Asked {
  match: Shape['match']
  conditions: { column: Column; is: Test; value?: unknown }[]
  /** Words that all have to be there somewhere. */
  text: string
  sort: { column: Column; down: boolean }[]
  group: { column: Column; down: boolean } | undefined
  trashed: boolean
}

export interface Around {
  brand: string
  zone: string
  /** Today, in that zone, and now. */
  today: string
  now: string
  /** The types whose entries may be mentioned. */
  seen: string[]
  /** The codes of the languages that are written in. */
  languages: string[]
  /** The language a list is shown in, unless it is the first of its type. Linked entries are named in it where they can be. */
  language?: string
}

export type Piece<T = unknown> = RawBuilder<T>
/** One step of the order. It is never empty, so that the next page can go on from any value. */
export interface Step {
  by: Piece
  down: boolean
  /** Otherwise it is a number. */
  text?: true
}

export const words = (text: string) => plain(text).split(/\s+/).filter(Boolean)
export const listOf = (values: unknown[]) => sql.join(values.map(each => sql`${each}`))

/** The pieces that every question is put together from. */
export function pieces(db: Database, { brand, zone, today, now, seen, languages, language: here }: Around) {
  const onPostgres = isPostgres(db)
  const exact = (text: Piece) => (onPostgres ? sql<string>`(${text}) collate "C"` : sql<string>`${text}`)
  const has = (text: Piece, part: string) =>
    onPostgres ? sql<SqlBool>`strpos(${text}, ${part}) > 0` : sql<SqlBool>`instr(${text}, ${part}) > 0`
  const each = (list: Piece) => (onPostgres ? sql`jsonb_array_elements_text(${list})` : sql`json_each(${list})`)
  const yes = (is: Piece) => sql<number>`case when ${is} then 1 else 0 end`

  /** Where a column keeps its text: with the first language, or in the one the list is shown in. */
  const keyOf = (column: Column) => (here && column.varies ? here : mainLanguage)
  const isHere = (column: Column) => keyOf(column) !== mainLanguage
  const valueIn = (name: string, key: string) => ({
    json: sql`${sql.ref(name)} -> cast(${key} as text)`,
    text: sql`${sql.ref(name)} ->> cast(${key} as text)`,
  })
  /** A title that another language doesn't have yet is that of the first. */
  const orFirst = (column: Column, own: Piece, first: Piece) =>
    column.title ? sql`coalesce(nullif(${own}, ''), ${first})` : own
  const inside = (column: Column) => {
    const { place, key } = column
    if (place === 'entries' || place === 'extra')
      return valueIn(place === 'entries' ? 'entries.values' : 'entries.extra_values', key)
    if (!isHere(column)) return valueIn('main.values', key)
    const own = valueIn('here.values', key)
    return { json: own.json, text: orFirst(column, own.text, valueIn('main.values', key).text) }
  }
  const short = (column: Column) => {
    const { place, key } = column
    if (place !== 'versions') return valueIn('entries.sort', key).text
    if (!isHere(column)) return valueIn('main.sort', key).text
    return orFirst(column, valueIn('here.sort', key).text, valueIn('main.sort', key).text)
  }
  /** The language whose words a column has. A title that isn't written here yet has those of the first. */
  const wordsLanguage = (column: Column) =>
    isHere(column) && column.title
      ? sql`case when nullif(${valueIn('here.values', column.key).text}, '') is null then ${mainLanguage} else ${here} end`
      : sql`${keyOf(column)}`
  const fact = ({ key }: Column) => sql.ref(`entries.${key}`)
  /** What has to be looked up in the log, once for all entries. */
  const lasts: Column[] = []
  const last = (column: Column) => {
    const before = lasts.findIndex(each => each.place === column.place && each.key === column.key)
    return sql.ref(`last${before < 0 ? lasts.push(column) - 1 : before}.at`)
  }
  const moment = (column: Column) => (column.kind === 'last' ? last(column) : fact(column))
  const number = (column: Column) => sql<number>`cast(${inside(column).text} as double precision)`
  const isOn = (column: Column) => sql<SqlBool>`coalesce(cast(${inside(column).json} as text), '') = 'true'`
  const wordsFrom = (column: Column) =>
    sql`words where words.entry_id = entries.id and words.language = ${wordsLanguage(column)} and words.field_id = ${column.key}`
  const linksFrom = (column: Column) =>
    sql`links where links.from_id = entries.id and links.language = ${keyOf(column)}
      and links.field_id = ${column.place === 'extra' ? inside(column).text : column.key}`
  const filesIn = (column: Column) =>
    sql`file_uses where file_uses.entry_id = entries.id and file_uses.language = ${keyOf(column)}
      and file_uses.field_id = ${column.place === 'extra' ? inside(column).text : column.key}`
  const targets = sql`links
    inner join entries as target on target.id = links.to_id
    inner join types as target_type on target_type.id = target.type_id
    inner join versions as target_main on target_main.entry_id = target.id and target_main.language = ${mainLanguage}
    ${here ? sql`left join versions as target_here on target_here.entry_id = target.id and target_here.language = ${here}` : sql``}`
  // What a linked entry is called in the language of the list, if its type shows that language.
  const targetTitle = here
    ? sql`coalesce(case when target_type.languages = 1 then nullif(target_here.sort ->> target_type.title_field, '') end,
        target_main.sort ->> target_type.title_field, '')`
    : sql`coalesce(target_main.sort ->> target_type.title_field, '')`
  /** The version of the language the list is shown in, beside that of the first. */
  const besideMain = here
    ? sql`left join versions as here on here.entry_id = entries.id and here.language = ${here}`
    : sql``
  const isSeen = seen.length ? sql<SqlBool>`target.type_id in (${listOf(seen)})` : sql<SqlBool>`1 = 0`

  /** The cells of grids that were asked about, each found once for all entries. */
  const cells: Column[] = []
  const cellIn = (column: Column) => {
    const before = cells.findIndex(each => each.key === column.key && each.cell!.key === column.cell!.key)
    const name = `cell${before < 0 ? cells.push(column) - 1 : before}`
    return (part: string) => sql.ref(`${name}.${part}`)
  }
  const joinCells = () =>
    sql.join(
      cells.map(({ key, cell }, i) => {
        const at = (part: string) => sql.ref(`cell${i}.${part}`)
        return sql`left join releases as ${sql.ref(`cell${i}`)} on ${at('entry_id')} = entries.id
          and ${at('language')} = ${cell!.key} and ${at('channel_id')} = ${key}`
      }),
      sql` `,
    )
  /** Whether an entry's grid has a cell's channel, as gridOf decides it. */
  const hasCell = ({ key, cell }: Column): Piece<SqlBool> => {
    const { usual, rows } = cell!
    const own = sql<SqlBool>`exists (select 1 from releases as own where own.entry_id = entries.id
      and own.channel_id = ${key} and own.language in (${listOf(rows)}))`
    if (usual === 'all') return sql`1 = 1`
    if (usual === 'none') return own
    return sql`(${exact(sql.ref('entries.created_at'))} >= ${usual.since} or ${own})`
  }
  /** What a cell says, as labelOf says it for one entry. Nothing for an entry whose grid doesn't have it. */
  const stateOf = (column: Column): Piece<string | null> => {
    const at = cellIn(column)
    const { code, first, varies } = column.cell!
    const going = sql`coalesce(${at('going')}, 1) = 1`
    const times = sql`coalesce(${at('sent_times')}, 0)`
    const written = code === first ? sql`1 = 1` : writtenIn({ ...column, key: first, order: varies }, code)
    const due = sql`${at('hold')} = 0 and (${exact(at('planned_at'))} <= ${now}
      or (${at('planned_at')} is null and ${exact(at('planned_on'))} <= ${today}))`
    return sql`case
      when not (${hasCell(column)}) then null
      when not (${going}) and ${times} = 0 then 'not_going'
      when ${going} and ${at('planned_on')} is not null then case when ${due} then 'due' else 'planned' end
      when ${times} > 0 then case when ${at('print')} = ${at('sent_print')} then 'sent' else 'changed' end
      when ${written} or ${at('text')} is not null then 'to_do'
      else 'no_text' end`
  }

  const isEmpty = (column: Column): Piece<SqlBool> => {
    if (column.kind === 'last') return sql`${last(column)} is null`
    // A cell is empty while nothing is planned.
    if (column.kind === 'cell') return sql`${cellIn(column)('planned_on')} is null`
    if (column.kind === 'link') return sql`not exists (select 1 from ${linksFrom(column)})`
    if (column.kind === 'file') return sql`not exists (select 1 from ${filesIn(column)})`
    if (column.kind === 'rich_text')
      return sql`not exists (select 1 from texts where texts.entry_id = entries.id and texts.language = ${keyOf(column)} and texts.field_id = ${column.key})`
    return sql`${inside(column).text} is null`
  }

  const anyOf = (column: Column, value: string[]): Piece<SqlBool> => {
    const { kind } = column
    if (kind === 'person') return sql`${fact(column)} in (${listOf(value)})`
    if (kind === 'cell') return sql`coalesce(${stateOf(column)}, '') in (${listOf(value)})`
    if (kind === 'language')
      return sql`(${sql.join(
        value.map(code => writtenIn(column, code)),
        sql` or `,
      )})`
    if (kind === 'link') return sql`exists (select 1 from ${linksFrom(column)} and links.to_id in (${listOf(value)}))`
    const { json, text } = inside(column)
    if (kind === 'choice') return sql`(${text} is not null and ${text} in (${listOf(value)}))`
    return sql`exists (select 1 from ${each(json)} as part where part.value in (${listOf(value)}))`
  }

  /**
   * Whether an entry has text of its own in a language: in a field that varies, or in a field of its own.
   * What a language kept for a field that no longer varies doesn't count. The first language always has.
   */
  const writtenIn = ({ key: first, order: varies }: Column, code: string): Piece<SqlBool> => {
    if (code === first) return sql`1 = 1`
    const own = varies.map(id => sql`${valueIn('other.values', id).text} is not null`)
    const values = varies.length
      ? sql`exists (select 1 from versions as other where other.entry_id = entries.id and other.language = ${code}
          and (${sql.join(own, sql` or `)}))`
      : sql`1 = 0`
    const texts = varies.length
      ? sql`exists (select 1 from texts where texts.entry_id = entries.id and texts.language = ${code}
          and texts.field_id in (${listOf(varies)}) and texts.text <> '')`
      : sql`1 = 0`
    const fields = onPostgres ? sql`jsonb_array_elements(entries.extra)` : sql`json_each(entries.extra)`
    const extra = sql`exists (select 1 from ${fields} as field
      where field.value -> 'translations' -> cast(${code} as text) ->> 'value' is not null)`
    return sql`(${values} or ${texts} or ${extra})`
  }

  /** Both days count. */
  const betweenDays = (column: Column, from: string | undefined, to: string | undefined): Piece<SqlBool> => {
    if (column.kind === 'moment' || column.kind === 'last') {
      const at = exact(moment(column))
      const start = (day: string) => momentAt(`${day} 00:00`, zone)
      const limits = [
        ...(from ? [sql<SqlBool>`${at} >= ${start(from)}`] : []),
        ...(to ? [sql<SqlBool>`${at} < ${start(addDays(to, 1))}`] : []),
      ]
      return sql`(${sql.join(limits, sql` and `)})`
    }
    const day = exact(
      column.kind === 'date'
        ? inside(column).text
        : column.kind === 'cell'
          ? cellIn(column)('planned_on')
          : sql`substr(${short(column)}, 1, 10)`,
    )
    const limits = [
      sql<SqlBool>`${day} is not null`,
      ...(from ? [sql<SqlBool>`${day} >= ${from}`] : []),
      ...(to ? [sql<SqlBool>`${day} <= ${to}`] : []),
    ]
    return sql`(${sql.join(limits, sql` and `)})`
  }

  const fits = ({ column, is, value }: Asked['conditions'][number]): Piece<SqlBool> => {
    const text = value as string
    const days = value as number
    const [low, high] = is === 'between' ? (value as [never, never]) : []
    switch (is) {
      case 'contains':
        return sql`exists (select 1 from ${wordsFrom(column)} and ${has(sql.ref('words.text'), plain(text).trim())})`
      case 'is':
        return sql`(${short(column)} is not null and ${short(column)} = ${text})`
      case 'starts_with':
        return sql`(${short(column)} is not null and substr(${short(column)}, 1, ${sql.lit([...text].length)}) = ${text})`
      case 'equals':
        return sql`${number(column)} = ${value}`
      case 'above':
        return sql`${number(column)} > ${value}`
      case 'below':
        return sql`${number(column)} < ${value}`
      case 'between':
        return column.kind === 'number'
          ? sql`${number(column)} between ${low} and ${high}`
          : betweenDays(column, low, high)
      case 'on':
        return betweenDays(column, text, text)
      case 'before':
        return betweenDays(column, undefined, addDays(text, -1))
      case 'after':
        return betweenDays(column, addDays(text, 1), undefined)
      case 'next_days':
        return betweenDays(column, today, addDays(today, days))
      case 'last_days':
        return betweenDays(column, addDays(today, -days), today)
      case 'not_last_days':
        return sql`(${isEmpty(column)} or ${betweenDays(column, undefined, addDays(today, -days - 1))})`
      case 'any_of':
        return anyOf(column, value as string[])
      case 'none_of':
        return sql`not ${anyOf(column, value as string[])}`
      case 'yes':
        return isOn(column)
      case 'no':
        return sql`not ${isOn(column)}`
      case 'empty':
        return isEmpty(column)
      case 'not_empty':
        return sql`not (${isEmpty(column)})`
    }
  }

  /** Every word has to be somewhere, in any language, also in what the options of a choice are called. */
  const says = (text: string, types: Pick<StoredType, 'fields' | 'languages'>[]): Piece<SqlBool>[] => {
    const fields = types.flatMap(type => type.fields)
    const hidden = fields.filter(field => field.hidden).map(field => field.id)
    // Other languages are only looked through while they are shown. What they had before is kept for later.
    const varies = types.filter(type => type.languages).flatMap(type => type.fields.filter(field => field.perLanguage))
    const shown =
      varies.length && languages.length
        ? sql<SqlBool>`(words.language = ${mainLanguage} or (words.field_id in (${listOf(varies.map(field => field.id))})
            and words.language in (${listOf(languages)})))`
        : sql<SqlBool>`words.language = ${mainLanguage}`
    return words(text).map(word => {
      const named = fields.flatMap(field => optionsWith(field, word).map(option => ({ field, option })))
      const inOptions = named.map(({ field, option }) => {
        const column: Column = {
          kind: field.kind,
          place: field.perLanguage ? 'versions' : 'entries',
          key: field.id,
          order: [],
        }
        const holds = (json: Piece) => has(sql`coalesce(cast(${json} as text), '')`, option)
        // A field that varies can have the option in any language that is shown.
        const now =
          varies.includes(field) && languages.length
            ? sql<SqlBool>`exists (select 1 from versions as other where other.entry_id = entries.id
                and (other.language = ${mainLanguage} or other.language in (${listOf(languages)}))
                and ${holds(valueIn('other.values', field.id).json)})`
            : holds(inside(column).json)
        if (!field.running) return now
        const before = has(sql`cast(log.value as text)`, option)
        return sql<SqlBool>`(${now} or exists (select 1 from log where log.entry_id = entries.id
          and log.field_id = ${field.id} and log.removed_at is null and log.value is not null and ${before}))`
      })
      const written = sql<SqlBool>`exists (
        select 1 from words where words.entry_id = entries.id and ${shown} and ${has(sql.ref('words.text'), word)}
        ${hidden.length ? sql`and words.field_id not in (${listOf(hidden)})` : sql``}
      )`
      const logged = sql<SqlBool>`exists (
        select 1 from log where log.entry_id = entries.id and log.removed_at is null
        and ${has(sql.ref('log.words'), word)}
        ${hidden.length ? sql`and (log.field_id is null or log.field_id not in (${listOf(hidden)}))` : sql``}
      )`
      return sql`(${sql.join([written, logged, ...inOptions], sql` or `)})`
    })
  }

  /** Its place in a list, or the end. */
  const placeIn = (order: string[], value: Piece): Piece<number> =>
    order.length
      ? sql`case ${value} ${sql.join(
          order.map((each, i) => sql`when ${each} then ${sql.lit(i)}`),
          sql` `,
        )} else ${sql.lit(order.length)} end`
      : sql`0`

  const inText = (value: Piece, down: boolean): Step => ({ by: exact(sql`coalesce(${value}, '')`), down, text: true })

  /** What to sort by. Empty ones always come last, whichever way round. */
  const sortBy = ({ column, down }: { column: Column; down: boolean }, i = 0): Step[] => {
    const { kind, order } = column
    const last = { by: yes(isEmpty(column)), down: false }
    const text = (value: Piece) => [last, inText(value, down)]
    const { json, text: value } = inside(column)
    switch (kind) {
      case 'cell': {
        // By when it is planned. A day without a time comes before the times of that day.
        const at = cellIn(column)
        return [
          { by: yes(sql`${at('planned_on')} is null`), down: false },
          ...[at('planned_on'), at('planned_at')].map(each => inText(each, down)),
        ]
      }
      case 'moment':
        return [inText(fact(column), down)]
      case 'last':
        return text(moment(column))
      case 'person':
        return [{ by: placeIn(order, fact(column)), down }]
      case 'toggle':
        return [{ by: yes(isOn(column)), down }]
      case 'number':
        return [last, { by: sql`coalesce(${number(column)}, 0)`, down }]
      case 'date':
        return text(value)
      case 'date_time':
        // As its own clock shows it, which puts a day alone before the times of that day.
        return text(short(column))
      case 'choice':
        return [last, { by: placeIn(order, value), down }]
      case 'choices':
        return [last, { by: placeIn(order, sql`${json} ->> 0`), down }]
      case 'long_text':
      case 'rich_text':
        return text(sql`(select substr(words.text, 1, 200) from ${wordsFrom(column)})`)
      case 'link': {
        // By what the first one is called that this person can see. Any others say only that they exist.
        const title = sql.ref(`first${i}.title`)
        const some = sql`exists (select 1 from ${linksFrom(column)})`
        return [
          { by: sql`case when ${title} is not null then 0 when ${some} then 1 else 2 end`, down: false },
          inText(title, down),
        ]
      }
      default:
        return text(short(column))
    }
  }

  /** The first link of each entry, all found at once, because looking for each of them is slow. */
  const joinFirst = (column: Column, i: number) => {
    const same = (entry: Piece, field: Piece) =>
      column.place === 'extra'
        ? sql`${field} = ${inside(column).text} and ${entry} = entries.id`
        : sql`${entry} = entries.id`
    const name = sql.ref(`first${i}`)
    const only = column.place === 'extra' ? sql`links.brand_id = ${brand}` : sql`links.field_id = ${column.key}`
    return sql`left join (
      select * from (
        select links.from_id as from_id, links.field_id as field_id, ${targetTitle} as title,
          row_number() over (partition by links.from_id, links.field_id order by links.place) as place
        from ${targets} where ${only} and links.language = ${keyOf(column)} and ${isSeen}
      ) as numbered where numbered.place = 1
    ) as ${name} on ${same(sql`${name}.from_id`, sql`${name}.field_id`)}`
  }

  /** What to group by. Kinds that hold several put an entry in several groups. */
  const groupBy = (type: string, { column, down }: NonNullable<Asked['group']>, months: string[]): Grouping => {
    const { kind, order, key, place } = column
    const { json, text: value } = inside(column)
    const last = (is: Piece) => ({ by: yes(is), down: false })
    const single = (by: Piece) => ({
      value: by,
      steps: [last(sql`${by} is null`), inText(by, down)],
      join: sql``,
    })
    switch (kind) {
      case 'cell': {
        const state = stateOf(column)
        return { value: state, steps: [last(sql`${state} is null`), { by: placeIn(order, state), down }], join: sql`` }
      }
      case 'toggle':
        return { value: yes(isOn(column)), steps: [{ by: yes(isOn(column)), down }], join: sql`` }
      case 'person':
        return { value: fact(column), steps: [{ by: placeIn(order, fact(column)), down }], join: sql`` }
      case 'number':
        return { value: number(column), steps: sortBy({ column, down }), join: sql`` }
      case 'choice':
        return { value, steps: sortBy({ column, down }), join: sql`` }
      case 'date':
        return single(sql`substr(${value}, 1, 7)`)
      case 'date_time':
        return single(sql`substr(${short(column)}, 1, 7)`)
      case 'moment':
      case 'last': {
        if (!months.length) return single(sql`cast(null as text)`)
        const at = moment(column)
        const starts = months.map(
          each => sql`when ${exact(at)} < ${momentAt(`${addMonths(each, 1)}-01 00:00`, zone)} then ${each}`,
        )
        // Only on the first and the last day can it be another month where the brand is.
        return single(sql`case when substr(${at}, 9, 2) in ('01', '28', '29', '30', '31')
          then case ${sql.join(starts, sql` `)} end else substr(${at}, 1, 7) end`)
      }
      case 'choices':
      case 'tags': {
        const all = sql`select entries.id as entry_id, part.value as value from entries
          inner join versions as main on main.entry_id = entries.id and main.language = ${mainLanguage} ${besideMain},
          ${onPostgres ? sql`lateral` : sql``} ${each(json)} as part where entries.type_id = ${type}`
        const part = sql.ref('parts.value')
        const by =
          kind === 'choices'
            ? { by: placeIn(order, part), down }
            : // Only a to z, because the databases differ about other capitals.
              inText(sql`lower(${exact(part)})`, down)
        return {
          value: part,
          steps: [last(sql`${part} is null`), by, inText(part, down)],
          join: sql`left join (${all}) as parts on parts.entry_id = entries.id`,
        }
      }
      case 'link': {
        const all = sql`select distinct links.from_id as entry_id, links.field_id as field_id,
            case when ${isSeen} then links.to_id else 'other' end as value,
            case when ${isSeen} then ${targetTitle} else '' end as title
          from ${targets} where links.brand_id = ${brand} and links.language = ${keyOf(column)}`
        const part = sql.ref('parts.value')
        return {
          value: part,
          steps: [
            { by: sql`case when ${part} is null then 2 when ${part} = 'other' then 1 else 0 end`, down: false },
            inText(sql`parts.title`, down),
            inText(part, down),
          ],
          join: sql`left join (${all}) as parts on parts.entry_id = entries.id and parts.field_id = ${place === 'extra' ? value : key}`,
        }
      }
      default:
        return single(short(column))
    }
  }

  /** Asking for each entry apart is quickest in one database, and for all of them together in the other. */
  const joinLast = ({ place, key }: Column, i: number, types: string[]) => {
    const name = sql.ref(`last${i}`)
    const extra = sql`${sql.ref('entries.extra_values')} ->> cast(${`id:${key}`} as text)`
    const field = place === 'log' ? sql`${key}` : extra
    const values = sql`select log.entry_id as entry, log.field_id as field, log.at as at from log
      where log.removed_at is null and log.entry_id`
    if (onPostgres) {
      const items = key
        ? sql`${values} = entries.id and log.field_id = ${field}`
        : itemsOf(sql`= entries.id`, seen, 'notes')
      return sql`left join lateral (select max(items.at) as at from (${items}) as items) as ${name} on true`
    }
    const some = sql`in (select entries.id from entries where entries.type_id in (${listOf(types)}))`
    const only = place === 'log' ? sql`log.field_id = ${key}` : sql`log.field_id is not null`
    const items = key ? sql`${values} ${some} and ${only}` : itemsOf(some, seen, 'notes')
    return sql`left join (
      select items.entry as entry, items.field as field, max(items.at) as at from (${items}) as items
      group by items.entry, items.field
    ) as ${name} on ${name}.entry = entries.id ${key ? sql`and ${name}.field = ${field}` : sql``}`
  }

  /** Everything that was asked about the log so far is looked up, or only what the first few pieces need. */
  const from = (
    types: string[],
    trashed: boolean,
    wanted: Piece<SqlBool>[],
    { join = sql``, first = lasts.length }: { join?: Piece; first?: number } = {},
  ) => sql`from entries
    inner join versions as main on main.entry_id = entries.id and main.language = ${mainLanguage} ${besideMain} ${join}
    ${joinCells()}
    ${sql.join(
      lasts.slice(0, first).map((each, i) => joinLast(each, i, types)),
      sql` `,
    )}
    where entries.brand_id = ${brand} and entries.type_id in (${listOf(types)})
    and entries.trashed_at is ${trashed ? sql`not null` : sql`null`}
    ${wanted.length ? sql`and ${sql.join(wanted, sql` and `)}` : sql``}`

  return { exact, has, fits, says, sortBy, joinFirst, groupBy, from, inside, fact, moment, each, lasts }
}

interface Grouping {
  value: Piece
  steps: Step[]
  join: Piece
}

export const addMonths = (month: string, months: number) => {
  const [year, number] = month.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(year, number - 1 + months)).toISOString().slice(0, 7)
}

/** Options called something with a word in it, in any language. */
export const optionsWith = ({ options = [], hidden }: Field, word: string) =>
  hidden
    ? []
    : options.filter(each => everyWay(each, 'name').some(name => plain(name).includes(word))).map(each => each.id)
