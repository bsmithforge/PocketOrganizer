// Reading and writing entries.

import { atLeast, type Level } from '../../shared/access.ts'
import {
  type Entry,
  type ExtraField,
  isTranslatable,
  type Last,
  type LinkBack,
  type Linked,
  sessionMinutes,
  type Values,
} from '../../shared/entries.ts'
import { type Problem, Refused } from '../../shared/errors.ts'
import { findOption } from '../../shared/fields/choice.ts'
import { isEmpty } from '../../shared/fields/index.ts'
import { startValue } from '../../shared/fields/start.ts'
import type { FileInfo } from '../../shared/files.ts'
import { freeKey, isEntryKey, makeKey, plain } from '../../shared/keys.ts'
import { same } from '../../shared/same.ts'
import { onlyWords } from '../../shared/text/unseen.ts'
import { levelFor, notFound, type Person } from '../access.ts'
import { record } from '../data/activity.ts'
import { save } from '../data/database.ts'
import {
  addEntry,
  changeEntry,
  copyEntry,
  findEntry,
  findOnce,
  type Held,
  linksTo,
  nameEntries,
  type StoredEntry,
  similarKeys,
  type Writing,
} from '../data/entries.ts'
import { describeFiles } from '../data/files.ts'
import { addRevision, contentOf, filesWritten, goOnWith, lastRevision } from '../data/history.ts'
import { fieldsWritten, type InLanguage, inMain, mainLanguage } from '../data/languages.ts'
import { addItems, clearRecords, lastOf, newestOf, nothing } from '../data/log.ts'
import { putAt } from '../data/order.ts'
import { listTypes, type StoredType } from '../data/types.ts'
import { placeOf } from '../data/values.ts'
import type { Tools } from '../tools.ts'
import { type Aside, putAside } from './aside.ts'
import { reprint } from './copy.ts'
import { checkValues, isIn, type ValuesInput } from './entry-check.ts'
import { placeAfter } from './order.ts'
import { findType } from './types.ts'

type Db = Tools['db']

export interface EntryInput extends ValuesInput {
  key?: string | undefined
}

/** The code of a language, as someone asks for it. Without one, the language the type was first written in. */
export type Asked = string | undefined

export async function oneEntry({ db }: Pick<Tools, 'db'>, person: Person, id: string, asked?: Asked): Promise<Entry> {
  const { entry, type, at } = await openEntry(db, person, id, 'view', asked)
  const lasts = await lastOf(db, person.brand.id, [id], seenTypes(person), linkFields(type, [entry]))
  const targets = await nameEntries(db, person.brand.id, linksOf(type, entry), otherThanFirst(at))
  const files = await describeFiles(db, filesOf(type, entry))
  const shown = show(person, type, entry, { targets, files }, lasts.get(id))
  if (!type.languages) return shown
  const varies = type.fields.filter(each => each.perLanguage).map(each => each.id)
  const fields = (await fieldsWritten(db, [id], varies)).get(id) ?? new Map<string, Set<string>>()
  const written = new Set(fields.keys())
  // Text that this entry has for itself counts too.
  for (const each of entry.extra) for (const code of Object.keys(each.translations ?? {})) written.add(code)
  const shownFields = new Set(type.fields.filter(each => each.perLanguage && !each.hidden).map(each => each.id))
  const others = person.brand.languages.filter(each => each !== type.language)
  return {
    ...inOther(type, entry, shown, at),
    language: codeOf(type, at),
    translated: person.brand.languages.filter(each => written.has(each)),
    written: Object.fromEntries(
      others.map(code => [code, [...(fields.get(code) ?? [])].filter(each => shownFields.has(each)).length]),
    ),
  }
}

/** The code of a language other than the first, to name linked entries in. */
export const otherThanFirst = (at: InLanguage) => (at.key === mainLanguage ? undefined : at.key)

/**
 * An entry as it is in another language. Text that it has for itself shows its translation there, and
 * a title that isn't written there yet is that of the first language, which it then names.
 */
