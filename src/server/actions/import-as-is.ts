// The part of planning an import that is about a folder brought as it is: reading its files, the type they come into,
// which entry each is, and where their links and pictures lead. See import-folder.ts for its shape.

import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import { can } from '../../shared/access.ts'
import { Refused } from '../../shared/errors.ts'
import type { ImportChoices } from '../../shared/imports.ts'
import { freeKey, makeKey } from '../../shared/keys.ts'
import { most } from '../../shared/types.ts'
import { levelFor, type Person, seesEntry } from '../access.ts'
import { entriesNamed, type Named } from '../data/as-file.ts'
import {
  addCollection,
  type CollectionFile,
  collectionFilesAt,
  collectionPaths,
  collectionsOf,
  replaceFiles,
  shapeCollection,
} from '../data/collections.ts'
import type { Database } from '../data/database.ts'
import { nameEntries, readMany } from '../data/entries.ts'
import { filesWithHashes } from '../data/files.ts'
import { newId } from '../data/ids.ts'
import { inMain } from '../data/languages.ts'
import { listChannels } from '../data/sending.ts'
import type { StoredType } from '../data/types.ts'
import type { FolderShape } from '../markdown/folder.ts'
import { inTurn, knownFrom } from '../markdown/known.ts'
import { versionOf } from '../markdown/shape.ts'
import { inTrash, languageIn } from './entries.ts'
import { tidyName } from './file-check.ts'
import { nowOfMany, othersOf } from './file-now.ts'
import { filesFor } from './files.ts'
import { type FolderFile, planFolder } from './import-folder.ts'
import { twiceIn } from './import-own.ts'
import type { Plan, PlannedEntry } from './import-plan.ts'
import type { Bundle } from './import-read.ts'
import type { PlannedPlace, PlannedType } from './import-types.ts'
import { typeFrom } from './types.ts'

export interface FolderParts {
  place: PlannedPlace
  ahead: Person
  types: PlannedType[]
  entries: PlannedEntry[]
  /** The file here that each picture the files show will be, by its path in the zip, and those to bring. */
  files: Map<string, string>
  bring: string[]
  /** Works out again where the links of each file lead, leaving out the entries that stay out. */
  relink: (out: Set<string>) => Promise<void>
  /** Entries of a folder brought before whose files it doesn't have now, which can go to the trash. */
  missing: Plan['missing']
}

