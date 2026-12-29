// Lists of entries: filtered, sorted and grouped, and never with anything someone can't see.

import type { Entry, Linked, ListedEntry } from '../../shared/entries.ts'
import { type Problem, Refused } from '../../shared/errors.ts'
import { rules } from '../../shared/fields/index.ts'
import { startValue } from '../../shared/fields/start.ts'
import { plain } from '../../shared/keys.ts'
import { takes } from '../../shared/sending.ts'
import {
  type Condition,
  canGroup,
  canShow,
  canSort,
  cellOf,
  cellStates,
  checkValue,
  type EntryList,
  type ExtraPart,
  extraKey,
  facts,
  isFact,
  mostOf,
  needsValue,
  type Order,
  type Part,
  partOfCell,
  type Shape,
  testsOf,
  writtenPart,
} from '../../shared/views.ts'
import { levelFor, type Person } from '../access.ts'
import type { Database } from '../data/database.ts'
import { nameEntries, readMany, type StoredEntry } from '../data/entries.ts'
import { describeFiles } from '../data/files.ts'
import { type Around, type Asked, type Column, findEntries, findValues } from '../data/find.ts'
import { type InLanguage, inMain, writtenBy } from '../data/languages.ts'
import { lastOf } from '../data/log.ts'
import { extrasOf, peopleOf } from '../data/parts.ts'
import { listChannels } from '../data/sending.ts'
import type { StoredType } from '../data/types.ts'
import type { Tools } from '../tools.ts'
import { filesOf, inOther, languageIn, linkFields, linksOf, otherThanFirst, seenTypes, show } from './entries.ts'
import { type Page, readPage, writePlace, wrongPlace } from './page.ts'
import { gridsOf, keyOf, rowsOf } from './sending.ts'
import { findType } from './types.ts'

export const around = (person: Person, at = inMain): Around => {
  const zone = person.brand.timeZone
  const today = startValue({ kind: 'date', default: 'now' }, zone) as string
  const language = otherThanFirst(at)
  return {
    brand: person.brand.id,
    zone,
    today,
    now: new Date().toISOString(),
    seen: seenTypes(person),
    languages: person.brand.languages,
    ...(language ? { language } : {}),
  }
}

/** Fields that only some entries of a type have, the most common first. */
export async function extraParts({ db }: Pick<Tools, 'db'>, person: Person, id: string): Promise<ExtraPart[]> {
  await findType(db, person, id, 'view')
  const found = new Map<string, ExtraPart>()
  for (const { kind, name, unit, running } of await extrasOf(db, id)) {
    const ref = `extra:${extraKey(kind, name)}`
    const part = found.get(ref) ?? { ref, name, kind, ...(unit ? { unit } : {}), entries: 0 }
    found.set(ref, { ...part, ...(running ? { running } : {}), entries: part.entries + 1 })
  }
  return [...found.values()].sort((a, b) => b.entries - a.entries)
}

interface Checked {
  /** With every field by its ID, and every value in its one form. */
  shape: Shape
  asked: Pick<Asked, 'match' | 'conditions' | 'sort' | 'group'>
  /** What the conditions link to. */
  linked: Linked[]
  /** The field of a board, if it has one, and the options that are its lanes. */
  lanes?: Lanes
}

export interface Lanes {
  field: string
  column: Column
  /** Those that aren't hidden, in their order. */
  options: string[]
}