export function inOther(type: StoredType, entry: StoredEntry, shown: Entry, at: InLanguage): Entry {
  if (at.key === mainLanguage) return shown
  const title = type.fields.find(each => each.title)
  const isFirst = title !== undefined && isEmpty(entry.own[title.id])
  return {
    ...shown,
    extra: shown.extra.map(each => translationOf(each, at.key)),
    ...(isFirst ? { titleIn: type.language } : {}),
  }
}

/** In another language, text that an entry has for itself shows its translation there. */
function translationOf(field: ExtraField, code: string): ExtraField {
  if (!isTranslatable(field)) return field
  const { value: _, ...rest } = field
  const value = field.translations?.[code]?.value
  return value === undefined ? rest : { ...rest, value }
}

/**
 * Finds an entry this person can see, in the language they asked for. What is in the trash is only for
 * those who can bring it back. Anyone else gets the same answer as for an entry that doesn't exist.
 * It also gives the entry in the first language, which had to be read anyway.
 */
export async function openEntry(db: Db, person: Person, id: string, needed: Level, asked?: Asked) {
  const first = await findEntry(db, person.brand.id, id)
  const level = first ? levelFor(person, first.type) : 'none'
  if (!first || level === 'none' || (first.trashed && level !== 'edit')) throw notFound()
  if (!atLeast(level, needed))
    throw new Refused({ code: 'not_allowed', message: 'You can look at this, but not change it.' })
  const [type] = await listTypes(db, person.brand.id, first.type)
  const at = languageIn(person, type!, asked)
  const entry = at.key === mainLanguage ? first : (await findEntry(db, person.brand.id, id, at))!
  return { entry, type: type!, at, main: first }
}

/** Where a type keeps the language someone asked for. */
export function languageIn(person: Person, type: StoredType, asked: Asked): InLanguage {
  if (asked === undefined || asked === type.language) return inMain
  const wrong = (message: string) => new Refused({ code: 'invalid_value', field: 'language', message })
  if (!person.brand.languages.includes(asked)) throw wrong(`There is no language "${asked}" here.`)
  if (!type.languages) throw wrong(`"${type.plural}" are written in one language.`)
  return { key: asked, varies: type.fields.filter(each => each.perLanguage).map(each => each.id) }
}

const codeOf = (type: StoredType, at: InLanguage) => (at.key === mainLanguage ? type.language : at.key)

/** What a language has of its own: the fields that vary, and nothing that all languages share. */
export function partIn(type: StoredType, entry: StoredEntry, at: InLanguage): [StoredType, StoredEntry] {
  if (at.key === mainLanguage) return [type, entry]
  const own = <T>(record: Record<string, T>) =>
    Object.fromEntries(Object.entries(record).filter(([field]) => at.varies.includes(field)))
  return [
    { ...type, fields: type.fields.filter(each => at.varies.includes(each.id)) },
    { ...entry, shared: {}, extra: [], texts: own(entry.texts), links: own(entry.links), files: own(entry.files) },
  ]
}

/** Leaves out fields that were removed, and texts that weren't read. */
const shownIn = ({ fields }: StoredType, { extra, texts }: StoredEntry) => [
  ...fields.filter(each => !each.hidden && (each.kind !== 'rich_text' || each.id in texts)),
  ...extra,
]
/** Everything an entry links to, and every file it shows. */
/** The fields of these entries that hold links, by ID. */
export const linkFields = (type: StoredType, entries: StoredEntry[]) =>
  [...type.fields, ...entries.flatMap(each => each.extra)].flatMap(each => (each.kind === 'link' ? [each.id] : []))
export const linksOf = (type: StoredType, entry: StoredEntry) => [
  ...new Set(shownIn(type, entry).flatMap(each => entry.links[each.id] ?? [])),
]
export const filesOf = (type: StoredType, entry: StoredEntry) => [
  ...new Set(shownIn(type, entry).flatMap(each => entry.files[each.id] ?? [])),
]
export const markerOf = ({ markers }: StoredEntry) => markers.join('-')

