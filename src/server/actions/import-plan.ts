// What bringing in a zip in the app's own shape would do, worked out the same way for the preview and for bringing it
// in. Nothing is saved here. Entries that are here already are read back as one file is, with step 1's rules; new
// ones are read through the same reader, and come in through those rules too. See import-bring.ts.

import { createHash } from 'node:crypto'
import type { FileChange, FileUnknown } from '../../shared/as-file.ts'
import type { Linked } from '../../shared/entries.ts'
import { type Problem, Refused } from '../../shared/errors.ts'
import { isEmpty, rules } from '../../shared/fields/index.ts'
import type { ImportChoices, ImportIs } from '../../shared/imports.ts'
import { plain } from '../../shared/keys.ts'
import { same } from '../../shared/same.ts'
import type { Channel } from '../../shared/sending.ts'
import type { Field, Kind } from '../../shared/types.ts'
import { levelFor, notFound, type Person } from '../access.ts'
import { copyKey, entriesNamed, findDownloads, type Named } from '../data/as-file.ts'
import type { Database } from '../data/database.ts'
import { nameEntries } from '../data/entries.ts'
import { countEntries, listTypes, type StoredType } from '../data/types.ts'
import { readFolderFile, type Where } from '../markdown/folder.ts'
import { type FileParts, readEntry } from '../markdown/form.ts'
import { inTurn, type Known, knownFrom } from '../markdown/known.ts'
import { ownShape } from '../markdown/shape.ts'
import { type Context, valueIn } from '../markdown/values.ts'
import { few, mostNames } from '../markdown/yaml.ts'
import type { Tools } from '../tools.ts'
import { changesIn, type FromZip, readBack, saidIn } from './as-file.ts'
import { checkOne } from './entry-check.ts'
import { askedAs, byIdIn, byNameIn, type Compared, kindForBoth, mentionedIn } from './file-compare.ts'
import { othersOf } from './file-now.ts'
import { filesFor } from './files.ts'
import { heldWith } from './held.ts'
import { folderParts } from './import-as-is.ts'
import { ownParts, takeOwn, together } from './import-own.ts'
import { type Bundle, isId, openBundle } from './import-read.ts'
import { checkRest, type RestOf } from './import-rest.ts'
import { channelsToBe, type PlannedPlace, type PlannedType, type Unreadable } from './import-types.ts'
import { inTurns } from './turns.ts'

/** One file of an entry. */
export interface PlannedFile {
  path: string
  text: string
  /** The version of the copy it was given out as, when this place gave it out. */
  version?: string | undefined
  /** The entry each path in it leads to, and the paths to those of the zip that stay out. */
  known: Known
  left: Set<string>
  /** The names at its top that someone is asked about. Any other that its type doesn't have is left out. */
  asks: Set<string>
  /** The marker of what was read, to see whether it is still so when it comes in. */
  marker?: string
  /** For a folder brought as it is: its path in the folder, what its place says about it, and the file of the zip each path in it shows. */
  within?: string
  where?: Where
  shown?: Map<string, string>
  /** For a file of a folder brought before: the file as it last matched its entry, and what the app held then. */
  kept?: { file: string; state: unknown }
}

export interface PlannedEntry {
  path: string
  type: PlannedType
  is: ImportIs
  /** Whether it is here already. */
  there: boolean
  /** Its ID here, or the one it will have. */
  id: string
  key: string
  /** The ID its file says, when that is another one here. */
  zipId?: string | undefined
  /** The key its file says for its type, when that is another one here. */
  zipType?: string
  files: PlannedFile[]
  title: string
  values?: Record<string, unknown>
  changes: FileChange[]
  unknown: FileUnknown[]
  /** The names it is asked about that differ between its languages, in small letters, each with the kind for them all. */
  varies?: Map<string, Kind>
  mistakes: Problem[]
  notices: string[]
}

export interface Plan {
  bundle: Bundle
  place: PlannedPlace
  types: PlannedType[]
  entries: PlannedEntry[]
  /** Entries this place gave out that the zip doesn't have, which can go to the trash. */
  missing: { path: string; id: string; type: PlannedType; title: string }[]
  /** The place's own files that can't be read, such as a type's. */
  unreadable: Unreadable
  /** The file here that each file of the zip is, or will be, by the ID the zip gives it, and those still to bring. */
  files: Map<string, string>
  bring: string[]
  marker: string
  notices: string[]
}

