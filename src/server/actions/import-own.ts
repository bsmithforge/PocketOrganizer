// The part of planning an import that is about files the app wrote: a zip in its own shape, or some of its files by
// themselves, such as one that was downloaded alone or taken out of an export. Which entry each is, and where its
// links lead. A folder brought as it is is planned in import-as-is.ts.

import { posix } from 'node:path'
import type { Problem } from '../../shared/errors.ts'
import { isEntryKey, isKey, keyGiver, makeKey } from '../../shared/keys.ts'
import { codeOf } from '../../shared/languages.ts'
import { levelFor, type Person, seesEntry } from '../access.ts'
import { copyKey, entriesNamed, findDownloads, idsInUse, type Named } from '../data/as-file.ts'
import type { Database } from '../data/database.ts'
import { keysIn } from '../data/entries.ts'
import { idFrom, newId } from '../data/ids.ts'
import { mainLanguage } from '../data/languages.ts'
import type { StoredType } from '../data/types.ts'
import { knownFrom } from '../markdown/known.ts'
import { versionOf } from '../markdown/shape.ts'
import { everyCode } from './as-file.ts'
import { inTrash } from './entries.ts'
import { layoutOf } from './file-now.ts'
import { filesFor } from './files.ts'
import type { FolderParts } from './import-as-is.ts'
import type { PlannedEntry, PlannedFile } from './import-plan.ts'
import { type Bundle, type EntryFile, isId } from './import-read.ts'
import { planPlace, planTypes, type Unreadable } from './import-types.ts'

// ---------------------------------------------------------------- files of the app's own in a folder

