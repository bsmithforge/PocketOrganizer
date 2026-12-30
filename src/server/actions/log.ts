// The log of an entry: adding notes and values, and correcting them without losing what they said.

import { type Problem, Refused } from '../../shared/errors.ts'
import { checkMoment, isDay, localTime, momentAt } from '../../shared/fields/date.ts'
import { isEmpty, rules } from '../../shared/fields/index.ts'
import { startValue } from '../../shared/fields/start.ts'
import { type Log, type LogItem, mostInLog, type Said } from '../../shared/log.ts'
import { same } from '../../shared/same.ts'
import { entriesIn, filesIn } from '../../shared/text/links.ts'
import { onlyWords, withUnseen } from '../../shared/text/unseen.ts'
import { checkTranslations, isTranslated, mergeTranslations, type Translations } from '../../shared/translations.ts'
import type { Field } from '../../shared/types.ts'
import { levelFor, needs, notFound, type Person } from '../access.ts'
import { type Action, type Activity, record, recordAll } from '../data/activity.ts'
import { forgetCopies } from '../data/as-file.ts'
import { save } from '../data/database.ts'
import { changeEntry, findEntry, forget, nameEntries, type StoredEntry, touchEntry } from '../data/entries.ts'
import { describeFiles } from '../data/files.ts'
import {
  addItems,
  changeItem,
  deleteItem,
  findItem,
  findItems,
  findOnce,
  newestOf,
  nothing,
  readLog,
  type Saying,
  type StoredEarlier,
  type StoredItem,
  setAllRemoved,
  setRemoved,
} from '../data/log.ts'
import { namesOf } from '../data/parts.ts'
import type { StoredType } from '../data/types.ts'
import type { Tools } from '../tools.ts'
import { reprint } from './copy.ts'
import { type ByFile, isFirstOf, linkValue, openEntry, seenTypes, startsSession, usedOnce } from './entries.ts'
import { checkLinks, checkOne, isIn, linksInText, lookIn, seenAmong } from './entry-check.ts'
import { checkFiles, filesInText, removeUnused } from './files.ts'
import { type Page, readPage, writePlace, wrongPlace } from './page.ts'

type Db = Tools['db']

/** A field of the type, or one that only this entry has. The API calls the first kind by its key. */
export const fieldsOf = ({ fields }: StoredType, { extra }: StoredEntry): (Field & { called: string })[] => [
  ...fields.filter(each => !each.hidden).map(each => ({ ...each, called: each.key })),
  ...extra.map(each => ({
    ...{ key: '', title: false, help: '', required: false, inList: false, hidden: false, many: true },
    perLanguage: false,
    shared: false,
    ...each,
    called: each.id,
  })),
]

export function findField(type: StoredType, entry: StoredEntry, name: string) {
  const all = fieldsOf(type, entry)
  const field = all.find(each => each.id === name) ?? all.find(each => each.called === name)
  if (!field)
    throw new Refused({ code: 'unknown_name', field: 'field', message: `There is no field called "${name}".` })
  return field
}

/** One page of the log, newest first: all of it, only the notes, or only one field. */
export async function logOf(
  { db }: Pick<Tools, 'db'>,
  person: Person,
  id: string,
  { field, notes, ...asked }: Page & { field?: string | undefined; notes: boolean },
): Promise<Log> {
  const { entry, type } = await openEntry(db, person, id, 'view')
  const only = notes ? null : field === undefined ? undefined : findField(type, entry, field).id
  const { after, limit } = readPage(asked)
  const [at, last] = after ?? []
  if (after && (after.length !== 2 || typeof at !== 'string' || typeof last !== 'string')) throw wrongPlace()
  const found = await readLog(db, person.brand.id, id, {
    only,
    hidden: type.fields.filter(each => each.hidden).map(each => each.id),
    seen: seenTypes(person),
    removed: levelFor(person, entry.type) === 'edit',
    after: after ? [at as string, last as string] : undefined,
    limit: limit + 1,
  })
  const items = found.slice(0, limit)
  const end = items.at(-1)
  return {
    ...(await showItems(db, person, type, entry, items)),
    next: found.length > limit && end ? writePlace([end.at, end.id]) : null,
  }
}