/**
 * An entry as this person may see it. The targets are what it links to, and maybe what others link to,
 * and the same goes for files. Then when something was last added to its log, by field.
 */
export function show(
  person: Person,
  type: StoredType,
  entry: StoredEntry,
  { targets, files }: { targets: Linked[]; files: FileInfo[] },
  lasts = new Map<string, Last>(),
): Entry {
  const ids = new Set(linksOf(type, entry))
  const shown = new Set(filesOf(type, entry))
  const seen = targets.filter(each => ids.has(each.id) && levelFor(person, each.type) !== 'none')
  const isSeen = isIn(seen)
  const values: Values = {}
  const last: Entry['last'] = {}
  const note = lasts.get('')
  for (const field of type.fields) {
    const { id, key, kind, hidden, running } = field
    const stored = storedValue(field, entry)
    const value =
      kind === 'link'
        ? linkValue(entry.links[id], seen)
        : kind === 'rich_text' && typeof stored === 'string'
          ? onlyWords(stored, isSeen)
          : stored
    if (hidden) continue
    if (value !== undefined) values[key] = value
    if (running && lasts.has(id)) last[key] = lasts.get(id)!
  }
  return {
    id: entry.id,
    type: entry.type,
    key: entry.key,
    title: entry.title,
    values,
    extra: entry.extra.map(each => {
      const value =
        each.kind === 'link'
          ? linkValue(entry.links[each.id], seen)
          : each.kind === 'file'
            ? entry.files[each.id]
            : each.value
      const last = lasts.get(each.id)
      return { ...each, ...(value === undefined ? {} : { value }), ...(last ? { last } : {}) }
    }),
    last,
    ...(note ? { lastNote: note } : {}),
    linked: seen,
    files: files.filter(each => shown.has(each.id)),
    marker: markerOf(entry),
    added: entry.added,
    changed: entry.changed,
    ...(entry.trashed ? { trashed: entry.trashed } : {}),
  }
}

/** What a field of the type holds, as it is stored: the IDs of what it links to, and of its files. */
export function storedValue(field: StoredType['fields'][number], entry: Held): unknown {
  // Another language keeps what a field said there when it stopped varying, which isn't shown meanwhile.
  const place = placeOf(field)
  return field.kind === 'link'
    ? entry.links[field.id]
    : field.kind === 'file'
      ? entry.files[field.id]
      : place === 'texts'
        ? entry.texts[field.id]
        : (place === 'versions' ? entry.own : entry.shared)[field.id]
}

/** The entries a field links to that this person can see. The rest are left out, as if the field didn't hold them. */
export function linkValue(ids: string[] = [], seen: Linked[]) {
  const shown = ids.filter(id => seen.some(each => each.id === id))
  return shown.length ? [...new Set(shown)] : undefined
}

/**
 * The answer to an earlier try may have been lost on its way, and then the same "once" gives what that try added.
 * Sent with anything else, it is refused rather than given what someone else added.
 */
export const usedOnce = () =>
  new Refused({ code: 'already_exists', field: 'once', message: 'Something else was added with this "once".' })

const refuse = (problems: Problem[]) => {
  if (problems.length) throw new Refused(...(problems as [Problem]))
}