/** How long reading may take, so that one zip can't keep the app busy, and how long before others have a turn. */
const mostTime = 2 * 60_000
/** The most new entries that are read at once, and the most of their files, in letters. */
const mostAtOnce = { entries: 500, text: 1024 * 1024 }

/** New entries, a few at a time, so that a zip of large files never has all of them read at once. */
export function* inBatches(entries: PlannedEntry[]) {
  let some: PlannedEntry[] = []
  let text = 0
  for (const entry of entries) {
    const size = entry.files.reduce((sum, file) => sum + file.text.length, 0)
    if (some.length && (some.length === mostAtOnce.entries || text + size > mostAtOnce.text)) {
      yield some
      some = []
      text = 0
    }
    some.push(entry)
    text += size
  }
  if (some.length) yield some
}

const tooLong = () =>
  new Refused({ code: 'too_large', message: 'This takes too long to read. Bring in fewer files at once.' })

/** Each of these entries by its name, asked a thousand at a time, since SQLite takes only so many values in one query. */
export async function namedInBatches(db: Database, brand: string, ids: string[]) {
  const named: Linked[] = []
  for (let i = 0; i < ids.length; i += 1000) named.push(...(await nameEntries(db, brand, ids.slice(i, i + 1000))))
  return named
}

/** Reads what someone sent, and works out what bringing it in would do. */
export async function planImport(
  tools: Pick<Tools, 'db' | 'held' | 'mostUpload'>,
  person: Person,
  key: string,
  choices?: Pick<ImportChoices, 'shape' | 'languages'>,
): Promise<Plan> {
  const { db } = tools
  const until = Date.now() + mostTime
  const bundle = await openBundle(tools, person, key)
  const brand = person.brand.id
  const ours = bundle.from === brand
  const notices = new Set<string>()
  const unreadable: Plan['unreadable'] = []
  const all = await listTypes(db, brand)

  // Only an Owner sees every type there is. Anyone else gets the same answer as in a place in use, so that a message
  // never says that something is hidden from them.
  const isOwner = person.access.role === 'owner'
  const empty = { types: isOwner && !all.length, entries: isOwner && !(await countEntries(db, brand)).size }
  // Asked for beside anything that is done for each file, and does nothing until enough time has gone by.
  const pause = inTurns(now => {
    if (now > until) throw tooLong()
  })
  const held = heldWith(tools, person, key)
  const texts = new Map<string, string>()
  for (const { path, file } of [...bundle.content, ...(bundle.asIs?.files ?? [])]) {
    await pause()
    texts.set(path, (await bundle.zip.read(file)).toString('utf8'))
  }
  takeOwn(bundle, texts)
  const into = held.into ? all.find(each => each.id === held.into && levelFor(person, each.id) === 'edit') : undefined
  if (held.into && !into) throw notFound()
  const own =
    bundle.content.length || !bundle.asIs
      ? await ownParts(db, person, bundle, all, into, empty, unreadable, texts, pause)
      : undefined
  const others = own?.types.map(each => each.key) ?? []
  const folder =
    bundle.asIs && (bundle.asIs.files.length || !own)
      ? await folderParts(db, person, bundle, all, into, choices, texts, others, pause)
      : undefined
  const parts = own && folder ? await together(db, own, folder) : (own ?? folder)!
  const { place, ahead, types, entries, files, bring, relink, missing } = parts
  const staysOut = () =>
    new Set(entries.filter(each => each.mistakes.length).flatMap(each => each.files.map(one => one.path)))
  await relink(staysOut())

  // ------------------------------------------------ what each would change
  const copies = await findDownloads(
    db,
    person.id,
    entries.flatMap(entry =>
      entry.is === 'changed'
        ? entry.files.flatMap(file => {
            const given = bundle.given.get(file.path)
            return given && file.version ? [{ entry: entry.id, language: given.language, version: file.version }] : []
          })
        : [],
    ),
  )
  const isSame = (entry: PlannedEntry) =>
    entry.files.every(file => {
      if (file.kept) return file.kept.file === file.text
      const given = bundle.given.get(file.path)
      const copy = given && file.version && copies.get(copyKey({ entry: entry.id, ...given, version: file.version }))
      return copy === file.text
    })
  const coming = new Set([
    ...entries.filter(each => each.is === 'added').map(each => each.id),
    ...bring.map(each => files.get(each)!),
  ])
  const toBe = channelsToBe(place, ahead.brand.languages)
  for (const entry of entries) {
    await pause()
    if (entry.mistakes.length) entry.is = 'unreadable'
    // A file that is just as it was given out changes nothing, without reading it.
    else if (entry.is === 'changed' && isSame(entry)) entry.is = 'same'
    else if (entry.is === 'changed') await readChanged(db, person, entry, files, { coming, toBe, pause })
  }
  // Each entry that is here is called as it is here, also one that is the same or can't be read.
  const named = new Map(
    (
      await namedInBatches(
        db,
        brand,
        entries.filter(each => each.there).map(each => each.id),
      )
    ).map(each => [each.id, each.title]),
  )
  for (const entry of entries) {
    const title = named.get(entry.id)
    if (title !== undefined) entry.title = title
  }
  const fresh = entries.filter(each => each.is === 'added')
  // Every entry about to come in, by its ID and its name, which their links may lead to, as bringing them in has them.
  const arriving = new Map<string, Linked>()
  for (const each of fresh) {
    const type = (each.type.here ?? each.type.made?.type)!
    const linked = { id: each.id, type: type.id, title: '', trashed: false }
    arriving.set(each.id, linked).set(`${type.key}/${each.key}`, linked)
  }
  for (const some of inBatches(fresh)) await checkNew(db, ahead, some, files, { arriving, toBe }, pause)
  // Links to what can't be read are left out, so that the rest can come in. What was read with them is read again.
  const leaves = (entry: PlannedEntry) => entry.files.reduce((sum, file) => sum + file.left.size, 0)
  const left = new Map(entries.map(each => [each, leaves(each)]))
  await relink(staysOut())
  for (const entry of entries) {
    await pause()
    if (entry.is === 'changed' && !entry.mistakes.length && leaves(entry) !== left.get(entry))
      await readChanged(db, person, entry, files, { coming, toBe, pause })
    if (entry.mistakes.length) Object.assign(entry, { is: 'unreadable', unknown: [] })
    else if (entry.files.some(file => file.left.size))
      entry.notices.push('Its links to entries that stay out are left out.')
    const { unknown } = entry.type
    for (const each of entry.unknown) {
      const name = plain(each.name)
      const had = unknown.get(name)
      const own = entry.varies?.get(name) ?? each.kind
      const kind = !had ? own : each.value === null ? had.kind : kindForBoth(had.kind, own)
      const varies = Boolean(had?.varies || entry.varies?.has(name))
      unknown.set(name, { name: had?.name ?? each.name, kind, count: (had?.count ?? 0) + 1, varies })
      // Called the same on every card, as the choice for it goes by.
      each.name = unknown.get(name)!.name
    }
  }

  // More names than anyone would go through are left out, those that the fewest entries have first.
  for (const { unknown, here, made } of types) {
    if (unknown.size <= mostNames) continue
    const rare = [...unknown].sort(([, a], [, b]) => b.count - a.count).slice(mostNames)
    notices.add(
      `These files have ${unknown.size} names that "${(here ?? made?.type)!.plural}" don't have. The ${rare.length} that the fewest entries have are left out.`,
    )
    for (const [name] of rare) unknown.delete(name)
  }
  for (const entry of entries) {
    if (!entry.unknown.length) continue
    entry.unknown = entry.unknown.filter(each => entry.type.unknown.has(plain(each.name)))
    if (entry.is === 'changed' && !entry.changes.length && !entry.unknown.length) entry.is = 'same'
  }

  // ------------------------------------------------ what this place gave out that the zip doesn't have
  if (ours) {
    const inZip = new Set(entries.map(each => each.id))
    const left = [...new Map([...bundle.given].map(([path, each]) => [each.id, path]))].filter(([id]) => !inZip.has(id))
    const there = new Map(
      (
        await namedInBatches(
          db,
          brand,
          left.map(([id]) => id),
        )
      ).map(each => [each.id, each]),
    )
    for (const [id, path] of left) {
      const entry = there.get(id)
      if (!entry || entry.trashed || levelFor(person, entry.type) !== 'edit') continue
      let type = types.find(each => each.here?.id === entry.type)
      if (!type) {
        const here = all.find(each => each.id === entry.type)!
        type = { key: here.key, here, refused: [], unknown: new Map() }
        types.push(type)
      }
      missing.push({ path, id, type, title: entry.title })
    }
  }

  const said = JSON.stringify([
    key,
    [person.brand.timeZone, person.brand.languages, person.brand.language, place.channels.map(each => each.name)],
    [place.timeZone, place.languages],
    types.map(each => [each.key, each.here?.id, each.here?.marker, each.made?.input, each.folder?.shape]),
    entries.map(each => [
      each.path,
      each.is,
      each.there ? each.id : null,
      each.key,
      each.files.map(one => [one.path, one.marker]),
    ]),
    missing.map(each => each.id),
    [[...files.keys()], bring],
  ])
  const marker = createHash('sha256').update(said).digest('hex').slice(0, 16)
  for (const each of entries) for (const notice of each.notices) notices.add(notice)
  return { bundle, place, types, entries, missing, unreadable, files, bring, marker, notices: fewNotices([...notices]) }
}