/** What a file says of itself on a line of its top, where no name inside another can be. */
const said = (top: string, name: string) =>
  new RegExp(`^${name}:(.*)$`, 'm')
    .exec(top)?.[1]
    ?.trim()
    .replace(/^(["'])(.*)\1$/, '$2')
const topOf = (text: string) =>
  /^\uFEFF?---[ \t]*\n([\s\S]*?\n)---[ \t]*(?:\n|$)/.exec(text.replace(/\r\n?/g, '\n'))?.[1]

/**
 * What the app writes at the top of each of its files: the entry's type, its ID, made as the app makes them, and its
 * short name or the language it is in. Only a file with all of them is the app's own, so that someone's own files
 * keep a field called "type" or "id".
 */
function ownTop(text: string) {
  const top = topOf(text)
  if (!top) return undefined
  const [type, id, key, language] = ['type', 'id', 'key', 'language'].map(name => said(top, name))
  if (!type || !isKey(type) || !id || !isId(id) || !/^.{14}[57]/.test(id)) return undefined
  if (key === undefined ? !language || codeOf(language) !== language : !isEntryKey(key)) return undefined
  return { type, id, key, language, version: said(top, '_version') }
}

/** Takes the files the app wrote out of a folder brought as it is, so that they are read as what they are. */
export function takeOwn(bundle: Bundle, texts: Map<string, string>) {
  const { asIs } = bundle
  if (!asIs) return
  const own = asIs.files.flatMap(each => {
    const top = ownTop(texts.get(each.path)!)
    return top ? [{ ...each, top }] : []
  })
  // A file of another language than the first doesn't say the short name, which its file name starts with.
  const keys = new Map(own.flatMap(({ top }) => (top.key ? [[top.id, top.key]] : [])))
  const nameOf = (within: string, language = '') => {
    const name = posix.basename(within).replace(/\.\w+$/, '')
    return makeKey(name === language ? posix.basename(posix.dirname(within)) : name.replace(`.${language}`, ''), '-')
  }
  bundle.content = own.map(({ path, within, file, top: { type, id, key, language, version } }) => ({
    ...{ path, file, type, id, key: key ?? keys.get(id) ?? (nameOf(within, language) || 'entry') },
    ...(language ? { code: language } : {}),
    ...(version ? { version } : {}),
  }))
  const taken = new Set(own.map(each => each.path))
  asIs.files = asIs.files.filter(each => !taken.has(each.path))
}

/**
 * The names that a path in a file of the app's own can stand for, such as "person/jo-park" for "../person/jo-park.md",
 * from where an export has the file. With a file for each language, each entry has a folder of its own.
 */
function namesAt({ type, key, code }: EntryFile, path: string, languages: string[]): string[] {
  const from = code ? [`content/${type}/${key}`, `content/${type}`] : [`content/${type}`]
  return from.flatMap(folder => {
    const parts = posix.join(folder, path).replace(/\.md$/, '').split('/')
    const [at, ofType, name, language] = parts
    if (at !== 'content' || !name || parts.length > 4) return []
    return language === undefined || languages.includes(language) ? [`${ofType}/${name}`] : []
  })
}

/**
 * Every path to a Markdown file that a text has, as it is written and as a path. Each word is looked at by itself, since
 * a picture inside a text is one word that can be a million letters long.
 */
const pathsIn = (text: string) =>
  [...text.matchAll(/[^\s[\]()<>,"'`|]+/g)].flatMap(([word]) => {
    const written = word.includes('.md') ? /^.+\.md\b/.exec(word)?.[0] : undefined
    if (!written) return []
    try {
      return [{ written, path: decodeURI(written) }]
    } catch {
      return [{ written, path: written }]
    }
  })

/** What is wrong with the files of one entry when two are in the same language. */
export function twiceIn(files: { path: string; code?: string | undefined }[]): Problem[] {
  const codes = new Set<string | undefined>()
  return files.flatMap(({ path, code }) => {
    const isThere = codes.has(code)
    codes.add(code)
    const message = 'This is another file of the same entry, in the same language. Bring in only one of them.'
    return isThere ? [{ code: 'invalid_value', field: path, message }] : []
  })
}

// ---------------------------------------------------------------- the plan

/** The part of a plan about files the app wrote: the place, its types, and which entry each file is. */
export async function ownParts(
  db: Database,
  person: Person,
  bundle: Bundle,
  all: StoredType[],
  into: StoredType | undefined,
  /** Whether the place has no types yet, and no entries. */
  empty: { types: boolean; entries: boolean },
  unreadable: Unreadable,
  texts: Map<string, string>,
  pause: () => Promise<void>,
): Promise<FolderParts> {
  const brand = person.brand.id
  const ours = bundle.from === brand
  const place = await planPlace(db, person, bundle, empty, unreadable)
  // The types are checked as if the place already had what the zip adds to it.
  const ahead: Person = {
    ...person,
    brand: { ...person.brand, ...(place.languages ?? {}), timeZone: place.timeZone ?? person.brand.timeZone },
  }
  const types = await planTypes(db, ahead, bundle, all, unreadable, into)
  const typeOf = new Map(types.map(each => [each.key, each]))

  // ------------------------------------------------ which entry each file is
  // Files by themselves say it at their top. In a zip, it is where they are.
  // In a place with no entries yet, as when one is restored, each keeps the ID it had, unless another place here has
  // it. In any other, each gets one made from its type and the one it had, so that it is found when the same zip comes
  // in again. Whoever may change a type sees all of its entries, so that never tells of one they can't see.
  const alone = bundle.asIs !== undefined
  const groups = Map.groupBy(bundle.content, each => each.id ?? `${each.type}/${each.key}`)
  const zipIdOf = (files: EntryFile[]) => {
    for (const file of files) {
      const id = file.id ?? bundle.given.get(file.path)?.id ?? idIn(texts.get(file.path)!)
      if (id) return id
    }
    return undefined
  }
  const asked = [...groups.values()].map(files => ({ files, zipId: zipIdOf(files) }))
  const typeIdOf = (key: string) => {
    const { here, made } = typeOf.get(key)!
    return (here ?? made?.type)?.id ?? bundle.newType(key)
  }
  /** The IDs that an entry of the zip may have here: its own, and the one it got in its type, or in the one it says. */
  const idsOf = (type: string, zipId: string) => {
    const said = into && all.find(each => each.key === type && levelFor(person, each.id) !== 'none')
    return [zipId, idFrom(typeIdOf(type), zipId), ...(said ? [idFrom(said.id, zipId)] : [])]
  }
  const ids = asked.flatMap(({ files: [first], zipId }) => (zipId ? idsOf(first!.type, zipId) : []))
  const names = asked.flatMap(({ files: [first] }) => {
    const here = typeOf.get(first!.type)?.here
    return here ? [`${here.key}/${first!.key}`] : []
  })
  // What the links of files by themselves lead to isn't in the zip, so it is looked up by its name.
  const { languages } = person.brand
  const linked = new Map<string, string[]>()
  if (alone)
    for (const file of bundle.content)
      for (const { path } of pathsIn(texts.get(file.path)!))
        linked.set(`${file.path}\n${path}`, namesAt(file, path, languages))
  names.push(...new Set([...linked.values()].flat()))
  const found: Named[] = []
  for (let i = 0; i < Math.max(ids.length, names.length); i += 1000)
    found.push(...(await entriesNamed(db, brand, { ids: ids.slice(i, i + 1000), names: names.slice(i, i + 1000) })))
  const idsTaken = empty.entries ? await idsInUse(db, 'entries', ids) : new Set<string>()
  const seen = (each: Named | undefined) => (each && seesEntry(person, each) ? each : undefined)
  const foundAt = new Map(found.map(each => [each.id, each]))
  const foundBy = new Map(found.map(each => [each.name, each]))

  const entries: PlannedEntry[] = []
  const pathTo = new Map<string, string>()
  const pathById = new Map<string, string>()
  /** The path of each entry's file by the name that others link to it by. */
  const pathOf = new Map<string, string>()
  /** Gives short names that are free in each type, whose own are asked for once. */
  const keysFor = new Map<PlannedEntry['type'], ReturnType<typeof keyGiver>>()
  for (const { files: given, zipId } of asked) {
    await pause()
    const type = typeOf.get(given[0]!.type)!
    const here = type.here
    const stored = here ?? type.made?.type
    const first = stored?.language
    const sorted = [...given].sort((a, b) => Number(b.code === first) - Number(a.code === first))
    const path = sorted[0]!.path
    const zipKey = sorted[0]!.key
    const byId = zipId ? idsOf(type.key, zipId).flatMap(each => seen(foundAt.get(each)) ?? [])[0] : undefined
    const byKey = here && !zipId ? seen(foundBy.get(`${here.key}/${zipKey}`)) : undefined
    const there = here && (byId?.type === here.id ? byId : byKey)
    let key = isEntryKey(zipKey) ? zipKey : makeKey(zipKey, '-') || 'entry'
    if (!there) {
      const keyFor = keysFor.get(type) ?? keyGiver(here ? await keysIn(db, here.id) : [], '-')
      keysFor.set(type, keyFor)
      key = keyFor(key)
    }
    const made = zipId ? idFrom(typeIdOf(type.key), zipId) : newId()
    const id = there?.id ?? (zipId && empty.entries && !idsTaken.has(zipId) ? zipId : made)
    const mistakes: Problem[] = [...type.refused]
    // An entry in the trash isn't changed until someone restores it, as in the app, so that the rest still comes in.
    if (there?.trashed) mistakes.push(...inTrash().problems)
    // Only said of one this person can see. One that is hidden comes in as one that isn't here does.
    if (alone && here && byId && !there) {
      const message = into
        ? `This list holds ${into.plural.toLowerCase()} only.`
        : 'This is the file of another type’s entry.'
      mistakes.push({ code: 'invalid_value', field: 'type', message })
    }
    const other = pathById.get(id)
    if (other) mistakes.push({ code: 'invalid_value', message: isSameEntry(other) })
    else pathById.set(id, path)
    mistakes.push(...twiceIn(sorted))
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
        known: knownFrom(),
        left: new Set<string>(),
        asks: new Set<string>(),
      })),
      title: zipKey,
      changes: [],
      unknown: [],
      mistakes,
      notices: [],
    })
    for (const each of sorted) pathTo.set(each.path, id)
    for (const name of new Set([`${type.key}/${zipKey}`, `${here?.key ?? type.key}/${zipKey}`])) pathOf.set(name, path)
  }
  if (alone) await knowCopies(db, person, bundle, entries)
  const { files, bring } = await ownFiles(db, person, bundle, entries, empty.entries)

  /** Where a path in a file leads: the entry, and its file when it comes in too. */
  const leadsTo = (file: PlannedFile, path: string) => {
    const at = posix.join(posix.dirname(file.path), path)
    const id = pathTo.get(at)
    if (id) return { id, at }
    for (const name of linked.get(`${file.path}\n${path}`) ?? []) {
      const at = pathOf.get(name)
      if (at) return { id: pathTo.get(at)!, at }
      const there = foundBy.get(name)
      if (there && levelFor(person, there.type) !== 'none') return { id: there.id }
    }
    return undefined
  }
  const relink = async (out: Set<string>) => {
    for (const entry of entries)
      for (const file of entry.files) {
        await pause()
        const known = new Map<string, string>()
        file.left = new Set()
        for (const { written, path } of pathsIn(file.text)) {
          const to = leadsTo(file, path)
          if (to?.at !== undefined && out.has(to.at)) for (const each of [written, path]) file.left.add(each)
          else if (to) for (const each of [written, path]) known.set(each, to.id)
        }
        file.known = knownFrom(known)
      }
  }
  return { place, ahead, types, entries, files, bring, relink, missing: [] }
}

