// What bringing in a zip in the app's own shape would do, worked out the same way for the preview and for bringing it
// in. Nothing is saved here. Entries that are here already are read back as one file is, with step 1's rules; new
// ones are read through the same reader, and come in through those rules too. See import-bring.ts.

import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import { setImmediate as othersTurn } from 'node:timers/promises'
import type { FileChange, FileUnknown } from '../../shared/as-file.ts'
import type { Linked } from '../../shared/entries.ts'
import { type Problem, Refused } from '../../shared/errors.ts'
import type { ImportChoices, ImportIs } from '../../shared/imports.ts'
import { freeKey, isEntryKey, makeKey } from '../../shared/keys.ts'
import { levelFor, notFound, type Person, seesEntry } from '../access.ts'
import { copyKey, entriesNamed, findDownloads, idsInUse, type Named } from '../data/as-file.ts'
import type { Database } from '../data/database.ts'
import { nameEntries, similarKeys } from '../data/entries.ts'
import { idFrom, newId } from '../data/ids.ts'
import { countEntries, listTypes, type StoredType } from '../data/types.ts'
import { readFolderFile, type Where } from '../markdown/folder.ts'
import { readEntry } from '../markdown/form.ts'
import { ownShape } from '../markdown/shape.ts'
import { type Context, valueIn } from '../markdown/values.ts'
import { plainOf } from '../markdown/yaml.ts'
import type { Tools } from '../tools.ts'
import { changesIn, type ReadBack, readBack } from './as-file.ts'
import { inTrash } from './entries.ts'
import { guessKind, mentionedIn } from './file-compare.ts'
import { othersOf } from './file-now.ts'
import { filesFor } from './files.ts'
import { heldWith } from './held.ts'
import { type FolderParts, folderParts } from './import-as-is.ts'
import { type Bundle, type EntryFile, isId, openBundle } from './import-read.ts'
import { checkRest, type RestOf } from './import-rest.ts'
import { type PlannedPlace, type PlannedType, planPlace, planTypes, type Unreadable } from './import-types.ts'