// ---------------------------------------------------------------- entries

/** The first of many notices, and how many more there are, so that a small file never gets a huge answer. */
export const fewNotices = (notices: string[]) =>
  notices.length <= 21 ? notices : [...notices.slice(0, 20), `There are ${notices.length - 20} more like these.`]

/** A mistake in a file after an entry's first, of a type with a file for each language, says which file it is in. */
const inFile = (entry: PlannedEntry, file: PlannedFile, problem: Problem): Problem =>
  file === entry.files[0] ? problem : { ...problem, field: `${file.path}${problem.field ? `:${problem.field}` : ''}` }

/** What the zip calls an entry's type, which its files say at their top. */
export const zipTypeOf = ({ type, zipType }: PlannedEntry) => zipType ?? type.made?.read?.type ?? type.key

/** What is known of a file of an entry, which the preview and bringing it in read it with alike. */
export const zippedAs = (entry: PlannedEntry, file: PlannedFile, files: Map<string, string>): FromZip => {
  const { folder, fresh } = entry.type
  return {
    ...{ version: file.version, known: file.known, left: file.left, files, fresh },
    // What the zip called it.
    as: { id: entry.zipId, type: zipTypeOf(entry) },
    kinds: new Map(entry.unknown.map(each => [plain(each.name), each.kind])),
    // A folder brought as it is is read through its shape, and with the pictures it shows.
    ...(folder && file.where ? { folder: { shape: folder.shape, where: file.where } } : {}),
    ...(file.shown ? { shown: file.shown } : {}),
    ...(file.kept ? { kept: file.kept } : {}),
  }
}