export async function showItems(
  db: Db,
  person: Person,
  type: StoredType,
  entry: StoredEntry,
  items: StoredItem[],
  /** Also one that says nothing to this person, such as the one they just changed. */
  { all = false } = {},
) {
  const ids = items.flatMap(each => [
    ...(each.entry === entry.id ? [] : [each.entry]),
    ...each.links,
    ...each.earlier.flatMap(one => one.links),
  ])
  const known = await nameEntries(db, person.brand.id, [...new Set(ids)])
  const seen = known.filter(each => levelFor(person, each.type) !== 'none')
  const isSeen = isIn(seen)
  const correctors = [...new Set(items.flatMap(each => each.earlier.map(one => one.by)))]
  const names = new Map((await namesOf(db, correctors)).map(each => [each.id, each.name]))
  const fields = fieldsOf(type, entry)
  // Whoever sees an item may open its files, also those it only had before.
  const files = await describeFiles(
    db,
    items.flatMap(each => [...each.files, ...each.earlier.flatMap(one => one.files ?? [])]),
  )

  const show = (item: StoredItem): LogItem => {
    const field = item.entry === entry.id ? fields.find(each => each.id === item.field) : undefined
    const say = ({
      at,
      day,
      value,
      text,
      translations,
      links,
      files: has = [],
    }: Omit<Saying, 'files'> & { files?: string[] }): Said => {
      // Something that was deleted for good may still be mentioned by what a note said before.
      const to = linkValue(
        links.filter(id => known.some(each => each.id === id)),
        seen,
      )
      const there = has.filter(id => files.some(each => each.id === id))
      const said = field?.kind === 'link' ? to : field?.kind === 'file' ? (there.length ? there : undefined) : value
      // A note is formatted, and a remark beside a value is only words already.
      const words = (text: string) => (field ? text : onlyWords(text, isSeen))
      return {
        at: day ?? at,
        ...(said === undefined ? {} : { value: said }),
        text: words(text),
        ...(translations ? { translations: inEach(translations, words) } : {}),
        links: field ? [] : (to ?? []),
      }
    }
    const { id, marker, added, removed, earlier, writer } = item
    return {
      id,
      ...say(item),
      ...(field ? { field: field.called } : {}),
      added,
      ...(writer ? { writer } : {}),
      earlier: earlier.map(each => ({
        ...say(each),
        corrected: { at: each.on, by: { id: each.by, name: names.get(each.by) ?? '' } },
      })),
      marker,
      ...(removed ? { removed } : {}),
      ...(item.entry === entry.id ? {} : { from: seen.find(each => each.id === item.entry)! }),
    }
  }
  return {
    items: items.filter(each => all || !isUnseenItem(each, entry.id, fields, isSeen)).map(show),
    linked: seen,
    files,
  }
}

/**
 * Whether an item of the log is a value of a link field that leads only to what this person can't see. It says nothing
 * to them, as in the history, so the log, the story and the entry's file all leave it out, with its remark.
 */
export const isUnseenItem = (
  item: Pick<StoredItem, 'entry' | 'field' | 'links'>,
  entry: string,
  fields: Pick<Field, 'id' | 'kind'>[],
  isSeen: (id: string) => boolean,
) =>
  item.entry === entry &&
  fields.find(each => each.id === item.field)?.kind === 'link' &&
  item.links.length > 0 &&
  !item.links.some(isSeen)

export interface SayingInput {
  /** A moment, or only a day. Now, if it is left out. */
  at?: string | undefined
  value?: unknown
  text?: string | undefined
  translations?: Translations | undefined
  links?: string[] | undefined
  /** Only for a note that comes with an entry brought in from a file: who wrote it there. Never from a request. */
  writer?: string | undefined
}

interface Opened {
  entry: StoredEntry
  type: StoredType
  now: string
}

