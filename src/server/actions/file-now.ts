// What a file of an entry holds, as the app keeps it now: in one language, or in every language at once.

import { localTime } from '../../shared/fields/date.ts'
import { isEmpty } from '../../shared/fields/index.ts'
import type { Channel } from '../../shared/sending.ts'
import { takes } from '../../shared/sending.ts'
import { entriesIn } from '../../shared/text/links.ts'
import { onlyWords } from '../../shared/text/unseen.ts'
import type { LanguageFiles } from '../../shared/types.ts'
import { levelFor, type Person } from '../access.ts'
import { entriesNamed } from '../data/as-file.ts'
import type { Database } from '../data/database.ts'
import type { StoredEntry } from '../data/entries.ts'
import { describeFiles } from '../data/files.ts'
import { type InLanguage, mainLanguage } from '../data/languages.ts'
import { logsOf, type StoredItem } from '../data/log.ts'
import { listChannels, releasesOf, type StoredRelease } from '../data/sending.ts'
import { sendsOf } from '../data/sends.ts'
import type { StoredType } from '../data/types.ts'
import type { EntryState, ExtraState, Part } from '../markdown/form.ts'
import { knownFrom } from '../markdown/known.ts'
import { ownShape } from '../markdown/shape.ts'
import { type Context, whenOut } from '../markdown/values.ts'
import { openEntry, storedValue } from './entries.ts'
import { fieldsOf, isUnseenItem } from './log.ts'
import { gridFrom, keyOf, rowsOf } from './sending.ts'

export type Opened = Awaited<ReturnType<typeof openEntry>>

export const codeOf = (type: StoredType, at: InLanguage) => (at.key === mainLanguage ? type.language : at.key)

/** Everything a file of an entry holds for this person, in one language, as the app keeps it now. */
export async function nowOf(db: Database, person: Person, { entry, type, at }: Opened) {
  return (await nowOfMany(db, person, type, at, [entry])).get(entry.id)!
}

/**
 * The same for many entries of one type, each read in one language with its texts, in as many queries as for one.
 * The channels can be given, so that they are read once for a whole export.
 */
export async function nowOfMany(
  db: Database,
  person: Person,
  type: StoredType,
  at: InLanguage,
  entries: StoredEntry[],
  given?: { channels: Channel[] },
) {
  const brand = person.brand.id
  const zone = person.brand.timeZone
  const code = codeOf(type, at)
  const holdsShared = at.key === mainLanguage
  const fields = type.fields.filter(each => !each.hidden && (holdsShared || each.perLanguage))
  const ids = entries.map(each => each.id)
  const hidden = type.fields.filter(each => each.hidden).map(each => each.id)
  const itemsBy = Map.groupBy(holdsShared ? await logsOf(db, brand, ids, hidden) : [], each => each.entry)
  const sending = type.sending && rowsOf(person, type).includes(code)
  const channels = sending ? (given?.channels ?? (await listChannels(db, brand))) : []
  const releasesBy = sending ? await releasesOf(db, ids) : new Map<string, StoredRelease[]>()
  const sendsBy = Map.groupBy(sending ? await sendsOf(db, ids) : [], each => each.entry)

  // What may be named: only the entries this person can see.
  const pointedAt = entries.flatMap(entry => [
    ...Object.values(entry.links).flat(),
    ...(itemsBy.get(entry.id) ?? []).flatMap(each => each.links),
    ...Object.values(entry.texts).flatMap(entriesIn),
  ])
  const named = await entriesNamed(db, brand, { ids: [...new Set(pointedAt)], names: [] })
  const names = new Map(named.filter(each => levelFor(person, each.type) !== 'none').map(each => [each.id, each.name]))
  const fileIds = entries.flatMap(entry => [
    ...Object.values(entry.files).flat(),
    ...(itemsBy.get(entry.id) ?? []).flatMap(each => each.files),
  ])
  const files = new Map((await describeFiles(db, fileIds)).map(each => [each.id, each.name]))

  const found = new Map<
    string,
    { part: Part; state: EntryState; own: ExtraState[]; items: StoredItem[]; channels: Channel[] }
  >()
  for (const entry of entries) {
    const items = itemsBy.get(entry.id) ?? []
    const releases = releasesBy.get(entry.id) ?? []
    const sends = sendsBy.get(entry.id) ?? []
    const visible = (ids: string[] = []) => ids.filter(id => names.has(id))

    // A link in a text to what they can't see is only its words, as on the page.
    const words = (text: string) => onlyWords(text, id => names.has(id))
    const values: EntryState['values'] = {}
    for (const field of type.fields.filter(each => !each.hidden)) {
      const stored = storedValue(field, entry)
      const value =
        field.kind === 'link'
          ? visible(stored as string[] | undefined)
          : field.kind === 'rich_text' && typeof stored === 'string'
            ? words(stored)
            : stored
      if (!isEmpty(value)) values[field.id] = value
    }
    // Only the file of the first language lists them, but any may have one of them at its top.
    const own = entry.extra.map((each): ExtraState => {
      const value =
        each.kind === 'link' ? visible(entry.links[each.id]) : each.kind === 'file' ? entry.files[each.id] : each.value
      const translations = Object.fromEntries(
        Object.entries(each.translations ?? {}).flatMap(([language, parts]) =>
          parts.value ? [[language, parts.value]] : [],
        ),
      )
      return {
        id: each.id,
        name: each.name,
        kind: each.kind,
        ...(each.unit ? { unit: each.unit } : {}),
        ...(each.running ? { running: true } : {}),
        ...(isEmpty(value) ? {} : { value }),
        ...(Object.keys(translations).length ? { translations } : {}),
      }
    })
    const known = fieldsOf(type, entry)
    const log: EntryState['log'] = items.flatMap(item => {
      const field = item.field ? known.find(each => each.id === item.field) : undefined
      // Left out of the file and of the copy, so a file never offers to take it out either.
      if ((item.field && !field) || isUnseenItem(item, entry.id, known, id => names.has(id))) return []
      const value = field?.kind === 'link' ? visible(item.links) : field?.kind === 'file' ? item.files : item.value
      const inText = entriesIn(item.text)
      const said = (text: string) => (field ? text : words(text))
      const translations = Object.fromEntries(
        Object.entries(item.translations ?? {}).flatMap(([language, parts]) =>
          parts.text ? [[language, said(parts.text)]] : [],
        ),
      )
      return [
        {
          id: item.id,
          marker: item.marker,
          at: whenOut(item.at, item.day, zone),
          by: item.writer ?? item.added.by.name,
          ...(field ? { field: field.id } : {}),
          ...(isEmpty(value) ? {} : { value }),
          text: said(item.text),
          links: field ? [] : visible(item.links).filter(id => !inText.includes(id)),
          ...(Object.keys(translations).length ? { translations } : {}),
        },
      ]
    })
    const key = keyOf(type, code)
    const grid = sending ? gridFrom(type, rowsOf(person, type), channels, entry.added.at, releases) : undefined
    const cells: EntryState['cells'] = (grid?.channels ?? []).flatMap(channel => {
      const where = channels.find(each => each.id === channel)!
      if (!takes(where, code)) return []
      const release = grid!.releases.find(each => each.channel === channel && each.language === code)
      return [
        {
          channel,
          going: release?.going ?? true,
          planned: release?.planned
            ? release.planned.at
              ? localTime(release.planned.at, zone)
              : release.planned.day
            : null,
          hold: release?.hold ?? false,
          text: release?.text ?? null,
          marker: release?.marker ?? 0,
          sent: sends
            .filter(each => each.language === key && each.channel === channel)
            .map(each => ({
              id: each.id,
              at: localTime(each.at, zone),
              by: each.writer ?? each.added.by.name,
              link: each.link,
              note: each.note,
            })),
        },
      ]
    })
    const context: Context = { zone, code, first: type.language, names, ids: knownFrom(), files }
    const part: Part = {
      shape: ownShape,
      type: { key: type.key, languages: type.languages, fields: type.fields },
      entry: { id: entry.id, key: entry.key },
      fields,
      holdsShared,
      channels,
      context,
    }
    const state: EntryState = { values, extra: holdsShared ? own : [], log, cells }
    found.set(entry.id, { part, state, own, items, channels })
  }
  return found
}