export async function makeEntry(
  { db }: Tools,
  person: Person,
  { type: id, once, ...input }: EntryInput & { type: string; once?: string | undefined },
): Promise<Entry> {
  return save(db, async db => {
    const type = await findType(db, person, id, 'edit')
    const earlier = once && (await findOnce(db, person.brand.id, once))
    if (earlier && earlier.by !== person.id) throw usedOnce()
    if (earlier) return oneEntry({ db }, person, earlier.id)

    const sent = new Set(Object.keys(input.values))
    const starts = type.fields
      .filter(each => !each.hidden && !sent.has(each.id) && !sent.has(each.key))
      .map(each => [each.id, startValue(each, person.brand.timeZone)])
      .filter(([, value]) => value !== undefined)
    const values = { ...Object.fromEntries(starts), ...input.values }
    const { change, problems } = await checkValues(db, person, type, { ...input, values }, undefined)
    const key = await chooseKey(db, type, input.key, titleOf(type, change), undefined, problems)
    refuse(problems)
    const writing = { ...change, key, keyFollows: input.key === undefined }
    const made = await addEntry(db, person.brand.id, type, writing, { by: person.id, once })
    const at = new Date().toISOString()
    const running = [...type.fields, ...change.extra].filter(each => each.running)
    const first = running
      .map(field => ({ field, ...saidIn(change, field.id) }))
      .filter(each => each.value !== undefined || each.links.length || each.files.length)
      .map(each => ({ ...each, entry: made, at, day: null, text: '', by: person.id, on: at }))
    await addItems(db, person.brand.id, first)
    await addRevision(db, person.brand.id, { entry: made, number: 1, kind: 'added', by: person.id })
    const about = { brand: person.brand.id, user: person.id, subject: made, details: { type: id } }
    await record(db, { action: 'entry_added', ...about })
    return oneEntry({ db }, person, made)
  })
}

/** A copy of an entry, to start another like it. Its log, history and sends stay with the original. */
export async function duplicate(
  { db }: Tools,
  person: Person,
  id: string,
  { once }: { once?: string | undefined },
): Promise<Entry> {
  return save(db, async db => {
    const { entry, type } = await openEntry(db, person, id, 'edit')
    if (entry.trashed) throw inTrash()
    const earlier = once && (await findOnce(db, person.brand.id, once))
    if (earlier && earlier.by !== person.id) throw usedOnce()
    if (earlier) return oneEntry({ db }, person, earlier.id)
    const key = await chooseKey(db, type, undefined, entry.title, undefined, [])
    const made = await copyEntry(db, person.brand.id, id, { key, by: person.id, once })
    // Its running fields start from what they say now, as those of a new entry do.
    const at = new Date().toISOString()
    const first = [...type.fields, ...entry.extra]
      .filter(each => each.running)
      .map(field => ({ field, ...saidIn(entry, field.id) }))
      .filter(each => each.value !== undefined || each.links.length || each.files.length)
      .map(each => ({ ...each, entry: made, at, day: null, text: '', by: person.id, on: at }))
    await addItems(db, person.brand.id, first)
    await addRevision(db, person.brand.id, { entry: made, number: 1, kind: 'added', by: person.id })
    // A copy hasn't been through the steps of the original, so it starts at the first.
    const steps: Record<string, string> = {}
    for (const field of type.fields) {
      const start = field.options?.find(each => !each.hidden)
      if (field.kind !== 'choice' || !field.steps || field.hidden || !start) continue
      const value = entry.shared[field.id]
      if (value !== undefined && value !== null && value !== start.id) steps[field.key] = start.id
    }
    if (Object.keys(steps).length) {
      const { marker } = await oneEntry({ db }, person, made)
      await changeOne(db, person, made, { marker, values: steps, extra: [] }, { adding: true })
    }
    const about = { brand: person.brand.id, user: person.id, subject: made, details: { type: type.id, from: id } }
    await record(db, { action: 'entry_added', ...about })
    return oneEntry({ db }, person, made)
  })
}

/** What a running field says, without its history. */
const saidIn = ({ shared, extra, links, files }: Pick<Writing, 'shared' | 'extra' | 'links' | 'files'>, id: string) => {
  const value = shared[id] ?? extra.find(each => each.id === id)?.value
  return { ...(value === undefined ? {} : { value }), links: links[id] ?? [], files: files[id] ?? [] }
}

const isOver = (person: Person, by: string, at: string) =>
  by !== person.id || Date.now() - Date.parse(at) > sessionMinutes * 60_000

/** Whether someone starts to change an entry, instead of going on with it. */
export const startsSession = ({ changed }: StoredEntry, person: Person) => isOver(person, changed.by.id, changed.at)

/**
 * What one file, or one import, changed so far. All of it is one version of each entry, apart from what its writer wrote
 * just before, so that whatever a file replaces is kept.
 */
export type ByFile = Set<string>