/**
 * The names of a file that its type doesn't have, each asked about once for the entry, whichever of its files has it.
 * What can't be a field is said to stay out instead, so that nothing is refused once it was chosen.
 */
function askAbout(entry: PlannedEntry, file: PlannedFile, found: Pick<Compared['unknown'][number], Asked>[]) {
  if (!found.length) return
  const here = (entry.type.here ?? entry.type.made?.type)!
  const asked = new Set([...file.asks].map(plain))
  const all = new Map(entry.unknown.map(one => [plain(one.name), one]))
  for (const { fits, ...each } of found) {
    const name = plain(each.name)
    const field = byNameIn(here.fields).get(name)
    const twice = asked.has(name)
    if (!fits || twice) {
      const why = twice ? 'it is there twice' : field ? `there is a field "${field.name}"` : 'it can’t be a field'
      entry.notices.push(`"${each.name}" is left out, since ${why}.`)
      continue
    }
    file.asks.add(each.name)
    asked.add(name)
    const had = all.get(name)
    if (!had) {
      const first = { ...each, ...(entry.files.length > 1 ? { file: file.path } : {}) }
      entry.unknown.push(first)
      all.set(name, first)
    } else if (had.value === null && each.value !== null) Object.assign(had, each, had.file ? { file: file.path } : {})
    else if (each.value !== null) {
      const kind = kindForBoth(entry.varies?.get(name) ?? had.kind, each.kind)
      if (same(had.value, each.value) && !entry.varies?.has(name)) continue
      entry.varies = (entry.varies ?? new Map()).set(name, kind)
      // Only words can differ between languages in a field of an entry's own. One of the type can be of any kind.
      had.kind = kind === 'tags' || kind === 'long_text' ? kind : 'text'
    }
  }
}
type Asked = 'name' | 'line' | 'kind' | 'value' | 'fits'

