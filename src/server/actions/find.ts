// Lists of entries: filtered, sorted, grouped and searched, and never with anything someone can't see.

import { pictureOf, summaryOf } from '../../shared/cards.ts'
import type { Carded, Entry, Linked, SearchResult } from '../../shared/entries.ts'
import { type Problem, Refused } from '../../shared/errors.ts'
import { inWords, rules } from '../../shared/fields/index.ts'
import { startValue } from '../../shared/fields/start.ts'
import { plain } from '../../shared/keys.ts'
import { takes } from '../../shared/sending.ts'
import type { Field } from '../../shared/types.ts'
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
import { nameEntries, readMany, type StoredEntry, searchTitles } from '../data/entries.ts'
import { describeFiles } from '../data/files.ts'
import { type Around, type Asked, type Column, findEntries, findValues, findWords, otherWords } from '../data/find.ts'
import { optionsWith } from '../data/find-parts.ts'
import { inMain, writtenBy } from '../data/languages.ts'
import { itemsWith, lastOf } from '../data/log.ts'
import { extrasOf, peopleOf } from '../data/parts.ts'
import { listChannels } from '../data/sending.ts'
import { listTypes, type StoredType } from '../data/types.ts'
import type { Tools } from '../tools.ts'
import { filesOf, inOther, languageIn, linksOf, otherThanFirst, partIn, seenTypes, show } from './entries.ts'
import { type Page, readPage, writePlace, wrongPlace } from './page.ts'
import { gridsOf, keyOf, rowsOf } from './sending.ts'
import { findType } from './types.ts'