/** Finds everything a shape mentions, or says what is wrong with it. */
export async function checkShape(db: Database, person: Person, type: StoredType, shape: Shape): Promise<Checked> {
  const problems: Problem[] = []
  const wrong = (field: string, message: string, code: Problem['code'] = 'invalid_value') =>
    problems.push({ code, field, message })
  if (JSON.stringify(shape).length > mostOf.shape)
    throw new Refused({
      code: 'invalid_value',
      field: 'shape',
      message: 'There are too many conditions, or too long ones.',
    })
  for (const each of ['conditions', 'sort', 'columns'] as const)
    if ((shape[each]?.length ?? 0) > mostOf[each]) wrong(each, `There can be up to ${mostOf[each]} of these.`)

  const refs = [...shape.conditions, ...shape.sort, ...(shape.group ? [shape.group] : [])].map(each => each.field)
  const all = [...refs, ...(shape.columns ?? [])]
  const extras = all.some(each => /^(log:)?extra:/.test(each)) ? await extraParts({ db }, person, type.id) : []
  const channels = type.sending && all.some(each => cellOf(each)) ? await listChannels(db, person.brand.id) : []
  const people = refs.some(each => isFact(each) && facts[each] === 'person')
    ? await peopleOf(db, person.brand.id, type.id)
    : []
  const byName = people.sort((a, b) => (plain(a.name) < plain(b.name) ? -1 : 1)).map(each => each.id)

  const find = (ref: string, at: string): { part: Part; column: Column } | undefined => {
    const cell = cellOf(ref)
    if (cell) {
      const channel = channels.find(each => each.id === cell.channel && !each.removed)
      const rows = rowsOf(person, type)
      if (!channel || !rows.includes(cell.language) || !takes(channel, cell.language)) {
        wrong(at, 'There is no such channel, or it takes no such language here.', 'unknown_name')
        return undefined
      }
      const usual = type.channels.find(each => each.id === channel.id)
      return {
        part: partOfCell(cell),
        column: {
          kind: 'cell',
          place: 'cell',
          key: channel.id,
          order: [...cellStates],
          cell: {
            key: keyOf(type, cell.language),
            code: cell.language,
            first: type.language,
            varies: type.fields.filter(each => each.perLanguage).map(each => each.id),
            usual: !usual ? 'none' : usual.since === null ? 'all' : { since: usual.since },
            rows: rows.map(each => keyOf(type, each)),
          },
        },
      }
    }
    if (ref === 'entry:noted')
      return { part: { ref, kind: 'last' }, column: { kind: 'last', place: 'log', key: '', order: [] } }
    if (ref === writtenPart && type.languages) {
      const varies = type.fields.filter(each => each.perLanguage).map(each => each.id)
      return {
        part: { ref, kind: 'language' },
        column: { kind: 'language', place: 'fact', key: type.language, order: varies },
      }
    }
    if (isFact(ref)) {
      const key = { added: 'created_at', changed: 'changed_at', added_by: 'created_by', changed_by: 'changed_by' }
      const column = key[ref.slice('entry:'.length) as keyof typeof key]
      return {
        part: { ref, kind: facts[ref] },
        column: { kind: facts[ref], place: 'fact', key: column, order: byName },
      }
    }
    if (ref.startsWith('log:')) {
      const of = ref.slice('log:'.length)
      const extra = extras.find(each => each.ref === of && each.running)
      const field = type.fields.find(each => each.running && !each.hidden && (each.id === of || each.key === of))
      if (!extra && !field) {
        wrong(at, `There is no running field called "${of}".`, 'unknown_name')
        return undefined
      }
      const place = extra ? ('extra log' as const) : ('log' as const)
      const key = field?.id ?? of.slice('extra:'.length)
      const name = (field ?? extra)!.name
      return {
        part: { ref: `log:${field?.id ?? of}`, kind: 'last', name },
        column: { kind: 'last', place, key, order: [] },
      }
    }
    const extra = extras.find(each => each.ref === ref)
    if (extra)
      return { part: extra, column: { kind: extra.kind, place: 'extra', key: ref.slice('extra:'.length), order: [] } }
    const field = type.fields.find(each => !each.hidden && (each.id === ref || each.key === ref))
    if (!field) {
      wrong(at, `There is no field called "${ref}".`, 'unknown_name')
      return undefined
    }
    const { id, kind, options = [], perLanguage, title } = field
    const order = options.map(each => each.id)
    const column: Column = { kind, place: perLanguage ? 'versions' : 'entries', key: id, order }
    if (perLanguage && type.languages) column.varies = true
    if (title) column.title = true
    return { part: { ...field, ref: id }, column }
  }

  const ids = shape.conditions
    .filter(each => Array.isArray(each.value))
    .flatMap(each => each.value as unknown[])
    .filter((each): each is string => typeof each === 'string')
  const known = await nameEntries(db, person.brand.id, [...new Set(ids)].slice(0, 1000))
  const seen = known.filter(each => levelFor(person, each.type) !== 'none')

  const conditions: Asked['conditions'] = []
  const checked: Condition[] = []
  const mentioned = new Set<string>()
  for (const [i, condition] of shape.conditions.entries()) {
    const at = `conditions.${i}`
    const found = find(condition.field, `${at}.field`)
    if (!found) continue
    const { part, column } = found
    const { is } = condition
    if (!testsOf[part.kind].includes(is)) {
      wrong(`${at}.is`, `This kind of field can't be compared like that.`)
      continue
    }
    if (!needsValue(is)) {
      conditions.push({ column, is })
      checked.push({ field: part.ref, is })
      continue
    }
    const value = checkValue(part, is, condition.value)
    if (value === undefined) {
      wrong(`${at}.value`, 'This is not something to compare with here.')
      continue
    }
    if (part.kind === 'link')
      for (const id of value as string[]) {
        if (!seen.some(each => each.id === id))
          // The same for both, so that nobody learns whether something exists.
          wrong(`${at}.value`, "This mentions something that was deleted, or that you can't see.", 'unseen')
        mentioned.add(id)
      }
    if (part.kind === 'person' && !(value as string[]).every(each => byName.includes(each)))
      wrong(`${at}.value`, 'There is no such person here.')
    if (part.kind === 'language' && !(value as string[]).every(each => person.brand.languages.includes(each)))
      wrong(`${at}.value`, 'There is no such language here.')
    checked.push({ field: part.ref, is, value })
    // The short text that values are compared with.
    const short = is === 'is' || is === 'starts_with'
    conditions.push({ column, is, value: short ? rules[part.kind as 'text'].sort!(value) : value })
  }

  const orders = (list: Order[], at: (i: number) => string, fits: (part: Part) => boolean) =>
    list.flatMap(({ field, down = false }, i) => {
      const found = find(field, at(i))
      if (found && !fits(found.part)) wrong(at(i), "This kind of field can't be used for that.")
      return found ? [{ column: found.column, down, ref: found.part.ref }] : []
    })
  const sort = orders(shape.sort, i => `sort.${i}.field`, canSort)
  const [group] = orders(shape.group ? [shape.group] : [], () => 'group.field', canGroup)
  const columns = shape.columns?.flatMap((ref, i) => {
    const part = find(ref, `columns.${i}`)?.part
    if (part && !canShow(part)) wrong(`columns.${i}`, "This can't be a column.")
    return part ? [part.ref] : []
  })
  const lanes = lanesOf(type, shape, wrong)
  if (problems.length) throw new Refused(...(problems as [Problem]))

  const order = ({ ref, down }: { ref: string; down: boolean }) => ({ field: ref, ...(down ? { down } : {}) })
  return {
    shape: {
      match: shape.match,
      conditions: checked,
      sort: sort.map(order),
      group: group ? order(group) : null,
      columns: columns ? [...new Set(columns)] : null,
      ...(shape.display ? { display: shape.display } : {}),
      // Only a board that chose its own field keeps it. Others follow the type.
      ...(lanes && shape.lanes !== undefined ? { lanes: lanes.field } : {}),
    },
    asked: { match: shape.match, conditions, sort, group },
    linked: seen.filter(each => mentioned.has(each.id)),
    ...(lanes ? { lanes } : {}),
  }
}