/** Opens an entry to change its log. Nobody else can change it until the save is done. */
async function open(db: Db, person: Person, id: string, file?: ByFile): Promise<Opened> {
  const { entry: before } = await openEntry(db, person, id, 'edit')
  const now = new Date().toISOString()
  await touchEntry(db, person.brand.id, id, person.id, now)
  // Read again, because someone else may have been faster.
  const { entry, type } = await openEntry(db, person, id, 'edit')
  if (entry.trashed) throw new Refused({ code: 'in_trash', message: 'This is in the trash. Restore it first.' })
  if (isFirstOf(file, id) || startsSession(before, person)) await note(db, person, 'entry_changed', entry)
  return { entry, type, now }
}

/** Runs one change to the log, and gives back the item that it was about. */
const change = (
  { db }: Tools,
  person: Person,
  id: string,
  work: (db: Db, opened: Opened) => Promise<string>,
): Promise<LogItem> =>
  save(db, async db => {
    const opened = await open(db, person, id)
    const item = (await findItem(db, person.brand.id, id, await work(db, opened)))!
    return (await showItems(db, person, opened.type, opened.entry, [item], { all: true })).items[0]!
  })

const note = (db: Db, person: Person, action: Action, { id, type }: StoredEntry, item?: string) =>
  record(db, { action, brand: person.brand.id, user: person.id, subject: id, details: { type, item } })

const changed = () => new Refused({ code: 'changed', message: 'This has changed since you opened it.' })
const oneValue = (field: Field) => `"${field.name}" has only one value. Change it in the entry itself.`

export const addToLog = (
  tools: Tools,
  person: Person,
  id: string,
  { field: name, once, ...input }: SayingInput & { field?: string | undefined; once?: string | undefined },
) =>
  change(tools, person, id, async (db, { entry, type, now }) => {
    const earlier = once && (await findOnce(db, person.brand.id, once))
    if (earlier && (earlier.entry !== id || earlier.by !== person.id)) throw usedOnce()
    if (earlier) return earlier.id
    const field = name === undefined ? undefined : findField(type, entry, name)
    if (field && !field.running) throw new Refused({ code: 'invalid_value', field: 'field', message: oneValue(field) })
    if (field && !('value' in input))
      throw new Refused({ code: 'required', field: 'value', message: 'What is its value? Send null if it is empty.' })
    const start: Saying = { at: now, day: null, text: '', links: [], files: [] }
    const said = await check(db, person, { entry, field, now }, input, start)
    const item = { ...said, entry: id, field, by: person.id, on: now, once }
    const [made] = await addItems(db, person.brand.id, [item])
    if (field) await showNewest(db, person, type, entry, field)
    await note(db, person, 'log_added', entry, made!)
    return made!
  })

export const correctItem = (
  tools: Tools,
  person: Person,
  id: string,
  itemId: string,
  { marker, ...input }: SayingInput & { marker: number },
) =>
  change(tools, person, id, async (db, { entry, type, now }) => {
    const { item, field } = await find(db, person, type, entry, itemId)
    if (item.removed) throw notFound()
    if (item.marker !== marker) throw changed()
    const { at, day, value, text, translations, links, files } = item
    const before: Saying = {
      ...{ at, day, text, links, files },
      ...(value === undefined ? {} : { value }),
      ...(translations ? { translations } : {}),
    }
    const after = await check(db, person, { entry, field, now }, input, before)
    if (same(after, before)) return itemId
    const all: StoredEarlier[] = [{ ...before, by: person.id, on: now }, ...item.earlier]
    if (!(await changeItem(db, person.brand.id, item, field?.kind, after, all))) throw changed()
    if (field) await showNewest(db, person, type, entry, field)
    await note(db, person, 'log_corrected', entry, itemId)
    return itemId
  })

/** Takes an item out of the log, or puts it back. Until it is deleted for good, editors can still see it. */
export const removeItem = (tools: Tools, person: Person, id: string, itemId: string, isRemoved: boolean) =>
  change(tools, person, id, async (db, { entry, type, now }) => {
    const { item, field } = await find(db, person, type, entry, itemId)
    if (Boolean(item.removed) === isRemoved) return itemId
    await setRemoved(db, person.brand.id, itemId, isRemoved ? person.id : undefined, now)
    if (field) await showNewest(db, person, type, entry, field)
    await note(db, person, isRemoved ? 'log_removed' : 'log_restored', entry, itemId)
    return itemId
  })