/** One file of an entry. */
export interface PlannedFile {
  path: string
  text: string
  /** The version of the copy it was given out as, when this place gave it out. */
  version?: string | undefined
  /** The entry each path in it leads to, and the paths to those of the zip that stay out. */
  known: Map<string, string>
  left: Set<string>
  read?: ReadBack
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
  files: PlannedFile[]
  title: string
  values?: Record<string, unknown>
  changes: FileChange[]
  unknown: FileUnknown[]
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

/** How long reading may take, so that one zip can't keep the app busy. */
const mostTime = 2 * 60_000
const batch = 500

const tooLong = () =>
  new Refused({ code: 'too_large', message: 'This takes too long to read. Bring in fewer files at once.' })

/** Each of these entries by its name, asked a thousand at a time, since SQLite takes only so many values in one query. */
async function namedInBatches(db: Database, brand: string, ids: string[]) {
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

  const counts = await countEntries(db, brand)
  const pause = async () => {
    await othersTurn()
    if (Date.now() > until) throw tooLong()
  }
  const held = heldWith(tools, person, key)
  const into = held.into ? all.find(each => each.id === held.into && levelFor(person, each.id) === 'edit') : undefined
  if (held.into && !into) throw notFound()
  const { place, ahead, types, entries, files, bring, relink, missing } = bundle.asIs
    ? await folderParts(db, person, bundle, all, into, choices, pause)
    : await ownParts(db, person, bundle, all, into, !counts.size, unreadable, pause)
  const staysOut = () =>
    new Set(entries.filter(each => each.mistakes.length).flatMap(each => each.files.map(one => one.path)))
  relink(staysOut())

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
  const coming = new Set(entries.filter(each => each.is === 'added').map(each => each.id))
  for (const [n, entry] of entries.entries()) {
    if (n % 100 === 99) {
      await othersTurn()
      if (Date.now() > until) throw tooLong()
    }
    if (entry.mistakes.length) entry.is = 'unreadable'
    // A file that is just as it was given out changes nothing, without reading it.
    else if (entry.is === 'changed' && isSame(entry)) entry.is = 'same'
    else if (entry.is === 'changed') await readChanged(db, person, entry, files, coming)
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
  for (let i = 0; i < fresh.length; i += batch) {
    await checkNew(db, ahead, fresh.slice(i, i + batch), files, arriving)
    await othersTurn()
    if (Date.now() > until) throw tooLong()
  }
  // Links to what can't be read are left out, so that the rest can come in.
  relink(staysOut())
  for (const entry of entries) {
    if (entry.mistakes.length) entry.is = 'unreadable'
    else if (entry.files.some(file => file.left.size))
      entry.notices.push('Its links to entries that stay out are left out.')
    for (const each of entry.unknown) {
      const had = entry.type.unknown.get(each.name)
      entry.type.unknown.set(each.name, { kind: had?.kind ?? each.kind, count: (had?.count ?? 0) + 1 })
    }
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

  const parts = JSON.stringify([
    key,
    [person.brand.timeZone, person.brand.languages, person.brand.language, place.channels.map(each => each.name)],
    [place.timeZone, place.languages],
    types.map(each => [each.key, each.here?.id, each.here?.marker, each.made?.input, each.folder?.shape]),
    entries.map(each => [
      each.path,
      each.is,
      each.there ? each.id : null,
      each.key,
      each.files.map(one => [one.path, one.read?.marker]),
    ]),
    missing.map(each => each.id),
    [[...files.keys()], bring],
  ])
  const marker = createHash('sha256').update(parts).digest('hex').slice(0, 16)
  for (const each of entries) for (const notice of each.notices) notices.add(notice)
  return { bundle, place, types, entries, missing, unreadable, files, bring, marker, notices: [...notices] }
}

/** The part of a plan about a zip in the app's own shape: the place, its types, and which entry each file is. */
async function ownParts(
  db: Database,
  person: Person,
  bundle: Bundle,
  all: StoredType[],
  into: StoredType | undefined,
  noEntries: boolean,
  unreadable: Unreadable,
  pause: () => Promise<void>,
): Promise<FolderParts> {
  const brand = person.brand.id
  const ours = bundle.from === brand
  const place = await planPlace(db, person, bundle, { types: !all.length, entries: noEntries }, unreadable)
  // The types are checked as if the place already had what the zip adds to it.
  const ahead: Person = {
    ...person,
    brand: { ...person.brand, ...(place.languages ?? {}), timeZone: place.timeZone ?? person.brand.timeZone },
  }
  const types = await planTypes(db, ahead, bundle, all, unreadable, into)
  const typeOf = new Map(types.map(each => [each.key, each]))

  // ------------------------------------------------ files
  // In a place with no entries yet, as when one is restored, each keeps the ID it had, unless another place here has
  // it. In any other, each gets one made from the place and the one it had, which says nothing about which are in use,
  // and is the same when the same zip comes in again, so that it is found.
  const zipFiles = [...bundle.files.keys()]
  const madeFor = new Map(zipFiles.map(id => [id, idFrom(brand, id)]))
  const openable = new Set(await filesFor(db, person, [...zipFiles, ...madeFor.values()]))
  const inUse = await idsInUse(db, 'files', [...zipFiles, ...madeFor.values()])
  const files = new Map<string, string>()
  const bring: string[] = []
  for (const id of zipFiles) {
    const made = madeFor.get(id)!
    if (openable.has(id)) files.set(id, id)
    else if (openable.has(made)) files.set(id, made)
    else {
      const wanted = noEntries && !inUse.has(id) ? id : made
      files.set(id, inUse.has(wanted) ? newId() : wanted)
      bring.push(id)
    }
  }

  // ------------------------------------------------ which entry each file is
  const groups = new Map<string, EntryFile[]>()
  for (const each of bundle.content) {
    const at = `${each.type}/${each.key}`
    groups.set(at, [...(groups.get(at) ?? []), each])
  }
  const texts = new Map<string, string>()
  let read = 0
  for (const each of bundle.content) {
    if (++read % 200 === 0) await pause()
    texts.set(each.path, (await bundle.zip.read(each.file)).toString('utf8'))
  }
  const zipIdOf = (files: EntryFile[]) => {
    for (const file of files) {
      const given = bundle.given.get(file.path)?.id
      if (given) return given
      const said = idIn(texts.get(file.path)!)
      if (said) return said
    }
    return undefined
  }
  const asked = [...groups.values()].map(files => ({ files, zipId: zipIdOf(files) }))
  const ids = asked.flatMap(each => (each.zipId ? [each.zipId, idFrom(brand, each.zipId)] : []))
  const names = asked.flatMap(({ files: [first] }) => {
    const here = typeOf.get(first!.type)?.here
    return here ? [`${here.key}/${first!.key}`] : []
  })
  const found: Named[] = []
  for (let i = 0; i < Math.max(ids.length, names.length); i += 1000)
    found.push(...(await entriesNamed(db, brand, { ids: ids.slice(i, i + 1000), names: names.slice(i, i + 1000) })))
  const idsTaken = await idsInUse(db, 'entries', ids)
  const seen = (each: Named | undefined) => (each && seesEntry(person, each) ? each : undefined)

  const entries: PlannedEntry[] = []
  const pathTo = new Map<string, string>()
  const keysTaken = new Map<string, Set<string>>()
  for (const { files: given, zipId } of asked) {
    const type = typeOf.get(given[0]!.type)!
    const here = type.here
    const stored = here ?? type.made?.type
    const first = stored?.language
    const sorted = [...given].sort((a, b) => Number(b.code === first) - Number(a.code === first))
    const path = sorted[0]!.path
    const zipKey = sorted[0]!.key
    const made = zipId && idFrom(brand, zipId)
    const byId = zipId
      ? (seen(found.find(each => each.id === zipId)) ?? seen(found.find(each => each.id === made)))
      : undefined
    const byKey = here && !zipId ? seen(found.find(each => each.name === `${here.key}/${zipKey}`)) : undefined
    const there = here && (byId?.type === here.id ? byId : byKey)
    let key = zipKey
    if (!there && here && found.some(each => each.type === here.id && each.key === zipKey)) {
      const taken = keysTaken.get(here.id) ?? new Set(await similarKeys(db, here.id, zipKey))
      keysTaken.set(here.id, taken)
      key = freeKey(zipKey, taken, '-')
      taken.add(key)
    }
    if (!isEntryKey(key)) key = makeKey(key, '-') || 'entry'
    const wanted = zipId && (noEntries && !idsTaken.has(zipId) ? zipId : made)
    const id = there?.id ?? (wanted && !idsTaken.has(wanted) ? wanted : newId())
    entries.push({
      path,
      type,
      is: there ? 'changed' : 'added',
      there: Boolean(there),
      id,
      key,
      ...(zipId && zipId !== id ? { zipId } : {}),
      files: sorted.map(each => ({
        path: each.path,
        text: texts.get(each.path)!,
        ...(ours ? { version: bundle.given.get(each.path)?.version } : {}),
        known: new Map(),
        left: new Set<string>(),
      })),
      title: zipKey,
      changes: [],
      unknown: [],
      // An entry in the trash isn't changed until someone restores it, as in the app, so that the rest still comes in.
      mistakes: [...type.refused, ...(there?.trashed ? inTrash().problems : [])],
      notices: [],
    })
    for (const each of sorted) pathTo.set(each.path, id)
  }
  const relink = (out: Set<string>) => {
    for (const entry of entries) for (const file of entry.files) Object.assign(file, knownIn(file, pathTo, out))
  }

  return { place, ahead, types, entries, files, bring, relink, missing: [] }
}

/** The ID a file of an entry says at its top, without reading the rest. */
const idIn = (text: string) =>
  /^id:[ \t]*["']?([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})["']?[ \t]*$/m.exec(text.split(/\n---[ \t]*\n/)[0]!)?.[1]

/** The entry that each path in a file leads to, from where the file is, as an export writes them. */
function knownIn(file: Pick<PlannedFile, 'path' | 'text'>, pathTo: Map<string, string>, out: Set<string>) {
  const known = new Map<string, string>()
  const left = new Set<string>()
  for (const [written] of file.text.matchAll(/[^\s[\]()<>,"'`|]+\.md\b/g)) {
    let path = written
    try {
      path = decodeURI(written)
    } catch {}
    const to = posix.join(posix.dirname(file.path), path)
    const id = pathTo.get(to)
    if (id && out.has(to)) for (const each of [written, path]) left.add(each)
    else if (id) for (const each of [written, path]) known.set(each, id)
  }
  return { known, left }
}

// ---------------------------------------------------------------- entries

/** A mistake in a file after an entry's first, of a type with a file for each language, says which file it is in. */
const inFile = (entry: PlannedEntry, file: PlannedFile, problem: Problem): Problem =>
  file === entry.files[0] ? problem : { ...problem, field: `${file.path}${problem.field ? `:${problem.field}` : ''}` }

/** What the zip calls an entry's type, which its files say at their top. */
export const zipTypeOf = (type: PlannedType) => type.made?.read?.type ?? type.key

/** How a file of a folder brought as it is is read back: through its shape, and with the pictures it shows. */
export const asRead = (type: PlannedType, file: PlannedFile) =>
  type.folder && file.where
    ? {
        folder: { shape: type.folder.shape, where: file.where },
        ...(file.shown ? { shown: file.shown } : {}),
        ...(file.kept ? { kept: file.kept } : {}),
      }
    : {}

/** An entry that is here: what each of its files would change, read back as one file is. */
async function readChanged(
  db: Database,
  person: Person,
  entry: PlannedEntry,
  files: Map<string, string>,
  coming: Set<string>,
) {
  for (const file of entry.files) {
    const read = await readBack(db, person, entry.id, file.text, {
      version: file.version,
      known: file.known,
      files,
      left: file.left,
      coming,
      // What the zip called it, as bringing it in says too.
      as: { id: entry.zipId, type: zipTypeOf(entry.type) },
      ...asRead(entry.type, file),
    })
    file.read = read
    entry.mistakes.push(...read.mistakes.map(each => inFile(entry, file, each)))
    if (read.mistakes.length) continue
    entry.changes.push(...changesIn(read.reads))
    if (file === entry.files[0])
      entry.unknown.push(...(read.reads[0]?.compared.unknown ?? []).map(({ extra: _, ...each }) => each))
    entry.notices.push(...read.notices)
  }
  if (!entry.mistakes.length && !entry.changes.length && !entry.unknown.length) entry.is = 'same'
}

/**
 * New entries, read through the same reader as any file, with each value checked as a file's is. What only the
 * database can say, such as whether a linked entry may be seen, is checked when they come in.
 */
async function checkNew(
  db: Database,
  person: Person,
  entries: PlannedEntry[],
  files: Map<string, string>,
  arriving: Map<string, Linked>,
) {
  const read = entries.map(entry => {
    const type = (entry.type.here ?? entry.type.made?.type)!
    return {
      entry,
      type,
      parts: entry.files.map(file => ({
        file,
        parts: entry.type.folder
          ? readFolderFile(file.text, { folder: entry.type.folder.shape, fields: type.fields }, file.where!, file.known)
          : readEntry(file.text, { shape: ownShape, type }, othersOf(type, person)),
      })),
    }
  })
  // What they link to, by name or by ID, among the entries this person can see.
  const asked = [...new Set(read.flatMap(({ type, parts }) => parts.flatMap(each => mentionedIn(each.parts, type))))]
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
  // The files their file fields name that are here already. Those coming in the zip are in `files`.
  const coming = new Set(files.values())
  const named: { entry: PlannedEntry; problem: Problem; ids: string[] }[] = []
  const rest: RestOf[] = []
  for (const { entry, type, parts } of read)
    for (const [i, { file, parts: part }] of parts.entries()) {
      const where = (each: Problem) => inFile(entry, file, each)
      entry.mistakes.push(...part.problems.map(where))
      const said = part.said
      if (said.type && said.type.text !== type.key && said.type.text !== zipTypeOf(entry.type))
        entry.mistakes.push(
          where({
            code: 'invalid_value',
            line: said.type.line,
            field: 'type',
            message: "This is the file of another type's entry.",
          }),
        )
      // As bringing it in would say, so that the preview shows it first.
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
      const code = said.language?.text ?? type.language
      if (type.languages && !person.brand.languages.includes(code))
        entry.mistakes.push(
          where({
            code: 'invalid_value',
            line: said.language?.line ?? 2,
            field: 'language',
            message: `There is no language "${code}" here.`,
          }),
        )
      const ids = new Map(file.known)
      for (const [name, each] of linked) ids.set(name, each.id)
      const context: Context = {
        ...{ zone: person.brand.timeZone, code, first: type.language, names: new Map(), ids, files: new Map() },
        ...{ fromZip: files, left: file.left, ...(file.shown ? { shown: file.shown } : {}) },
      }
      // Its fields of its own, its log and where it goes are read as bringing it in reads them.
      if (!entry.type.folder && (part.extra || part.log || part.releases))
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
        const field = type.fields.find(each => each.id === id)!
        const value = valueIn(field, node, context)
        if ('problem' in value)
          entry.mistakes.push(
            where({ code: 'invalid_value', line: node.line, field: field.key, message: value.problem }),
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
      if (i > 0) continue
      const title = type.fields.find(each => each.title)
      if (title && typeof values[title.key] === 'string') entry.title = values[title.key] as string
      entry.values = values
      entry.unknown = part.unknown.map(({ name, line, node }) => ({
        name,
        line,
        kind: guessKind(node),
        value: plainOf(node),
      }))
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
  await checkRest(db, maker, rest, { linked: [linked, arriving], coming })
}