/** Whether this is the first that a file changes there. */
export function isFirstOf(file: ByFile | undefined, ...at: string[]) {
  const key = at.join(' ')
  if (!file || file.has(key)) return false
  file.add(key)
  return true
}

export interface ChangeInput extends EntryInput {
  marker: string
  asides?: Aside[]
  language?: Asked
  /** What to add to fields that hold a list, and take out of them, by the key of the field. */
  add?: Record<string, string[]>
  remove?: Record<string, string[]>
  /** Where it goes on the boards of its type, as it moves to another lane: right after another entry, or first. */
  place?: { after: string | null } | undefined
}

export async function editEntry(
  { db }: Tools,
  person: Person,
  id: string,
  { place, ...input }: ChangeInput,
): Promise<Entry> {
  return save(db, async db => {
    const type = await changeOne(db, person, id, input)
    if (place) await putAt(db, person.brand.id, id, await placeAfter(db, person, type, id, place.after))
    return oneEntry({ db }, person, id, input.language)
  })
}

/**
 * Puts an entry right after another of its type on its boards, or first. It arranges the entry rather than
 * changing it, so it makes no version and tells no one, and the last one put somewhere is where it stays.
 */
export async function putEntry({ db }: Tools, person: Person, id: string, { after }: { after: string | null }) {
  await save(db, async db => {
    const { main } = await openEntry(db, person, id, 'edit')
    if (main.trashed) throw inTrash()
    await putAt(db, person.brand.id, id, await placeAfter(db, person, main.type, id, after))
  })
}

/** Changes an entry, inside a save. */
export async function changeOne(
  db: Db,
  person: Person,
  id: string,
  { marker, asides = [], language, add = {}, remove = {}, ...input }: ChangeInput,
  {
    adding = false,
    file,
    back,
  }: {
    adding?: boolean
    file?: ByFile | undefined
    /**
     * Only for Undo, which puts back what was there exactly: the links each field had, by its ID, counted as there
     * before, so that those this person can't see come back too. Never from a request.
     */
    back?: Record<string, string[]>
  } = {},
) {
  const { entry, type, at } = await openToChange(db, person, id, marker, language)
  const isFirst = at.key === mainLanguage
  const lists = listsIn(type, entry, input.values, { add, remove })
  const values = { ...input.values, ...lists.values }
  const before = back ? { ...entry, links: { ...entry.links, ...back } } : entry
  const { change, problems } = await checkValues(db, person, type, { ...input, values }, before, at, {
    exact: back !== undefined,
  })
  problems.unshift(...lists.problems)
  const newSession = startsSession(entry, person)
  const follows = entry.keyFollows && !newSession && input.key === undefined
  const title = titleOf(type, change)
  // The key is made from what it is called in the language it was first written in.
  const renamed = isFirst && follows && title !== entry.title
  const key =
    renamed || input.key !== undefined ? await chooseKey(db, type, input.key, title, entry, problems) : entry.key
  refuse(problems)

  const keyFollows = isFirst ? follows : entry.keyFollows && input.key === undefined
  const isChanged = await saveChange(db, person, type, entry, { ...change, key, keyFollows }, { at, adding, file })
  await putAside(db, person, type, entry, asides, at)
  // Writing is saved every few seconds, so it is only recorded once for each session, and once for each file.
  const about = { brand: person.brand.id, user: person.id, subject: id, details: { type: type.id } }
  if (isChanged && (isFirstOf(file, id) || newSession)) await record(db, { action: 'entry_changed', ...about })
  return type.id
}

const listKinds = new Set(['tags', 'choices', 'link'])

