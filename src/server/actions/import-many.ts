// New entries of a zip, many at a time. Each file is read by the same reader as one file dropped on an entry, compared
// with a blank entry kept in memory, and checked by the same rules as a change made on the page, or as a note added to
// its log. A batch is then written in the same few queries, however many entries it has. An entry that needs more than
// values, fields of its own and its log, such as sends or a mistake to show, comes in one at a time instead, through
// step 1's rules, which say the same about it. See import-bring.ts.

import type { Linked } from '../../shared/entries.ts'
import { Refused } from '../../shared/errors.ts'
import { same } from '../../shared/same.ts'
import { levelFor, type Person } from '../access.ts'
import { type Activity, recordAll } from '../data/activity.ts'
import { entriesNamed } from '../data/as-file.ts'
import type { Database } from '../data/database.ts'
import { nameEntries, type StoredEntry, type Writing } from '../data/entries.ts'
import { type Content, contentOf } from '../data/history.ts'
import { newId } from '../data/ids.ts'
import { type InLanguage, inMain, keyFor, mainLanguage } from '../data/languages.ts'
import { addItems, type NewItem as Item, type Saying } from '../data/log.ts'
import { addEntries, addFirstRevisions, addLanguage, blankEntry, type NewEntry } from '../data/many.ts'
import type { StoredType } from '../data/types.ts'
import type { FileParts } from '../markdown/form.ts'
import { compareSide, type FromZip, partsOf } from './as-file.ts'
import { languageIn, partIn } from './entries.ts'
import { checkValues, type ExtraInput, type LookUp } from './entry-check.ts'
import { mentionedIn } from './file-compare.ts'
import { nowOfMany, othersOf, type Side } from './file-now.ts'
import { valuesIn } from './file-steps.ts'
import { filesFor } from './files.ts'
import { asRead, type Plan, type PlannedEntry, type PlannedFile, zipTypeOf } from './import-plan.ts'
import type { PlannedType } from './import-types.ts'
import { check as checkSaying, findField, type SayingInput } from './log.ts'

const batch = 500
/** The most IDs one lookup asks for. */
const mostAsked = 1000

/** What a new entry of a batch writes in one language, and the links and files that wait until all are there. */
export interface Written {
  id: string
  at: InLanguage
  writing: Writing
}

/** What each name a type doesn't have becomes, as someone chose. */
type Unknown = (type: PlannedType, name: string) => 'keep' | 'leave'

interface Read {
  entry: PlannedEntry
  type: StoredType
  files: { file: PlannedFile; parts: FileParts; zipped: FromZip; code: string; grouped: boolean }[]
}

/**
 * Adds the new entries of a zip that need nothing but their values, a batch at a time, apart from what they link to
 * and the files they use. Gives those, to write once every entry is there, and the entries that come in one at a time.
 */
export async function addMany(
  db: Database,
  me: Person,
  plan: Plan,
  fresh: PlannedEntry[],
  stored: (type: PlannedType) => StoredType,
  unknown: Unknown,
) {
  const brand = me.brand.id
  // Every entry of the zip that is about to be here, which links may lead to.
  const coming = new Map<string, Linked & { name: string }>()
  for (const entry of plan.entries) {
    if (entry.is !== 'added') continue
    const type = stored(entry.type)
    coming.set(entry.id, { id: entry.id, type: type.id, title: '', trashed: false, name: `${type.key}/${entry.key}` })
  }
  const byName = new Map([...coming.values()].map(each => [each.name, each.id]))
  const added: string[] = []
  const pointers: Written[] = []
  const notes: Note[] = []
  const slow: PlannedEntry[] = []
  for (let i = 0; i < fresh.length; i += batch) {
    const some = fresh.slice(i, i + batch)
    const done = await readBatch(db, me, plan, some, stored, unknown, { coming, byName })
    slow.push(...some.filter(each => !done.has(each.id)))
    const ready = some.flatMap(each => done.get(each.id) ?? [])
    for (const [type, sides] of Map.groupBy(ready, each => stored(each.entry.type))) {
      const first = sides.map(each => ({ id: each.entry.id, writing: each.sides[0]!.writing }))
      await addEntries(db, brand, type, first, me.id)
      const others = Map.groupBy(
        sides.flatMap(each => each.sides.slice(1)),
        each => each.at.key,
      )
      for (const [, written] of others) await addLanguage(db, brand, type.fields, written[0]!.at, written)
    }
    await addFirstRevisions(
      db,
      brand,
      ready.flatMap(({ entry, sides }) =>
        sides.map(({ at, before }) => ({
          id: newId(),
          entry: entry.id,
          language: at.key,
          kind: at.key === mainLanguage ? ('added' as const) : ('changed' as const),
          ...(before ? { before } : {}),
        })),
      ),
      me.id,
    )
    await recordAll(
      db,
      ready.map(({ entry }) => ({
        action: 'entry_added',
        brand,
        user: me.id,
        subject: entry.id,
        details: { type: stored(entry.type).id },
      })),
    )
    for (const { entry, sides, items } of ready) {
      added.push(entry.id)
      for (const { at, writing } of sides) pointers.push({ id: entry.id, at, writing })
      notes.push(...items)
    }
  }
  return { added, pointers, notes, slow }
}