/** An entry that is here: what each of its files would change, read back as one file is. */
async function readChanged(
  db: Database,
  person: Person,
  entry: PlannedEntry,
  files: Map<string, string>,
  arriving: Pick<FromZip, 'coming' | 'toBe' | 'pause'>,
) {
  Object.assign(entry, { changes: [], unknown: [], notices: [] })
  for (const file of entry.files) {
    file.asks.clear()
    const read = await readBack(db, person, entry.id, file.text, { ...zippedAs(entry, file, files), ...arriving })
    file.marker = read.marker
    entry.mistakes.push(...read.mistakes.map(each => inFile(entry, file, each)))
    if (read.mistakes.length) continue
    const changes = changesIn(read.reads)
    // The same part can change in more than one of its files, each with a choice of its own.
    if (entry.files.length > 1) {
      const { code, opened } = read.reads[0]!.side
      const { type } = opened
      // One that every language shares is in no language of its own, so only its file says which it is.
      const own = (each: FileChange) =>
        each.about === 'release' ||
        each.about === 'sent' ||
        (each.about === 'value' && type.fields.some(one => one.key === each.field && one.perLanguage))
      entry.changes.push(
        ...changes.map(each => ({
          ...each,
          file: file.path,
          ...(type.languages && own(each) ? { language: each.language ?? code } : {}),
        })),
      )
    } else entry.changes.push(...changes)
    askAbout(
      entry,
      file,
      (read.reads[0]?.compared.unknown ?? []).map(({ extra: _, ...each }) => each),
    )
    entry.notices.push(...read.notices)
  }
  if (!entry.mistakes.length && !entry.changes.length && !entry.unknown.length) entry.is = 'same'
}

/** Whether a field takes a value that a file has for it, or it is empty. */
const fitsIn = (field: Field, value: unknown, person: Person) =>
  isEmpty(value) || checkOne(field, value, person.brand.timeZone, undefined) !== undefined

/**
 * New entries, read through the same reader as any file, with each value checked as a file's is. What only the
 * database can say, such as whether a linked entry may be seen, is checked when they come in.
 */