/**
 * The file here that each file of a zip is, or will be, by the ID the zip gives it, and those to bring. In a place with
 * no entries yet, each keeps the ID it had, unless another place here has it. In any other, each gets one made from the
 * first entry that uses it and the one it had, so that it is found when the same zip comes in again.
 */
async function ownFiles(db: Database, person: Person, bundle: Bundle, entries: PlannedEntry[], noEntries: boolean) {
  const zipFiles = [...bundle.files.keys()]
  const usedBy = new Map<string, Set<string>>(zipFiles.map(id => [id, new Set()]))
  if (zipFiles.length)
    for (const entry of entries)
      for (const { text } of entry.files)
        for (const [id] of text.matchAll(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g)) usedBy.get(id)?.add(entry.id)
  // One that no entry uses is only for whoever brings it.
  const madeFor = new Map(
    [...usedBy].map(([id, by]) => [
      id,
      [...(by.size ? by : [`${person.brand.id} ${person.id}`])].map(each => idFrom(each, id)),
    ]),
  )
  const openable = new Set(await filesFor(db, person, [...zipFiles, ...[...madeFor.values()].flat()]))
  const inUse = noEntries ? await idsInUse(db, 'files', zipFiles) : new Set<string>()
  const files = new Map<string, string>()
  const bring: string[] = []
  for (const [id, made] of madeFor) {
    const there = [id, ...made].find(each => openable.has(each))
    files.set(id, there ?? (noEntries && !inUse.has(id) ? id : made[0]!))
    if (!there) bring.push(id)
  }
  return { files, bring }
}