/** What a file changes in one entry's log, done at once: each checked as it would be alone, then written together. */
export interface LogChanges {
  add: (SayingInput & { field?: string | undefined })[]
  correct: { id: string; marker: number; input: SayingInput }[]
  remove: string[]
  /** Items to put back, as Undo does. */
  restore?: string[] | undefined
}

/** Returns the IDs of the items it added, in order. */
export async function changeLogAtOnce(
  { db }: Tools,
  person: Person,
  id: string,
  { add, correct, remove, restore = [] }: LogChanges,
  file?: ByFile,
): Promise<string[]> {
  if (!add.length && !correct.length && !remove.length && !restore.length) return []
  return save(db, async db => {
    const { entry, type, now } = await open(db, person, id, file)
    const brand = person.brand.id
    const found = await findItems(db, brand, id, [...correct.map(each => each.id), ...remove, ...restore])
    const touched = new Map<string, Field>()
    const told: Activity[] = []
    const tell = (action: Action, item: string) =>
      told.push({ action, brand, user: person.id, subject: id, details: { type: entry.type, item } })
    const fields = fieldsOf(type, entry)
    const itemOf = (itemId: string, removed = false) => {
      const item = found.find(each => each.id === itemId)
      const field = fields.find(each => each.id === item?.field)
      if (!item || Boolean(item.removed) !== removed || (item.field && !field)) throw notFound()
      if (field) touched.set(field.id, field)
      return { item, field }
    }

    for (const itemId of remove) itemOf(itemId)
    await setAllRemoved(db, brand, remove, person.id, now)
    for (const itemId of remove) tell('log_removed', itemId)
    for (const itemId of restore) itemOf(itemId, true)
    await setAllRemoved(db, brand, restore, undefined, now)
    for (const itemId of restore) tell('log_restored', itemId)

    for (const { id: itemId, marker, input } of correct) {
      const { item, field } = itemOf(itemId)
      if (item.marker !== marker) throw changed()
      const { at, day, value, text, translations, links, files } = item
      const before: Saying = {
        ...{ at, day, text, links, files },
        ...(value === undefined ? {} : { value }),
        ...(translations ? { translations } : {}),
      }
      const after = await check(db, person, { entry, field, now }, input, before)
      if (same(after, before)) continue
      const all: StoredEarlier[] = [{ ...before, by: person.id, on: now }, ...item.earlier]
      if (!(await changeItem(db, brand, item, field?.kind, after, all))) throw changed()
      tell('log_corrected', itemId)
    }

    const items = []
    for (const { field: name, ...input } of add) {
      const field = name === undefined ? undefined : findField(type, entry, name)
      if (field && !field.running)
        throw new Refused({ code: 'invalid_value', field: 'field', message: oneValue(field) })
      if (field) touched.set(field.id, field)
      const start: Saying = { at: now, day: null, text: '', links: [], files: [] }
      const said = await check(db, person, { entry, field, now }, input, start)
      items.push({ ...said, entry: id, field, by: person.id, on: now, writer: input.writer })
    }
    const added = await addItems(db, brand, items)
    for (const made of added) tell('log_added', made)

    // Each one moves the entry's marker, so the next one starts from what it left.
    let shown = entry
    for (const field of touched.values()) shown = await showNewest(db, person, type, shown, field)
    await recordAll(db, told)
    return added
  })
}

export async function deleteItemForGood(tools: Tools, person: Person, id: string, itemId: string) {
  needs(person, 'purge')
  await save(tools.db, async db => {
    const { entry, type } = await open(db, person, id)
    const { item } = await find(db, person, type, entry, itemId)
    if (!item.removed) throw new Refused({ code: 'not_in_trash', message: 'Remove this from the log first.' })
    await deleteItem(db, person.brand.id, itemId)
    await forgetCopies(db, { entry: id })
    await note(db, person, 'log_deleted', entry, itemId)
  })
  await removeUnused(tools.db, tools.files)
  await forget(tools.db)
}

/** Finds an item that was written in this entry. Those of a field that was removed count as gone. */
async function find(db: Db, person: Person, type: StoredType, entry: StoredEntry, id: string) {
  const item = await findItem(db, person.brand.id, entry.id, id)
  const field = fieldsOf(type, entry).find(each => each.id === item?.field)
  if (!item || (item.field && !field)) throw notFound()
  return { item, field }
}