/** What fields that hold a list become, with what is added to them and without what is taken out. */
function listsIn(
  type: StoredType,
  entry: StoredEntry,
  given: Record<string, unknown>,
  { add, remove }: { add: Record<string, string[]>; remove: Record<string, string[]> },
) {
  const values: Record<string, unknown> = {}
  const problems: Problem[] = []
  for (const name of new Set([...Object.keys(add), ...Object.keys(remove)])) {
    const at = `values.${name}`
    const field = type.fields.find(each => !each.hidden && (each.id === name || each.key === name))
    if (!field) problems.push({ code: 'unknown_name', field: at, message: `There is no field called "${name}".` })
    else if (!listKinds.has(field.kind) || (field.kind === 'link' && !field.many))
      problems.push({ code: 'invalid_value', field: at, message: `"${field.name}" doesn't hold a list.` })
    else if (field.id in given || field.key in given || field.key in values)
      problems.push({ code: 'invalid_value', field: at, message: 'This field is there twice.' })
    else {
      // Choices can be given by name, and tags differ only in capitals and accents.
      const sameAs = (a: string) => (b: string) =>
        field.kind === 'tags' ? plain(a) === plain(b) : a === b || findOption(field, a)?.id === b
      const had = (storedValue(field, entry) as string[] | undefined) ?? []
      const kept = had.filter(each => !(remove[name] ?? []).some(gone => sameAs(gone)(each)))
      const added = (add[name] ?? []).filter(each => !kept.some(sameAs(each)))
      values[field.key] = [...kept, ...added]
    }
  }
  return { values, problems }
}

export const changed = () => new Refused({ code: 'changed', message: 'This has changed since you opened it.' })
export const inTrash = () => new Refused({ code: 'in_trash', message: 'This is in the trash. Restore it first.' })

/** Opens an entry, if it is still what this person has in front of them. */
export async function openToChange(db: Db, person: Person, id: string, marker: string, asked?: Asked) {
  const opened = await openEntry(db, person, id, 'edit', asked)
  if (opened.entry.trashed) throw inTrash()
  if (marker !== markerOf(opened.entry)) throw changed()
  return opened
}

/** Saves what is different, and keeps what it said before. Says whether anything was. */
export async function saveChange(
  db: Db,
  person: Person,
  type: StoredType,
  entry: StoredEntry,
  writing: Writing,
  {
    at = inMain,
    from,
    adding = false,
    file,
  }: {
    at?: InLanguage
    /** The end of the version that this brings back. */
    from?: string
    /** It is part of adding the entry, so it is kept with that, even when it moves a stage. */
    adding?: boolean
    /** The file or import that it is part of, which has a version of its own. */
    file?: ByFile | undefined
  } = {},
): Promise<boolean> {
  const isRenamed = writing.key !== entry.key
  const varies = new Set(type.fields.filter(each => each.perLanguage).map(each => each.id))
  const changedFields = [
    ...Object.entries(writing.texts).filter(([field, text]) => text !== (entry.texts[field] ?? '')),
    // What a text links to, and the files in it, only change along with the text.
    ...(['links', 'files'] as const).flatMap(each =>
      Object.entries(writing[each]).filter(
        ([field, ids]) => !(field in writing.texts) && !same(ids, entry[each][field] ?? []),
      ),
    ),
  ].map(([field]) => field)
  const isWritten = {
    shared:
      !same([writing.shared, writing.extra], [entry.shared, entry.extra]) ||
      changedFields.some(each => !varies.has(each)),
    own: !same(writing.own, entry.own) || changedFields.some(each => varies.has(each)),
  }
  const raises = { shared: isRenamed || isWritten.shared, own: isWritten.own }
  if (!raises.shared && !raises.own) return false
  // What all languages share is kept in the history of the first one, together with what that one says.
  const isFirst = at.key === mainLanguage
  const first = !isFirst && isWritten.shared ? await findEntry(db, person.brand.id, entry.id) : undefined
  const saved = await changeEntry(db, person.brand.id, type.fields, entry, writing, { by: person.id, raises, at })
  if (!saved) throw changed()
  await followExtra(db, person, entry, writing)

  // The key is an address, and not part of what someone wrote.
  if (!isWritten.shared && !isWritten.own) return true
  await reprint(db, type, { entries: [entry.id] })
  const sides: [string, StoredType, StoredEntry][] = isFirst
    ? [[mainLanguage, type, entry]]
    : [
        ...(isWritten.own ? [[at.key, ...partIn(type, entry, at)] as [string, StoredType, StoredEntry]] : []),
        ...(first ? [[mainLanguage, type, first] as [string, StoredType, StoredEntry]] : []),
      ]
  for (const [language, { fields }, before] of sides) {
    // What it said before this person started, kept once for all they write now.
    const last = await lastRevision(db, entry.id, language)
    // Moving to a new stage needs a point of its own in the story, even during one editing session.
    const moved = fields.some(({ id, kind, steps, perLanguage }) => {
      if (kind !== 'choice' || !steps || (perLanguage && language !== at.key)) return false
      const side = perLanguage ? 'own' : 'shared'
      return writing[side][id] !== before[side][id]
    })
    const goesOn =
      last &&
      (adding ||
        (file
          ? !isFirstOf(file, entry.id, language)
          : last.kind !== 'restored' && !from && !moved && !isOver(person, last.made_by, last.ended_at)))
    if (goesOn) await goOnWith(db, last.id)
    else
      await addRevision(db, person.brand.id, {
        ...{ entry: entry.id, language, number: (last?.number ?? 0) + 1, by: person.id },
        ...{
          kind: from ? 'restored' : 'changed',
          before: contentOf(before, fields),
          files: filesWritten(before, fields),
        },
        ...(from ? { from } : {}),
      })
  }
  return true
}