export async function folderParts(
  db: Database,
  person: Person,
  bundle: Bundle,
  all: StoredType[],
  into: StoredType | undefined,
  choices: Pick<ImportChoices, 'shape' | 'languages'> | undefined,
  texts: Map<string, string>,
  /** The types that other files of the same folder come into, by their keys in the zip. */
  others: string[],
  pause: () => Promise<void>,
): Promise<FolderParts> {
  const asIs = bundle.asIs!
  if (!asIs.files.length)
    throw new Refused({ code: 'invalid_value', field: 'file', message: 'There are no Markdown files in this folder.' })
  const { brand } = person
  const read: FolderFile[] = asIs.files.map(({ path, within }) => ({ path, within, text: texts.get(path)! }))
  const typeKey = into?.key ?? freeKey(makeKey(asIs.name, '-') || 'folder', others, '-')
  // A folder brought into its type before is read in the shape it had then, and each of its files is compared with
  // the copy it had then. A folder with another name is another folder, which is kept apart, with a shape of its own.
  const collection = into && (await collectionsOf(db, brand.id, into.id)).findLast(each => each.name === asIs.name)
  const isOne = into && !into.languages
  const lacks = (code: string) => (isOne ? code !== into.language : !brand.languages.includes(code))
  const adds = !isOne && choices?.languages !== false && can(person.access, 'types')
  const folder = await planFolder(person, asIs, read, into, choices?.shape?.[typeKey], {
    kept: collection?.shape as FolderShape | undefined,
    comesIn: code => adds || !lacks(code),
    pause,
  })

  // ------------------------------------------------ languages the place doesn't have yet
  const place: PlannedPlace = { channels: [], refused: [] }
  const lacking = folder.languages.filter(lacks)
  const out = new Set(folder.out)
  if (lacking.length && !isOne && can(person.access, 'types')) place.lacking = lacking
  if (lacking.length && adds)
    place.languages = { languages: [...brand.languages, ...lacking], language: brand.language }
  else if (lacking.length) {
    if (isOne)
      place.refused.push({
        code: 'invalid_value',
        message: `"${into.plural}" are written in one language. Files in others stay out.`,
      })
    else if (choices?.languages !== false)
      place.refused.push({
        code: 'not_allowed',
        message: 'Only people who may change types can add languages. Files in them stay out.',
      })
    for (const entry of folder.entries)
      entry.files = entry.files.filter(file => {
        const stays = lacking.includes(file.where.language!)
        if (stays) out.add(file.path)
        return !stays
      })
  }
  const ahead: Person = { ...person, brand: { ...brand, ...(place.languages ?? {}) } }
  if (folder.rare)
    place.refused.push({
      code: 'invalid_value',
      message: `A type can have up to ${most.fields} fields, so the ${folder.rare === 1 ? 'name that the fewest files use is' : `${folder.rare} names that the fewest files use are`} left out.`,
    })

  // ------------------------------------------------ the type
  const type: PlannedType = {
    key: typeKey,
    refused: [],
    unknown: new Map(),
    folder: {
      shape: folder.shape,
      ...(folder.suggested ? { suggested: folder.suggested, also: folder.had } : {}),
      name: asIs.name,
      ...(collection ? { collection: collection.id } : {}),
    },
  }
  if (into) {
    type.here = into
    // Files as they are never say where their entries were sent, so someone who may send is asked. A type that keeps
    // its channels while it doesn't send has nothing to say it in.
    if (into.sending && into.channels.length && can(person.access, 'send')) {
      const theirs = new Set(into.channels.map(each => each.id))
      const channels = (await listChannels(db, brand.id)).filter(each => theirs.has(each.id) && !each.removed)
      if (channels.length) type.folder!.past = channels.map(({ id, name }) => ({ id, name }))
    }
  } else {
    const input = folder.input!
    type.called = { name: input.name, plural: input.plural }
    if (!can(person.access, 'types'))
      type.refused.push({
        code: 'not_allowed',
        message: `Only people who may change types can make "${input.plural}".`,
      })
    else {
      const key = freeKey(
        makeKey(input.name, '-').replace(/^[\d-]+/, '') || 'type',
        all.map(each => each.key),
        '-',
      )
      const made = await typeFrom(db, ahead, { ...input, key })
      if (made.problems.length) type.refused.push(...made.problems)
      else
        type.made = {
          input: { ...input, key },
          type: { ...made.type, id: bundle.newType(typeKey), marker: 0 } as StoredType,
        }
    }
  }
  if (folder.entries.length && folder.entries.every(each => !each.files.length))
    type.refused.push({ code: 'not_allowed', message: `Its files are in ${folder.languages[0]}, which isn't here.` })

  // ------------------------------------------------ which entry each is: by its file's place in the folder, then its name
  const rows = collection
    ? await collectionFilesAt(
        db,
        brand.id,
        collection.id,
        folder.entries.flatMap(each => each.files.map(file => file.within)),
      )
    : []
  const rowAt = new Map(rows.map(each => [each.path, each]))
  const found: Named[] = []
  const names = into ? folder.entries.map(each => `${into.key}/${each.key}`) : []
  const ids = [...new Set(rows.map(each => each.entry))]
  for (let i = 0; i < Math.max(names.length, ids.length); i += 1000)
    found.push(...(await entriesNamed(db, brand.id, { ids: ids.slice(i, i + 1000), names: names.slice(i, i + 1000) })))
  const visible = found.filter(one => into && one.type === into.id && seesEntry(person, one))
  const byId = new Map(visible.map(one => [one.id, one]))
  const inRows = new Set(rows.map(one => one.entry))
  // One whose file is elsewhere in the folder isn't found again by its name.
  const byKey = new Map(visible.filter(one => !inRows.has(one.id)).map(one => [one.key, one]))
  const entries: PlannedEntry[] = []
  for (const each of folder.entries) {
    if (!each.files.length) continue
    const row = each.files.map(file => rowAt.get(file.within)).find(Boolean)
    const there = (row && byId.get(row.entry)) || byKey.get(each.key)
    if (there) byKey.delete(there.key)
    entries.push({
      path: each.files[0]!.path,
      type,
      is: there ? 'changed' : 'added',
      there: Boolean(there),
      id: there?.id ?? newId(),
      key: each.key,
      files: each.files.map(file => ({
        path: file.path,
        text: file.text,
        within: file.within,
        where: file.where,
        known: knownFrom(),
        left: new Set(),
        asks: new Set(),
        shown: new Map(),
        ...(rowAt.get(file.within)?.entry === there?.id && there
          ? { kept: { file: rowAt.get(file.within)!.file, state: rowAt.get(file.within)!.state } }
          : {}),
      })),
      title: each.files[0]!.where.named,
      changes: [],
      unknown: [],
      mistakes: [
        ...type.refused,
        ...(there?.trashed ? inTrash().problems : []),
        // Such as about.md beside about.mdx, or beside about.en.md in a place in English.
        ...twiceIn(each.files.map(({ path, where }) => ({ path, code: where.language }))),
      ],
      notices: [],
    })
  }

  // ------------------------------------------------ links between them, and the pictures they show
  const within = new Map(asIs.files.map(each => [each.path, each.within]))
  const entryAt = new Map<string, PlannedEntry>()
  const named = new Map<string, PlannedEntry>()
  for (const entry of entries)
    for (const file of entry.files) {
      const at = within.get(file.path)!
      entryAt.set(at, entry)
      const stem = at.replace(/\.(?:md|mdx|markdown)$/i, '')
      for (const name of [posix.basename(stem), stem]) if (!named.has(name)) named.set(name, entry)
    }
  const files = new Map<string, string>()
  const bring: string[] = []
  const relink = async (left: Set<string>) => {
    const stays = (entry: PlannedEntry) => entry.files.some(file => left.has(file.path) || out.has(file.path))
    // As notes apps link to them, which is the same in every file.
    const byName = new Map<string, string>()
    if (folder.shape.wiki) for (const [name, entry] of named) if (!stays(entry)) byName.set(name, entry.id)
    const everywhere = knownFrom(byName)
    for (const entry of entries)
      for (const file of entry.files) {
        await pause()
        const known = new Map<string, string>()
        file.left = new Set()
        const from = posix.dirname(within.get(file.path)!)
        for (const { written, path, picture } of addressesIn(file.text)) {
          const to = path.startsWith('/') ? path.slice(1) : posix.join(from, path)
          const linked = entryAt.get(to)
          if (linked && stays(linked)) file.left.add(written)
          else if (linked) for (const each of new Set([written, path])) known.set(each, linked.id)
          const other = picture && !linked ? asIs.others.get(to) : undefined
          if (!other) continue
          const zipPath = other.path
          file.shown!.set(path, zipPath)
          if (!files.has(zipPath)) {
            files.set(zipPath, newId())
            bring.push(zipPath)
            bundle.files.set(zipPath, { name: tidyName(posix.basename(to)), file: other })
          }
        }
        file.known = inTurn(everywhere, knownFrom(known))
      }
  }
  await relink(new Set())
  await sameFiles(db, person, bundle, files, bring, pause)
  const shown = new Set(bring)
  bundle.others = bundle.others.filter(each => !shown.has(each))

  // ------------------------------------------------ files of the same folder brought before that it doesn't have now
  const missing: FolderParts['missing'] = []
  if (collection) {
    const inFolder = new Set(asIs.files.map(each => each.within))
    const coming = new Set(entries.map(each => each.id))
    const gone = (await collectionPaths(db, brand.id, collection.id)).filter(
      each => !inFolder.has(each.path) && !coming.has(each.entry),
    )
    const ids = [...new Set(gone.map(each => each.entry))]
    const named = new Map<string, Awaited<ReturnType<typeof nameEntries>>[number]>()
    for (let i = 0; i < ids.length; i += 1000)
      for (const each of await nameEntries(db, brand.id, ids.slice(i, i + 1000))) named.set(each.id, each)
    for (const each of gone) {
      const entry = named.get(each.entry)
      if (!entry || entry.trashed || levelFor(person, entry.type) !== 'edit') continue
      named.delete(each.entry)
      missing.push({ path: each.path, id: each.entry, type, title: entry.title })
    }
  }
  return { place, ahead, types: [type], entries, files, bring, relink, missing }
}