/**
 * Adds the logs of new entries, once every entry is there, since a note may link to any of them. Each item says it was
 * added, as the log's own save says.
 */
export async function addNotes(db: Database, me: Person, notes: Note[], typeOf: (entry: string) => string) {
  const brand = me.brand.id
  const made = await addItems(
    db,
    brand,
    notes,
    notes.map(each => each.id),
  )
  const told: Activity[] = made.map((item, i) => ({
    action: 'log_added',
    brand,
    user: me.id,
    subject: notes[i]!.entry,
    details: { type: typeOf(notes[i]!.entry), item },
  }))
  await recordAll(db, told)
}

interface Ready {
  entry: PlannedEntry
  sides: (NewEntry & { at: InLanguage; before?: Content })[]
  items: Note[]
}

/** Reads and checks a batch in memory. Gives what each entry that needs nothing more would write, by its ID. */
async function readBatch(
  db: Database,
  me: Person,
  plan: Plan,
  some: PlannedEntry[],
  stored: (type: PlannedType) => StoredType,
  unknown: Unknown,
  { coming, byName }: { coming: Map<string, Linked & { name: string }>; byName: Map<string, string> },
) {
  const now = new Date().toISOString()
  const by = { id: me.id, name: me.name }
  const reads: Read[] = []
  for (const entry of some) {
    const type = stored(entry.type)
    const files = entry.files.flatMap(file => {
      const zipped: FromZip = {
        version: file.version,
        known: file.known,
        left: file.left,
        files: plan.files,
        bringing: true,
        as: { id: entry.zipId, type: zipTypeOf(entry.type) },
        ...asRead(entry.type, file),
        notesLater: true,
      }
      const parts = partsOf(type, me, file.text, zipped)
      const first = { file, parts, zipped, code: parts.said.language?.text ?? type.language, grouped: false }
      // A file with every language holds each after the first in a group, which is read as that language's file.
      const { groups } = parts
      const others = othersOf(type, me).filter(code => groups?.has(code))
      return [first, ...others.map(code => ({ file, parts: groups!.get(code)!, zipped, code, grouped: true }))]
    })
    const codes = new Set(files.map(each => each.code))
    const together = files.some(each => each.grouped)
    if (
      codes.size === files.length &&
      (!together || entry.files.length === 1) &&
      files.every((each, i) => isPlain(type, me, entry, each, i))
    )
      reads.push({ entry, type, files })
  }

  // Each entry the batch names, looked up at once, as reading one file back does. Those about to come in are named too.
  const asked = [...new Set(reads.flatMap(({ type, files }) => files.flatMap(each => mentionedIn(each.parts, type))))]
  const ids = new Map<string, string>()
  const found = await entriesNamed(db, me.brand.id, {
    ids: asked.filter(each => !each.includes('/') && !coming.has(each)),
    names: asked.filter(each => each.includes('/') && !byName.has(each)),
  })
  for (const each of found)
    if (levelFor(me, each.type) !== 'none') {
      ids.set(each.id, each.id)
      ids.set(each.name, each.id)
    }
  for (const each of asked) {
    const id = coming.has(each) ? each : byName.get(each)
    if (id) ids.set(each, id)
  }

  // Each language of each entry compared with a blank one, in memory.
  type Compared = {
    read: Read
    i: number
    side: Side
    values: Record<string, unknown>
    extra: ExtraInput[]
    adds: Adding[]
  }
  const compared: Compared[] = []
  const slow = new Set<string>()
  const sideOf = (read: Read, i: number, entry: StoredEntry, at: InLanguage) => ({
    code: read.files[i]!.code,
    opened: { entry, type: read.type, at, main: entry },
  })
  for (const [type, all] of Map.groupBy(reads, each => each.type)) {
    const languages = Map.groupBy(
      all.flatMap(read => read.files.map((_, i) => ({ read, i }))),
      each => each.read.files[each.i]!.code,
    )
    for (const [code, list] of languages) {
      const at = code === type.language ? inMain : languageIn(me, type, code)
      const blanks = list.map(({ read }) => {
        const blank = blankEntry({ id: read.entry.id, type: type.id, key: read.entry.key }, by, now)
        return at === inMain ? blank : { ...blank, markers: [1, 0] as [number, number] }
      })
      const nows = await nowOfMany(db, me, type, at, blanks)
      for (const [n, { read, i }] of list.entries()) {
        const side = { ...sideOf(read, i, blanks[n]!, at), now: nows.get(read.entry.id)! }
        const { parts, file, zipped } = read.files[i]!
        const known = new Map(ids)
        for (const [path, to] of file.known) known.set(path, to)
        const result = await compareSide(db, me, side, parts, undefined, known, zipped)
        const steps = result.planned.flatMap(each => each.steps)
        const isPlainStep = (step: (typeof steps)[number]) =>
          'value' in step || (('add' in step || ('extra' in step && !('translation' in step))) && i === 0)
        if (result.mistakes.length || result.planned.some(each => each.change.clash) || !steps.every(isPlainStep)) {
          slow.add(read.entry.id)
          continue
        }
        const { values, extra } = valuesIn(steps.map(each => [each, undefined] as const))
        const adds = steps.flatMap(each => ('add' in each ? [each.add] : []))
        for (const each of result.unknown) {
          if (unknown(read.entry.type, each.name) !== 'keep') continue
          if (!each.extra || i > 0) slow.add(read.entry.id)
          else extra.push(each.extra)
        }
        compared.push({ read, i, side, values, extra, adds })
      }
    }
  }

  // What the checks look up, once for the whole batch: every ID in the values, and perhaps more, asked for at once.
  const noted = { entries: new Set<string>(), files: new Set<string>() }
  for (const { values, extra, adds } of compared)
    for (const id of idsIn(values, extra, adds)) {
      noted.entries.add(id)
      noted.files.add(id)
    }
  const seen = new Map<string, Linked>()
  const askedFor = [...noted.entries].filter(each => !coming.has(each))
  for (let i = 0; i < askedFor.length; i += mostAsked)
    for (const each of await nameEntries(db, me.brand.id, askedFor.slice(i, i + mostAsked))) seen.set(each.id, each)
  const files = new Set<string>()
  const filesAsked = [...noted.files]
  for (let i = 0; i < filesAsked.length; i += mostAsked)
    for (const each of await filesFor(db, me, filesAsked.slice(i, i + mostAsked))) files.add(each)
  let missed = false
  const look: LookUp = {
    entries: async list =>
      list.flatMap(id => {
        if (!noted.entries.has(id)) missed = true
        const found = coming.get(id) ?? seen.get(id)
        return found ? [found] : []
      }),
    files: async list =>
      list.filter(id => {
        if (!noted.files.has(id)) missed = true
        return files.has(id)
      }),
  }

  // Then the same checks again, with what they look up. The first language first, since the others start from it.
  const ready = new Map<string, Ready>()
  for (const { read, i, side, values, extra, adds } of compared) {
    const id = read.entry.id
    if (slow.has(id)) continue
    const at = side.opened.at
    const first = ready.get(id)?.sides[0]?.writing
    if (i > 0 && !first) continue
    const before = i === 0 ? side.opened.entry : startOf(read.type, side.opened.entry, first!, at)
    missed = false
    const { change, problems } = await checkValues(db, me, read.type, { values, extra }, before, at, { look })
    const writing: Writing = { ...change, key: read.entry.key, keyFollows: false }
    if (problems.length || missed || !isOwn(writing, before, at)) {
      slow.add(id)
      continue
    }
    if (i === 0) {
      const items = await itemsOf(db, me, read.type, { ...before, extra: writing.extra }, adds, { now, look })
      if (!items || missed) {
        slow.add(id)
        continue
      }
      ready.set(id, { entry: read.entry, sides: [{ id, at, writing: withNewest(writing, items) }], items })
    } else if (isWritten(writing, before, at)) {
      const [part, was] = partIn(read.type, before, at)
      ready.get(id)!.sides.push({ id, at, writing, before: contentOf(was, part.fields) })
    }
  }
  for (const id of slow) ready.delete(id)
  return ready
}