/** Starts the record of fields of its own that run from now on, and deletes those of removed ones. */
async function followExtra(db: Db, person: Person, before: StoredEntry, writing: Writing) {
  for (const { id } of before.extra)
    if (!writing.extra.some(each => each.id === id)) await clearRecords(db, { entry: before.id }, id, { by: person.id })
  for (const field of writing.extra) {
    if (!field.running || before.extra.some(each => each.id === field.id && each.running)) continue
    const links = { ...before.links, ...writing.links }
    const files = { ...before.files, ...writing.files }
    const now = saidIn({ ...writing, links, files }, field.id)
    const newest = (await newestOf(db, { entry: before.id }, field.id)).get(before.id) ?? nothing
    if (same(newest, now)) continue
    // What it said before has been so since the last change, or longer.
    const isOld = same(now, saidIn(before, field.id))
    const { at, by } = isOld ? before.changed : { at: new Date().toISOString(), by: person }
    const item = { ...now, entry: before.id, field, at, day: null, text: '', by: by.id, on: at }
    await addItems(db, person.brand.id, [item])
  }
}

const titleOf = ({ fields }: StoredType, { own }: Pick<Writing, 'own'>) =>
  (own[fields.find(each => each.title)!.id] as string | undefined) ?? ''

/** The key someone chose, or one made from the title. */
async function chooseKey(
  db: Db,
  type: StoredType,
  chosen: string | undefined,
  title: string,
  before: StoredEntry | undefined,
  problems: Problem[],
): Promise<string> {
  const key = chosen ?? (makeKey(title, '-') || type.key)
  const taken = await similarKeys(db, type.id, key, before?.id)
  if (chosen === undefined) return freeKey(key, taken, '-')
  if (!isEntryKey(chosen))
    problems.push({ code: 'invalid_value', field: 'key', message: 'A key has small letters, digits, - and _.' })
  else if (taken.includes(chosen))
    problems.push({ code: 'already_exists', field: 'key', message: 'Another entry has this key.' })
  return chosen
}

/** The IDs of the types this person can see, or of those among them that were asked for. */
export function seenTypes(person: Person, asked?: string[]) {
  const seen = person.types.map(each => each.id).filter(each => levelFor(person, each) !== 'none')
  return asked ? seen.filter(each => asked.includes(each)) : seen
}

export async function linkedFrom(
  { db }: Tools,
  person: Person,
  id: string,
  page: { after: string; limit: number },
): Promise<LinkBack[]> {
  await openEntry(db, person, id, 'view')
  const types = await listTypes(db, person.brand.id)
  const hidden = types.flatMap(each => each.fields.filter(field => field.hidden).map(field => field.id))
  return linksTo(db, person.brand.id, id, { types: seenTypes(person), hidden, ...page })
}