/** Turns what someone sends into what is stored. Whatever they leave out stays as it was. */
export async function check(
  db: Db,
  person: Person,
  { entry, field, now }: { entry: StoredEntry; field: Field | undefined; now: string },
  input: SayingInput,
  before: Saying,
  /** What it looks up, which many new entries brought in at once ask for together. */
  look = lookIn(db, person),
): Promise<Saying> {
  const problems: Problem[] = []
  const wrong = (code: Problem['code'], at: string, message: string) => problems.push({ code, field: at, message })
  const zone = person.brand.timeZone
  const next = { ...before }
  // A note can have formatting. A remark beside a value is plain text.
  const kind = field ? 'long_text' : 'rich_text'
  const tidy = (text: string) => (rules[kind].check(text, {} as Field, zone) as string | undefined) ?? ''
  // Links to what this person wasn't shown go back where their words still are.
  const texts = [before.text, ...Object.values(before.translations ?? {}).map(each => each.text ?? '')]
  const isSeen =
    !field && texts.some(each => each.includes('entry:')) && (await seenAmong(db, person, before.links, look))
  const back = (had: string | undefined, text: string, mayKeep?: (id: string) => boolean) =>
    isSeen && had ? withUnseen(had, text, isSeen, mayKeep) : text
  const text = input.text === undefined ? before.text : back(before.text, tidy(input.text))
  next.text = text

  if (input.at !== undefined && input.at !== (before.day ?? before.at)) {
    const at = momentOf(input.at, zone, now)
    // Said in the place's time, which is how a file writes it too.
    if (at === 'later')
      wrong(
        'invalid_value',
        'at',
        `A note can’t be later than now, which is ${localTime(now, zone).slice(0, 16)} in ${zone}.`,
      )
    else if (at) Object.assign(next, at)
    else
      wrong(
        'invalid_value',
        'at',
        'The date must be a day, such as 2026-12-15, or a moment with its offset, such as 2026-12-15T09:30:00+01:00.',
      )
  }
  const toEntries = async (given: unknown, at: string, to: Pick<Field, 'name' | 'to' | 'many'>) => {
    next.links = await checkLinks(
      db,
      person,
      to,
      given,
      { had: before.links, self: entry.id },
      message => wrong('invalid_value', at, message),
      look,
    )
    // Only what was sent counts, since what it links to that this person can't see stays without being sent.
    if (new Set([given ?? []].flat()).size > mostInLog.links)
      wrong('invalid_value', at, `A note can link to up to ${mostInLog.links} entries.`)
  }
  if (!field) {
    if ('value' in input) wrong('unknown_name', 'value', 'Say which field this is the value of.')
    if (!text) wrong('required', 'text', 'A note needs some text.')
    if (input.links) await toEntries(input.links, 'links', { name: 'The note', many: true })
  } else {
    if (input.links) wrong('unknown_name', 'links', 'Only a note can link to other entries.')
    if ('value' in input && field.kind === 'link') await toEntries(input.value, 'value', field)
    else if ('value' in input && field.kind === 'file')
      next.files = await checkFiles(
        db,
        person,
        field,
        input.value,
        message => wrong('invalid_value', 'value', message),
        look.files,
      )
    else if ('value' in input) {
      const value = isEmpty(input.value) ? undefined : checkOne(field, input.value, zone, before.value)
      if (!isEmpty(input.value) && value === undefined)
        wrong('invalid_value', 'value', `"${field.name}" must be ${rules[field.kind].expected}.`)
      if (isEmpty(value)) delete next.value
      else next.value = value
    }
  }
  if (problems.length) throw new Refused(...(problems as [Problem]))
  if (!field && (input.links || text !== before.text)) {
    // Links in the text count as well. Those that the text had before only stay when it still has them.
    const inText = await linksInText(db, person, text, { had: before.links, self: entry.id }, look)
    const were = entriesIn(before.text)
    const apart = input.links ? next.links : before.links.filter(each => !were.includes(each))
    const links = [...new Set([...apart, ...inText])]
    const isSame = links.length === before.links.length && links.every(each => before.links.includes(each))
    next.links = isSame ? before.links : links
  }
  if (!field && text !== before.text) next.files = await filesInText(db, person, text, look.files)
  if (input.translations) next.translations = translate(input.translations, next, tidy, back, person)
  return next
}