/**
 * A picture that is here already, as the same bytes, is used again rather than brought twice, so that a folder brought
 * again changes nothing. Only one this person can open counts, so nothing hidden shows.
 */
async function sameFiles(
  db: Database,
  person: Person,
  bundle: Bundle,
  files: Map<string, string>,
  bring: string[],
  pause: () => Promise<void>,
) {
  const hashes = new Map<string, string>()
  for (const path of bring) {
    await pause()
    const hash = createHash('sha256')
    for await (const part of bundle.zip.stream(bundle.files.get(path)!.file)) hash.update(part)
    hashes.set(path, hash.digest('hex'))
  }
  const reused = new Set<string>()
  for (let i = 0; i < bring.length; i += 500) {
    const part = bring.slice(i, i + 500)
    const found = await filesWithHashes(
      db,
      person.brand.id,
      part.map(each => hashes.get(each)!),
    )
    const may = new Set(
      await filesFor(
        db,
        person,
        found.map(each => each.id),
      ),
    )
    for (const path of part) {
      const same = found.find(each => each.hash === hashes.get(path) && may.has(each.id))
      if (!same) continue
      files.set(path, same.id)
      reused.add(path)
    }
  }
  const left = bring.filter(each => !reused.has(each))
  bring.splice(0, bring.length, ...left)
}

