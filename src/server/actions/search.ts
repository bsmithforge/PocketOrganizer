// Searching all entries for some words, and saying where in each they are.

import { pictureOf, summaryOf } from '../../shared/cards.ts'
import type { Carded, Entry, SearchResult } from '../../shared/entries.ts'
import { inWords, rules } from '../../shared/fields/index.ts'
import { plain } from '../../shared/keys.ts'
import type { Field } from '../../shared/types.ts'
import type { Person } from '../access.ts'
import type { Database } from '../data/database.ts'
import { readMany, searchTitles } from '../data/entries.ts'
import { findWords, otherWords } from '../data/find.ts'
import { optionsWith } from '../data/find-parts.ts'
import { itemsWith } from '../data/log.ts'
import { listTypes, type StoredType } from '../data/types.ts'
import type { Tools } from '../tools.ts'
import { partIn, seenTypes, show } from './entries.ts'
import { around, showMany } from './find.ts'
import { type Page, readPage, writePlace, wrongPlace } from './page.ts'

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
export function shortCard(type: StoredType, entry: Entry): Carded {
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
  const asked = { words, options: [...new Set(options)], hidden, seen: seenTypes(person) }
  for (const item of await itemsWith(db, person.brand.id, ids, asked)) {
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