const around = (person: Person, at = inMain): Around => {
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
    },
    asked: { match: shape.match, conditions, sort, group },
    linked: seen.filter(each => mentioned.has(each.id)),
  }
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
  const ids = rows.map(each => each.id)
  const stored = await readMany(db, person.brand.id, ids, false, at)
  const entries = await showMany(db, person, [type], stored, at)
  const sending = type.sending ? await sendingOf(db, person, type, stored) : undefined
  const items = rows.flatMap(({ id, group }) => {
    const entry = entries.find(each => each.id === id)
    return entry ? [{ ...entry, ...(asked.group ? { group } : {}), ...sending?.(id) }] : []
  })
  return { items, next: writePlace(next), groups, ...(total === undefined ? {} : { total }), linked }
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
async function showMany(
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
  const lasts = await lastOf(db, person.brand.id, ids, seenTypes(person))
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

export async function searchEntries(
  { db }: Tools,
  person: Person,
  {
    text,
    types: asked,
    title,
    compact,
    ...page
  }: Page & { text: string; types: string[] | undefined; title: boolean; compact: boolean },
): Promise<{ items: SearchResult[]; next: string | null }> {
  const seen = seenTypes(person, asked)
  if (title)
    return { items: await searchTitles(db, person.brand.id, { text, types: seen, limit: page.limit }), next: null }
  const types = (await listTypes(db, person.brand.id)).filter(each => seen.includes(each.id))
  const found = await findWords(db, around(person), types, text, readPage(page))
  if (!found) throw wrongPlace()
  const ids = found.rows.map(each => each.id)
  const entries = await readMany(db, person.brand.id, ids, true)
  const shown = await showMany(db, person, types, entries)
  const zone = person.brand.timeZone
  const items = shown.map(entry => {
    const type = types.find(each => each.id === entry.type)!
    return { entry, type, found: whereIn(type, entry, missingIn(entry.title, text), zone) }
  })
  // Whatever isn't in the entry itself is in another language of it, or in its log.
  const left = items
    .filter(({ entry, found }) => !found && missingIn(entry.title, text).length)
    .map(({ entry, type }) => ({ entry, type, words: missingIn(entry.title, text) }))
  const elsewhere = await fromLanguages(db, person, left)
  const logged = await fromLog(
    db,
    person,
    left.filter(each => !elsewhere.has(each.entry.id)),
  )
  const quotes = new Map([...elsewhere, ...logged])
  return {
    items: items.map(({ entry, type, found = quotes.get(entry.id) }) => ({
      ...{ id: entry.id, type: entry.type, title: entry.title, trashed: false },
      ...(found ? { found } : {}),
      card: compact ? shortCard(type, entry) : cardOf(type, entry),
    })),
    next: writePlace(found.next),
  }
}

/** A search row shows just the summary and a picture. Choose both after the entry has been shown to this person. */
function shortCard(type: StoredType, entry: Entry): Carded {
  const values: Entry['values'] = {}
  const links = new Set<string>()
  for (const field of summaryOf(entry, type)) {
    if (field.kind === 'rich_text') continue
    const value = entry.values[field.key]
    if (field.kind === 'link' && Array.isArray(value)) for (const id of value) links.add(id)
    // Count whole characters, even when a letter takes two places in a string.
    values[field.key] =
      field.kind === 'long_text' && typeof value === 'string' ? value.replace(/^(.{200}).+$/su, '$1…') : value
  }
  const { picture } = pictureOf(entry, type)
  const extra: Entry['extra'] = []
  if (picture) {
    const holds = (value: unknown) => Array.isArray(value) && value.includes(picture.id)
    const field = type.fields.find(each => !each.hidden && each.kind === 'file' && holds(entry.values[each.key]))
    if (field) values[field.key] = [picture.id]
    else {
      const own = entry.extra.find(each => each.kind === 'file' && holds(each.value))
      if (own) extra.push({ ...own, value: [picture.id] })
    }
  }
  return { values, files: picture ? [picture] : [], extra, linked: entry.linked.filter(each => links.has(each.id)) }
}

/** What the card of something found shows. Its formatted text was read to find words in, so it is left out here. */
function cardOf(type: StoredType, { values, linked, files, extra }: Entry): Carded {
  const of = (kind: Field['kind']) =>
    new Set(
      [
        ...type.fields.filter(each => each.kind === kind).map(each => values[each.key]),
        ...extra.filter(each => each.kind === kind).map(each => each.value),
      ].flat(),
    )
  const links = of('link')
  const shown = of('file')
  return {
    values: Object.fromEntries(
      Object.entries(values).filter(([key]) => type.fields.find(each => each.key === key)?.kind !== 'rich_text'),
    ),
    linked: linked.filter(each => links.has(each.id)),
    files: files.filter(each => shown.has(each.id)),
    extra,
  }
}

/** The words that something's title doesn't have. */
const missingIn = (title: string, text: string) =>
  plain(text)
    .split(/\s+/)
    .filter(each => each && !plain(title).includes(each))

/**
 * What other languages of some entries say, where only they have the words someone looks for.
 * Each language is read once, for all the entries that have the words in it.
 */
async function fromLanguages(
  db: Database,
  person: Person,
  entries: { entry: Entry; type: StoredType; words: string[] }[],
): Promise<Map<string, NonNullable<SearchResult['found']>>> {
  const quotes = new Map<string, NonNullable<SearchResult['found']>>()
  const some = entries.filter(each => each.type.languages)
  const of = (id: string) => some.find(each => each.entry.id === id)!
  const found = await otherWords(
    db,
    some.map(each => each.entry.id),
    [...new Set(some.flatMap(each => each.words))],
  )
  // Only what is shown: languages of the place, in fields that vary now.
  const shown = found.filter(
    ({ entry, language, field }) =>
      person.brand.languages.includes(language) &&
      of(entry).type.fields.some(each => each.id === field && each.perLanguage && !each.hidden),
  )
  for (const language of person.brand.languages) {
    const ids = [...new Set(shown.filter(each => each.language === language).map(each => each.entry))]
    const left = ids.filter(each => !quotes.has(each))
    if (!left.length) continue
    // Fields have IDs of their own, so those of several types can be read together.
    const varies = left.flatMap(id =>
      of(id)
        .type.fields.filter(each => each.perLanguage)
        .map(each => each.id),
    )
    const at = { key: language, varies }
    for (const stored of await readMany(db, person.brand.id, left, true, at)) {
      const { type, words } = of(stored.id)
      const [own, mine] = partIn(type, stored, at)
      const title = type.fields.find(each => each.title)
      const called = title ? String(mine.own[title.id] ?? '') : ''
      const quote = words.some(each => plain(called).includes(each))
        ? { field: title!.name, text: called }
        : whereIn(own, show(person, own, mine, { targets: [], files: [] }), words, person.brand.timeZone)
      if (quote) quotes.set(stored.id, { ...quote, language })
    }
  }
  return quotes
}

/** What the logs of some entries say about the words someone looks for. */
async function fromLog(
  db: Database,
  person: Person,
  entries: { entry: Entry; type: StoredType; words: string[] }[],
): Promise<Map<string, NonNullable<SearchResult['found']>>> {
  const quotes = new Map<string, NonNullable<SearchResult['found']>>()
  if (!entries.length) return quotes
  const words = [...new Set(entries.flatMap(each => each.words))]
  const running = entries.flatMap(({ type }) => type.fields.filter(each => each.running && !each.hidden))
  const options = running.flatMap(field => words.flatMap(word => optionsWith(field, word)))
  const hidden = entries.flatMap(({ type }) => type.fields.filter(each => each.hidden).map(each => each.id))
  const ids = entries.map(each => each.entry.id)
  for (const item of await itemsWith(db, person.brand.id, ids, { words, options: [...new Set(options)], hidden })) {
    const { entry, type, words } = entries.find(each => each.entry.id === item.entry)!
    const extras = entry.extra as unknown as StoredType['fields']
    const field = [...type.fields, ...extras].find(each => each.id === item.field)
    const value = field && item.value !== undefined ? inWords(item.value, field, person.brand.timeZone) : ''
    const read = (text: string) => (field ? text : inWords(text, { kind: 'rich_text' } as Field, ''))
    const said = [value, read(item.text)].filter(Boolean).join('\n')
    // Or what a translation of it says, in a language of the place.
    const ways = [
      { said, language: undefined },
      ...Object.entries(item.translations ?? {})
        .filter(([code, parts]) => person.brand.languages.includes(code) && parts.text)
        .map(([language, parts]) => ({ said: read(parts.text!), language })),
    ]
    const found = ways.flatMap(each => {
      const word = words.find(one => plain(each.said).includes(one))
      return word ? [{ ...each, word }] : []
    })[0]
    if (!found || quotes.has(item.entry)) continue
    quotes.set(item.entry, {
      ...(field ? { field: field.name } : {}),
      text: nearby(found.said, found.word),
      ...(found.language ? { language: found.language } : {}),
    })
  }
  return quotes
}

/** The first place, apart from its title, that has one of the words that the title doesn't. */
function whereIn(
  { fields }: StoredType,
  { values, extra }: Entry,
  missing: string[],
  zone: string,
): SearchResult['found'] {
  if (!missing.length) return undefined
  const places = [
    // Those that were removed have no value here.
    ...fields.filter(each => !each.title).map(each => ({ field: each, value: values[each.key] })),
    ...extra.map(each => ({
      field: { ...each, options: [] } as unknown as StoredType['fields'][number],
      value: each.value,
    })),
  ]
  for (const { field, value } of places) {
    if (value === undefined || field.kind === 'link' || field.kind === 'file') continue
    const said = inWords(value, field, zone)
    const digits = field.kind === 'phone' ? rules.phone.sort!(value) : ''
    const word = missing.find(each => plain(said).includes(each) || digits.includes(each))
    if (word) return { field: field.name, text: nearby(said, word) }
  }
  return undefined
}

/** A few words on either side of the one that was found. */
function nearby(text: string, word: string) {
  const all = text.split(/\s+/).filter(Boolean)
  const at = Math.max(
    all.findIndex(each => plain(each).includes(word)),
    0,
  )
  const from = Math.max(at - 6, 0)
  const part = all.slice(from, from + 18).join(' ')
  return `${from ? '… ' : ''}${part.slice(0, 200)}${part.length > 200 || all.length > from + 18 ? ' …' : ''}`
}