/** Each part of each translation, changed in the same way. */
const inEach = (translations: Translations, change: (text: string) => string): Translations =>
  Object.fromEntries(
    Object.entries(translations).map(([code, parts]) => [
      code,
      Object.fromEntries(Object.entries(parts).map(([part, text]) => [part, change(text)])),
    ]),
  )

/** A translation says the same as the note, so it can link only to what the note does. */
function translate(
  sent: Translations,
  next: Saying,
  tidy: (text: string) => string,
  back: (had: string | undefined, text: string, mayKeep: (id: string) => boolean) => string,
  person: Person,
) {
  const problems = checkTranslations(sent, person.brand.languages, 'translations')
  const tidied = Object.fromEntries(
    Object.entries(sent).map(([code, { text = '' }]) => {
      const said = back(next.translations?.[code]?.text, tidy(text), id => next.links.includes(id))
      const strange = [
        ...entriesIn(said).filter(each => !next.links.includes(each)),
        ...filesIn(said).filter(each => !next.files.includes(each)),
      ]
      if (strange.length)
        problems.push({
          code: 'invalid_value',
          field: `translations.${code}.text`,
          message: 'A translation can only link to the entries and files that the note itself has.',
        })
      return [code, { text: said }]
    }),
  )
  if (problems.length) throw new Refused(...(problems as [Problem]))
  const translations = mergeTranslations(next.translations, tidied)
  if (isTranslated(translations)) return translations
  return undefined
}

/** The log says what has been, so nothing in it can be later than now. Today means now as well. */
/** When a note was, or "later" for a time that hasn't come yet. */
function momentOf(given: string, zone: string, now: string): Pick<Saying, 'at' | 'day'> | 'later' | undefined {
  if (isDay(given)) {
    // Where the day begins first, it may be tomorrow already.
    const latest = startValue({ kind: 'date', default: 'now' }, 'Pacific/Kiritimati', new Date(now)) as string
    const today = startValue({ kind: 'date', default: 'now' }, zone, new Date(now)) as string
    if (given < '1000') return undefined
    if (given > latest) return 'later'
    return given >= today ? { at: now, day: null } : { at: momentAt(`${given} 12:00`, zone), day: given }
  }
  const at = checkMoment(given, zone)?.at
  if (!at || at < '1000') return undefined
  // Clocks are never quite the same.
  if (Date.parse(at) > Date.parse(now) + 5 * 60_000) return 'later'
  return { at: at < now ? at : now, day: null }
}

/** Gives an entry the newest value of a running field, which is what lists and everything else go by. */
async function showNewest(db: Db, person: Person, type: StoredType, entry: StoredEntry, field: Field) {
  if (!field.running) return entry
  const { value, links, files } = (await newestOf(db, { entry: entry.id }, field.id)).get(entry.id) ?? nothing
  const isExtra = entry.extra.some(each => each.id === field.id)
  const shared = { ...entry.shared }
  if (value === undefined || isExtra) delete shared[field.id]
  else shared[field.id] = value
  const extra = entry.extra.map(each => {
    if (each.id !== field.id) return each
    const { value: _, ...same } = each
    return value === undefined ? same : { ...same, value }
  })
  const had = [entry.shared, entry.extra, entry.links[field.id] ?? [], entry.files[field.id] ?? []]
  if (same([shared, extra, links, files], had)) return entry
  const { key, keyFollows, own } = entry
  const only = { links: { [field.id]: links }, files: { [field.id]: files } }
  const writing = { key, keyFollows, shared, own, extra, texts: {}, ...only }
  const raises = { shared: true, own: false }
  if (!(await changeEntry(db, person.brand.id, type.fields, entry, writing, { raises }))) throw changed()
  await reprint(db, type, { entries: [entry.id] })
  return (await findEntry(db, person.brand.id, entry.id))!
}