/**
 * The single choice field whose options are the lanes of a board. A board that doesn't choose one takes the type's,
 * or else the one that shows as steps, or else the first.
 */
function lanesOf(
  type: StoredType,
  { lanes: ref, display }: Shape,
  wrong: (field: string, message: string, code?: Problem['code']) => void,
): Lanes | undefined {
  const choices = type.fields.filter(each => !each.hidden && each.kind === 'choice')
  const field =
    ref === undefined
      ? display === 'board'
        ? (choices.find(each => each.id === type.lanes) ?? choices.find(each => each.steps) ?? choices[0])
        : undefined
      : type.fields.find(each => !each.hidden && (each.id === ref || each.key === ref))
  if (ref !== undefined && !field) wrong('lanes', `There is no field called "${ref}".`, 'unknown_name')
  else if (field && field.kind !== 'choice') wrong('lanes', 'The lanes of a board are the options of a single choice.')
  if (field?.kind !== 'choice') return undefined
  const options = (field.options ?? []).filter(each => !each.hidden).map(each => each.id)
  const column: Column = {
    kind: 'choice',
    place: field.perLanguage ? 'versions' : 'entries',
    key: field.id,
    order: options,
  }
  if (field.perLanguage && type.languages) column.varies = true
  return { field: field.id, column, options }
}