export type Now = Awaited<ReturnType<typeof nowOf>>

type Pointing = Pick<EntryState, 'values' | 'extra'>

/** Every entry that what was kept of one leads to, to look them all up at once. */
export const pointedBy = (type: StoredType, { values, extra }: Pointing): string[] => [
  ...type.fields.flatMap(({ id, kind }) =>
    kind === 'link'
      ? ((values[id] as string[] | undefined) ?? [])
      : kind === 'rich_text'
        ? entriesIn((values[id] as string | undefined) ?? '')
        : [],
  ),
  ...extra.flatMap(each => (each.kind === 'link' ? ((each.value as string[] | undefined) ?? []) : [])),
]

/**
 * What was kept of an entry as this person would have it, in the form nowOf gives, since someone else may have brought
 * it in. A link to what they can't see is left out, and in a text it is only its words.
 */
export function asSeen<T extends Pointing>(type: StoredType, state: T, isSeen: (id: string) => boolean): T {
  const seen = (kind: string | undefined, value: unknown) => {
    const left =
      kind === 'link'
        ? (value as string[]).filter(isSeen)
        : kind === 'rich_text'
          ? onlyWords(value as string, isSeen)
          : value
    return isEmpty(left) ? undefined : left
  }
  const values = Object.entries(state.values).flatMap(([id, value]) => {
    const left = seen(type.fields.find(each => each.id === id)?.kind, value)
    return left === undefined ? [] : [[id, left]]
  })
  const extra = state.extra.map(({ value, ...each }) => {
    const left = value === undefined ? undefined : seen(each.kind, value)
    return left === undefined ? each : { ...each, value: left }
  })
  return { ...state, values: Object.fromEntries(values), extra }
}

/**
 * How this type's entries are written as files. Every language in one file names a group for each language after
 * the first, so it gives way to one file for each language when a field is called like one.
 */
export function layoutOf(type: StoredType, person: Person): LanguageFiles {
  if (!type.languages || type.languageFiles !== 'first_language_first') return 'each_language'
  const others = othersOf(type, person)
  return type.fields.some(each => !each.hidden && others.includes(each.key)) ? 'each_language' : 'first_language_first'
}

/** The codes of the languages after the first that a type with languages may be written in. */
export const othersOf = (type: StoredType, person: Person) =>
  type.languages ? person.brand.languages.filter(each => each !== type.language) : []

/** One language of an entry in a file with every language: what is there now, and where it is kept. */
export interface Side {
  code: string
  opened: Opened
  now: Now
}

/** Every language of an entry, the first first, as the app keeps each now. */
export async function everyLanguageOf(db: Database, person: Person, first: Opened, needed: 'view' | 'edit') {
  const sides: Side[] = [{ code: first.type.language, opened: first, now: await nowOf(db, person, first) }]
  for (const code of othersOf(first.type, person)) {
    const opened = await openEntry(db, person, first.entry.id, needed, code)
    sides.push({ code, opened, now: await nowOf(db, person, opened) })
  }
  return sides
}