/**
 * Whether a file says nothing that only reading it back one at a time can deal with, such as what was sent, a log in
 * another language than the first, or which entry it is for. Anything else, or anything wrong, is left to those rules,
 * which also say what it is.
 */
function isPlain(
  type: StoredType,
  me: Person,
  entry: PlannedEntry,
  { parts, code, grouped }: { parts: FileParts; code: string; grouped: boolean },
  i: number,
) {
  const { said } = parts
  // Only the first language's file has a log.
  if (parts.problems.length || (parts.log && i > 0) || parts.releases) return false
  if (grouped) return true
  if (said.type && said.type.text !== type.key && said.type.text !== zipTypeOf(entry.type)) return false
  if (said.id && said.id.text !== entry.id && said.id.text !== entry.zipId) return false
  if (i === 0 && said.key && said.key.text !== entry.key) return false
  if (type.languages) {
    if (!said.language || !me.brand.languages.includes(code)) return false
    return (i === 0) === (code === type.language)
  }
  return i === 0 && code === type.language
}

/** Another language of a new entry as it starts: what the first holds, apart from the fields that vary by language. */
function startOf(type: StoredType, entry: StoredEntry, first: Writing, at: InLanguage): StoredEntry {
  const shared = <T>(record: Record<string, T>, empty: (value: T) => boolean) =>
    Object.fromEntries(
      Object.entries(record).filter(([field, value]) => keyFor(at, field) === mainLanguage && !empty(value)),
    )
  const title = type.fields.find(each => each.title)!
  return {
    ...entry,
    title: (first.own[title.id] as string | undefined) ?? '',
    shared: first.shared,
    extra: first.extra,
    texts: shared(first.texts, text => !text),
    links: shared(first.links, ids => !ids.length),
    files: shared(first.files, ids => !ids.length),
    markers: [1, 0],
  }
}