async function checkNew(
  db: Database,
  person: Person,
  entries: PlannedEntry[],
  files: Map<string, string>,
  { arriving, toBe }: { arriving: Map<string, Linked>; toBe: Channel[] },
  pause: () => Promise<void>,
) {
  const read: { entry: PlannedEntry; type: StoredType; parts: { file: PlannedFile; parts: FileParts }[] }[] = []
  for (const entry of entries) {
    const type = (entry.type.here ?? entry.type.made?.type)!
    const parts: (typeof read)[number]['parts'] = []
    for (const file of entry.files) {
      await pause()
      const { folder } = entry.type
      parts.push({
        file,
        parts:
          folder && file.where
            ? readFolderFile(file.text, { folder: folder.shape, fields: type.fields }, file.where, file.known)
            : readEntry(file.text, { shape: ownShape, type }, othersOf(type, person)),
      })
    }
    read.push({ entry, type, parts })
  }
  // What they link to, by name or by ID, among the entries this person can see.
  const mentioned = new Set<string>()
  for (const { type, parts } of read)
    for (const each of parts) {
      await pause()
      for (const name of mentionedIn(each.parts, type)) mentioned.add(name)
    }
  const asked = [...mentioned]
  const names = asked.filter(each => /^[\w-]+\/[\w-]+$/.test(each))
  const ids = asked.filter(isId)
  const found: Named[] = []
  for (let i = 0; i < Math.max(ids.length, names.length); i += 1000)
    found.push(
      ...(await entriesNamed(db, person.brand.id, { ids: ids.slice(i, i + 1000), names: names.slice(i, i + 1000) })),
    )
  const seen = found.filter(each => levelFor(person, each.type) !== 'none')
  const linked = new Map<string, Linked>()
  for (const { id, name, type, trashed } of seen)
    linked.set(id, { id, type, title: '', trashed }).set(name, linked.get(id)!)
  for (const each of asked) if (arriving.has(each)) linked.set(each, arriving.get(each)!)
  const lookedUp = knownFrom(new Map([...linked].map(([name, each]) => [name, each.id])))
  // The files their file fields name that are here already. Those coming in the zip are in `files`.
  const coming = new Set(files.values())
  const named: { entry: PlannedEntry; problem: Problem; ids: string[] }[] = []
  const rest: RestOf[] = []
  for (const { entry, type, parts } of read) {
    await pause()
    for (const [i, { file, parts: part }] of parts.entries()) {
      const where = (each: Problem) => inFile(entry, file, each)
      entry.mistakes.push(...few(part.problems).map(where))
      // The suggestion of a new type says so once, for the whole folder.
      if (entry.type.here)
        entry.notices.push(
          ...fewNotices(
            (part.nested ?? []).map(name => `"${name}" is left out, since it has names of its own inside it.`),
          ),
        )
      const { said } = part
      // As bringing it in would say, so that the preview shows it first.
      const { code, mistakes } = saidIn(type, person, part, zipTypeOf(entry))
      entry.mistakes.push(...mistakes.filter(each => !part.problems.length || each.code !== 'required').map(where))
      if (said.id && said.id.text !== entry.id && said.id.text !== entry.zipId)
        entry.mistakes.push(
          where({
            code: 'invalid_value',
            line: said.id.line,
            field: 'id',
            message: isId(said.id.text)
              ? 'This is the file of another entry.'
              : 'This isn’t the ID of an entry. Without this line, it comes in as a new one.',
          }),
        )
      const context: Context = {
        ...{ zone: person.brand.timeZone, code, first: type.language, names: new Map(), files: new Map() },
        ids: inTurn(lookedUp, file.known),
        ...{ fromZip: files, left: file.left, ...(file.shown ? { shown: file.shown } : {}) },
      }
      // Its fields of its own, its log and where it goes are read as bringing it in reads them.
      if (!file.where && (part.extra || part.log || part.releases))
        rest.push({
          entry,
          type,
          parts: part,
          context,
          first: i === 0,
          mistake: each => entry.mistakes.push(where(each)),
        })
      const values: Record<string, unknown> = {}
      for (const [id, node] of part.fields) {
        const field = byIdIn(type.fields).get(id)!
        const value = valueIn(field, node, context)
        if ('problem' in value)
          entry.mistakes.push(
            where({ code: 'invalid_value', line: node.line, field: field.key, message: value.problem }),
          )
        else if (field.kind !== 'link' && field.kind !== 'file' && !fitsIn(field, value.value, person))
          entry.mistakes.push(
            where({
              code: 'invalid_value',
              line: node.line,
              field: field.key,
              message: `"${field.name}" must be ${rules[field.kind].expected}.`,
            }),
          )
        else if (i === 0 && (field.title || field.inList)) values[field.key] = value.value
        if (field.kind === 'file' && 'value' in value && Array.isArray(value.value)) {
          const ids = (value.value as string[]).filter(each => !coming.has(each))
          const problem = where({
            code: 'invalid_value',
            line: node.line,
            field: field.key,
            message: `"${field.name}" has a file that isn't there.`,
          })
          if (ids.length) named.push({ entry, problem, ids })
        }
      }
      askAbout(
        entry,
        file,
        part.unknown.map(each => askedAs(type, each)),
      )
      if (i > 0) continue
      const title = type.fields.find(each => each.title)
      if (title && typeof values[title.key] === 'string') entry.title = values[title.key] as string
      entry.values = values
    }
  }
  // A file that is hidden from this person gets the same answer as one that isn't there, as bringing it in gives.
  const may = new Set(await filesFor(db, person, [...new Set(named.flatMap(each => each.ids))]))
  for (const { entry, problem, ids } of named) if (!ids.every(each => may.has(each))) entry.mistakes.push(problem)

  // The rest, and each note as the log's own save checks it, with what was looked up above. A type the zip makes is
  // theirs.
  const made = [...new Set(entries.flatMap(each => (each.type.made ? [each.type.made.type.id] : [])))]
  const maker: Person = {
    ...person,
    types: [...person.types, ...made.map(id => ({ id, private: true }))],
    access: {
      ...person.access,
      types: { ...person.access.types, ...Object.fromEntries(made.map(id => [id, 'edit'])) },
    },
  }
  await checkRest(db, maker, rest, { linked: [linked, arriving], coming, toBe }, pause)
}