/**
 * Each address a Markdown file's links and pictures have, as written and as a path without its heading. Words with
 * brackets in them, as in a link around a picture, are only looked at from the last one, so that a long row of brackets
 * takes no longer than other text.
 */
function addressesIn(text: string) {
  const found: { written: string; path: string; picture: boolean }[] = []
  for (const match of text.matchAll(/(?:(!?)\[[^[\]\n]*)?\]\(\s*<?([^)\s>]+)>?|^\[[^[\]\n]+\]:[ \t]*<?([^\s>]+)>?/gm)) {
    const written = match[2] ?? match[3]!
    if (/^[a-z][a-z0-9+.-]*:/i.test(written) || written.startsWith('#')) continue
    let path = written
    try {
      path = decodeURI(written)
    } catch {}
    path = path.replace(/#.*$/, '')
    if (path) found.push({ written: written.replace(/#.*$/, ''), path, picture: match[1] === '!' })
  }
  return found
}

/** What bringing folders in did to the collections that keep them, so that Undo can take it back. */
export interface KeptFolders {
  made: string[]
  changed: {
    collection: string
    given: Pick<CollectionFile, 'entry' | 'language'>[]
    had: CollectionFile[]
    /** The shape it had, when that changed. */
    shape?: FolderShape
  }[]
}

/**
 * Keeps each folder brought as it is, in its shape, with each of its files as it now matches its entry, so that they
 * can go back out as they were. A folder brought into its type again updates the collection it has, and a file that
 * stays apart from its entry, as when the app's side of a clash was kept, keeps the copy it had. The same queries for
 * each 500 entries.
 */
export async function keepFolders(
  db: Database,
  person: Person,
  plan: Pick<Plan, 'types'>,
  coming: PlannedEntry[],
  stored: (type: PlannedType) => StoredType,
  apart: (entry: PlannedEntry) => boolean,
): Promise<KeptFolders> {
  const kept: KeptFolders = { made: [], changed: [] }
  for (const type of plan.types) {
    // A type that can't be made brings nothing, and nor does one whose files all stay out.
    const collection = type.folder?.collection
    const mine = coming.filter(
      each =>
        each.type === type &&
        // One the app wrote isn't in the shape of the folder.
        each.files[0]!.where &&
        (!collection ||
          each.is === 'added' ||
          (each.is === 'changed' && !apart(each)) ||
          (each.is === 'same' && each.files.some(file => !file.kept))),
    )
    if (collection && type.folder?.had) {
      await shapeCollection(db, person.brand.id, collection, type.folder.shape)
      kept.changed.push({ collection, given: [], had: [], shape: type.folder.had })
    }
    if (!type.folder || !mine.length) continue
    const here = stored(type)
    const files = await filesNow(db, person, here, mine)
    if (collection) {
      const had = await replaceFiles(db, person.brand.id, collection, files)
      kept.changed.push({ collection, given: files.map(({ entry, language }) => ({ entry, language })), had })
    } else {
      const name = type.folder.name || here.plural
      const by = person.id
      kept.made.push(
        await addCollection(db, person.brand.id, { type: here.id, name, shape: type.folder.shape, by }, files),
      )
    }
  }
  return kept
}

/** Each file of these entries, with what the app holds of it now, read 500 entries at a time. */
async function filesNow(db: Database, person: Person, here: StoredType, mine: PlannedEntry[]) {
  const files: CollectionFile[] = []
  for (let i = 0; i < mine.length; i += 500) {
    const part = mine.slice(i, i + 500)
    const ids = part.map(each => each.id)
    const main = await readMany(db, person.brand.id, ids, true)
    const keys = new Map(main.map(each => [each.id, each.key]))
    for (const code of [here.language, ...othersOf(here, person)]) {
      const these = part.flatMap(entry =>
        entry.files.filter(file => file.where?.language === code).map(file => ({ entry, file })),
      )
      if (!these.length) continue
      const at = code === here.language ? inMain : languageIn(person, here, code)
      const entries = at === inMain ? main : await readMany(db, person.brand.id, ids, true, at)
      const nows = await nowOfMany(db, person, here, at, entries)
      for (const { entry, file } of these)
        files.push({
          entry: entry.id,
          language: at.key,
          key: keys.get(entry.id) ?? entry.key,
          path: file.within!,
          file: file.text,
          state: nows.get(entry.id)?.state ?? {},
          fingerprint: versionOf(file.text),
        })
    }
  }
  return files
}