const isSameEntry = (path: string) => `"${path}" is a file of the same entry. Bring in only one of them.`

/** The ID a file of an entry says at its top, without reading the rest. */
const idIn = (text: string) => {
  const id = said(topOf(text) ?? '', 'id')
  return id && isId(id) ? id : undefined
}

/**
 * Which copy each file by itself was given out as. One that was downloaded alone says so at its end. One taken out of
 * an export doesn't. Its version is made from what it says, so it is only known while that is just as it was given out.
 */
async function knowCopies(db: Database, person: Person, bundle: Bundle, entries: PlannedEntry[]) {
  const said = new Map(bundle.content.map(each => [each.path, each]))
  const asked = entries.flatMap(entry => {
    const here = entry.type.here
    if (!here || !entry.there) return []
    return entry.files.map(file => {
      const { version, code } = said.get(file.path)!
      const together = layoutOf(here, person) === 'first_language_first'
      const language = together ? everyCode : !code || code === here.language ? mainLanguage : code
      return {
        file,
        says: version !== undefined,
        copy: { entry: entry.id, language, version: version ?? versionOf(file.text) },
      }
    })
  })
  const copies = await findDownloads(
    db,
    person.id,
    asked.map(each => each.copy),
  )
  for (const { file, says, copy } of asked) {
    if (!says && !copies.has(copyKey(copy))) continue
    file.version = copy.version
    bundle.given.set(file.path, { id: copy.entry, language: copy.language, version: copy.version })
  }
}

/** A folder that holds files the app wrote beside others, as one: the type both come into is there once. */
export async function together(db: Database, own: FolderParts, folder: FolderParts): Promise<FolderParts> {
  const type = folder.types[0]!
  const isShared = (each: PlannedEntry['type']) => each.here !== undefined && each.here === type.here
  const paths = new Map(own.entries.filter(each => each.there).map(each => [each.id, each.path]))
  const keys = new Set<string>()
  for (const entry of own.entries) {
    if (!isShared(entry.type)) continue
    if (!entry.there) keys.add(entry.key)
    entry.zipType = entry.type.key
    entry.type = type
  }
  for (const entry of folder.entries)
    if (entry.there && paths.has(entry.id))
      entry.mistakes.push({
        code: 'invalid_value',
        message: isSameEntry(paths.get(entry.id)!),
      })
  const alike = folder.entries.filter(each => !each.there && keys.has(each.key))
  if (alike.length) {
    const taken = [...(await keysIn(db, type.here!.id)), ...keys, ...folder.entries.map(each => each.key)]
    const keyFor = keyGiver(taken, '-')
    for (const entry of alike) entry.key = keyFor(entry.key)
  }
  return {
    place: folder.place,
    ahead: folder.ahead,
    types: [type, ...own.types.filter(each => !isShared(each))],
    entries: [...folder.entries, ...own.entries],
    files: new Map([...own.files, ...folder.files]),
    bring: [...own.bring, ...folder.bring],
    relink: async out => {
      await own.relink(out)
      await folder.relink(out)
    },
    missing: folder.missing.filter(each => !paths.has(each.id)),
  }
}