/** Writing in another language changes only what varies there, as its file can't say anything else. */
function isOwn(writing: Writing, before: StoredEntry, at: InLanguage) {
  if (at.key === mainLanguage) return true
  const own = (record: Record<string, unknown>) => Object.keys(record).every(field => at.varies.includes(field))
  return (
    same([writing.shared, writing.extra], [before.shared, before.extra]) &&
    own(writing.texts) &&
    own(writing.links) &&
    own(writing.files)
  )
}

/** Whether anything is written in another language, as saving there would say. Nothing written makes no version. */
const isWritten = (writing: Writing, before: StoredEntry, at: InLanguage) =>
  !same(writing.own, before.own) ||
  Object.entries(writing.texts).some(([, text]) => text !== '') ||
  (['links', 'files'] as const).some(each =>
    Object.entries(writing[each]).some(([field, ids]) => at.varies.includes(field) && ids.length > 0),
  )

/**
 * Every ID that checking these values could look up, and perhaps more, found without reading any text. A check that
 * asks for one that isn't among them sends its entry to the rules for one file instead.
 */
const idsIn = (values: Record<string, unknown>, extra: ExtraInput[], adds: Adding[]) =>
  JSON.stringify([values, extra.map(each => each.value), adds]).match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g) ??
  []

type Adding = SayingInput & { field?: string | undefined }
/** An item of a log, with the ID it will have. */
type Note = Item & { id: string }

/**
 * What a file adds to a new entry's log, each checked as the log's own save checks it, in the order the log keeps them.
 * Nothing when one is refused, so that its entry comes in alone and the log's rules say why.
 */
async function itemsOf(
  db: Database,
  me: Person,
  type: StoredType,
  entry: StoredEntry,
  adds: Adding[],
  { now, look }: { now: string; look: LookUp },
): Promise<Note[] | undefined> {
  const items: Note[] = []
  // A file lists the log newest first, and the log puts what was added later first among those at the same moment.
  for (const { field: name, ...input } of adds.toReversed())
    try {
      const field = name === undefined ? undefined : findField(type, entry, name)
      if (field && !field.running) return undefined
      const start: Saying = { at: now, day: null, text: '', links: [], files: [] }
      const said = await checkSaying(db, me, { entry, field, now }, input, start, look)
      items.push({ ...said, id: newId(), entry: entry.id, field, by: me.id, on: now, writer: input.writer })
    } catch (error) {
      if (error instanceof Refused) return undefined
      throw error
    }
  return items
}

/**
 * What the entry shows of each field that keeps a log: its newest value, as the log orders them, by when each was and
 * then by when it was added. The same as the log's own save works out once its items are written.
 */
function withNewest(writing: Writing, items: Note[]): Writing {
  const shared = { ...writing.shared }
  let extra = writing.extra
  const links = { ...writing.links }
  const files = { ...writing.files }
  for (const [field, theirs] of Map.groupBy(
    items.filter(each => each.field),
    each => each.field!.id,
  )) {
    const newest = theirs.reduce((a, b) => (b.at > a.at || (b.at === a.at && b.id > a.id) ? b : a))
    const { value, links: to, files: has } = newest
    const isExtra = extra.some(each => each.id === field)
    if (value === undefined || isExtra) delete shared[field]
    else shared[field] = value
    extra = extra.map(each => {
      if (each.id !== field) return each
      const { value: _, ...rest } = each
      return value === undefined ? rest : { ...rest, value }
    })
    links[field] = to
    files[field] = has
  }
  return { ...writing, shared, extra, links, files }
}