export async function entriesOf(
  { db }: Tools,
  person: Person,
  {
    type: id,
    trashed,
    text,
    shape,
    language,
    ...page
  }: Page & { type: string; trashed: boolean; text: string; shape: Shape; language?: string | undefined },
): Promise<EntryList> {
  const type = await findType(db, person, id, trashed ? 'edit' : 'view')
  const at = languageIn(person, type, language)
  const { asked, linked } = await checkShape(db, person, type, shape)
  const found = await findEntries(db, around(person, at), type, { ...asked, trashed, text }, readPage(page))
  if (!found) throw wrongPlace()
  const { rows, next, groups, total } = found
  const entries = await listed(
    db,
    person,
    type,
    rows.map(each => each.id),
    at,
  )
  const items = rows.flatMap(({ id, group }) => {
    const entry = entries.get(id)
    return entry ? [{ ...entry, ...(asked.group ? { group } : {}) }] : []
  })
  return { items, next: writePlace(next), groups, ...(total === undefined ? {} : { total }), linked }
}

/** Entries of one type as a list shows them, by their IDs. */
export async function listed(
  db: Database,
  person: Person,
  type: StoredType,
  ids: string[],
  at: InLanguage,
): Promise<Map<string, ListedEntry>> {
  const stored = await readMany(db, person.brand.id, ids, false, at)
  const entries = await showMany(db, person, [type], stored, at)
  const sending = type.sending ? await sendingOf(db, person, type, stored) : undefined
  return new Map(entries.map(entry => [entry.id, { ...entry, ...sending?.(entry.id) }]))
}

/** The grid of each entry of a type that sends, and the languages it is written in, which its cells depend on. */
async function sendingOf(db: Database, person: Person, type: StoredType, entries: StoredEntry[]) {
  const grids = await gridsOf(db, person, type, entries)
  const varies = type.fields.filter(each => each.perLanguage).map(each => each.id)
  const ids = entries.map(each => each.id)
  const written = type.languages ? await writtenBy(db, ids, varies) : undefined
  return (id: string) => {
    if (!written) return { grid: grids.get(id)! }
    const has = new Set(written.get(id))
    // Text that an entry has for itself counts too.
    for (const each of entries.find(entry => entry.id === id)?.extra ?? [])
      for (const code of Object.keys(each.translations ?? {})) has.add(code)
    return { grid: grids.get(id)!, translated: person.brand.languages.filter(each => has.has(each)) }
  }
}

/** Entries as this person may see them. In another language, they are all of one type. */
export async function showMany(
  db: Database,
  person: Person,
  types: StoredType[],
  entries: StoredEntry[],
  at = inMain,
): Promise<Entry[]> {
  const typeOf = (entry: StoredEntry) => types.find(each => each.id === entry.type)!
  const targets = await nameEntries(
    db,
    person.brand.id,
    [...new Set(entries.flatMap(each => linksOf(typeOf(each), each)))],
    otherThanFirst(at),
  )
  const files = await describeFiles(
    db,
    entries.flatMap(each => filesOf(typeOf(each), each)),
  )
  const ids = entries.map(each => each.id)
  const links = [...new Set(entries.flatMap(each => linkFields(typeOf(each), [each])))]
  const lasts = await lastOf(db, person.brand.id, ids, seenTypes(person), links)
  return entries.map(each =>
    inOther(typeOf(each), each, show(person, typeOf(each), each, { targets, files }, lasts.get(each.id)), at),
  )
}

/** The tags or the people to choose from in a condition. */
export async function valuesOf(
  { db }: Tools,
  person: Person,
  id: string,
  { field, text, language }: { field: string; text: string; language?: string | undefined },
): Promise<{ value: string; name: string; entries: number }[]> {
  const type = await findType(db, person, id, 'view')
  const at = languageIn(person, type, language)
  const shape: Shape = { match: 'all', conditions: [], sort: [{ field }], group: null, columns: null }
  const { column } = (await checkShape(db, person, type, shape)).asked.sort[0]!
  if (column.kind !== 'tags' && column.kind !== 'person')
    throw new Refused({ code: 'invalid_value', field: 'field', message: 'Only tags and people can be listed.' })
  const isPerson = column.kind === 'person'
  const found = await findValues(db, around(person, at), id, column, { text: isPerson ? '' : text, limit: 50 })
  const people = isPerson ? await peopleOf(db, person.brand.id, id) : []
  return found
    .map(each => ({ ...each, name: isPerson ? (people.find(({ id }) => id === each.value)?.name ?? '') : each.value }))
    .filter(each => plain(each.name).includes(plain(text).trim()))
}
