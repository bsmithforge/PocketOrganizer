// The part of planning an import that is about a folder brought as it is: reading its files, the type they come into,
// which entry each is, and where their links and pictures lead. See import-folder.ts for its shape.

import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import { can } from '../../shared/access.ts'
import type { ImportChoices } from '../../shared/imports.ts'
import { freeKey, makeKey } from '../../shared/keys.ts'
import { levelFor, type Person } from '../access.ts'
import { entriesNamed, type Named } from '../data/as-file.ts'
import { addCollection, type CollectionFile, collectionsOf } from '../data/collections.ts'
import type { Database } from '../data/database.ts'
import { readMany } from '../data/entries.ts'
import { filesWithHashes } from '../data/files.ts'
import { newId } from '../data/ids.ts'
import { inMain } from '../data/languages.ts'
import type { StoredType } from '../data/types.ts'
import type { FolderShape } from '../markdown/folder.ts'
import { versionOf } from '../markdown/shape.ts'
import { languageIn } from './entries.ts'
import { tidyName } from './file-check.ts'
import { nowOfMany, othersOf } from './file-now.ts'
import { filesFor } from './files.ts'
import { type FolderFile, planFolder } from './import-folder.ts'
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
  relink: (out: Set<string>) => void
}

export async function folderParts(
  db: Database,
  person: Person,
  bundle: Bundle,
  all: StoredType[],
  into: StoredType | undefined,
  choices: Pick<ImportChoices, 'shape' | 'languages'> | undefined,
  pause: () => Promise<void>,
): Promise<FolderParts> {
  const asIs = bundle.asIs!
  const { brand } = person
  const read: FolderFile[] = []
  for (const [i, each] of asIs.files.entries()) {
    if (i % 200 === 199) await pause()
    read.push({ path: each.path, within: each.within, text: (await bundle.zip.read(each.file)).toString('utf8') })
  }
  const typeKey = into?.key ?? (makeKey(asIs.name, '-') || 'folder')
  // A type that a folder was brought into before reads it in the shape it had then.
  const kept = into && ((await collectionsOf(db, brand.id, into.id)).at(-1)?.shape as FolderShape | undefined)
  const folder = planFolder(person, asIs, read, into, choices?.shape?.[typeKey], kept)

  // ------------------------------------------------ languages the place doesn't have yet
  const place: PlannedPlace = { channels: [], refused: [] }
  const missing = folder.languages.filter(each => !brand.languages.includes(each))
  const out = new Set(folder.out)
  if (missing.length && choices?.languages !== false && can(person.access, 'types'))
    place.languages = { languages: [...brand.languages, ...missing], language: brand.language }
  else if (missing.length) {
    if (choices?.languages !== false)
      place.refused.push({
        code: 'not_allowed',
        message: 'Only people who may change types can add languages. Files in them stay out.',
      })
    for (const entry of folder.entries)
      entry.files = entry.files.filter(file => {
        const stays = missing.includes(file.where.language!)
        if (stays) out.add(file.path)
        return !stays
      })
  }
  const ahead: Person = { ...person, brand: { ...brand, ...(place.languages ?? {}) } }

  // ------------------------------------------------ the type
  const type: PlannedType = {
    key: typeKey,
    refused: [],
    unknown: new Map(),
    folder: { shape: folder.shape, ...(folder.suggested ? { suggested: folder.suggested } : {}), name: asIs.name },
  }
  if (into) type.here = into
  else {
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
        type.made = { input: { ...input, key }, type: { ...made.type, id: `new:${typeKey}`, marker: 0 } as StoredType }
    }
  }
  if (folder.entries.length && !folder.entries[0]!.files.length)
    type.refused.push({ code: 'not_allowed', message: `Its files are in ${folder.languages[0]}, which isn't here.` })

  // ------------------------------------------------ which entry each is
  const found: Named[] = []
  const names = into ? folder.entries.map(each => `${into.key}/${each.key}`) : []
  for (let i = 0; i < names.length; i += 1000)
    found.push(...(await entriesNamed(db, brand.id, { ids: [], names: names.slice(i, i + 1000) })))
  const entries: PlannedEntry[] = []
  for (const each of folder.entries) {
    if (!each.files.length) continue
    const there = found.find(one => one.key === each.key && levelFor(person, one.type) !== 'none')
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
        known: new Map(),
        left: new Set(),
        shown: new Map(),
      })),
      title: each.files[0]!.where.named,
      changes: [],
      unknown: [],
      mistakes: [...type.refused],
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
  const relink = (left: Set<string>) => {
    const stays = (entry: PlannedEntry | undefined) =>
      !entry || entry.files.some(file => left.has(file.path) || out.has(file.path))
    for (const entry of entries)
      for (const file of entry.files) {
        file.known = new Map()
        file.left = new Set()
        const from = posix.dirname(within.get(file.path)!)
        for (const { written, path, picture } of addressesIn(file.text)) {
          const to = path.startsWith('/') ? path.slice(1) : posix.join(from, path)
          const linked = entryAt.get(to)
          if (linked && stays(linked)) file.left.add(written)
          else if (linked) for (const each of new Set([written, path])) file.known.set(each, linked.id)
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
        if (folder.shape.wiki) for (const [name, linked] of named) if (!stays(linked)) file.known.set(name, linked.id)
      }
  }
  relink(new Set())
  await sameFiles(db, person, bundle, files, bring, pause)
  const shown = new Set(bring)
  bundle.others = bundle.others.filter(each => !shown.has(each))
  return { place, ahead, types: [type], entries, files, bring, relink }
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
  for (const [i, path] of bring.entries()) {
    if (i % 200 === 199) await pause()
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

/** Each address a Markdown file's links and pictures have, as written and as a path without its heading. */
function addressesIn(text: string) {
  const found: { written: string; path: string; picture: boolean }[] = []
  for (const match of text.matchAll(/(!?)\[[^\]\n]*\]\(\s*<?([^)\s>]+)>?|^\[[^\]\n]+\]:[ \t]*<?([^\s>]+)>?/gm)) {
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

/**
 * Keeps each folder brought as it is, in its shape, with each of its files as it now matches its entry, so that they
 * can go back out as they were. The same queries for each 500 entries.
 */
export async function keepFolders(
  db: Database,
  person: Person,
  plan: Pick<Plan, 'types'>,
  coming: PlannedEntry[],
  stored: (type: PlannedType) => StoredType,
): Promise<string[]> {
  const made: string[] = []
  for (const type of plan.types) {
    const mine = coming.filter(each => each.type === type)
    // A type that can't be made brings nothing, and nor does one whose files all stay out.
    if (!type.folder || !mine.length) continue
    const here = stored(type)
    const kept: CollectionFile[] = []
    for (let i = 0; i < mine.length; i += 500) {
      const part = mine.slice(i, i + 500)
      const ids = part.map(each => each.id)
      const main = await readMany(db, person.brand.id, ids, true)
      for (const code of [here.language, ...othersOf(here, person)]) {
        const files = part.flatMap(entry =>
          entry.files.filter(file => file.where?.language === code).map(file => ({ entry, file })),
        )
        if (!files.length) continue
        const at = code === here.language ? inMain : languageIn(person, here, code)
        const entries = at === inMain ? main : await readMany(db, person.brand.id, ids, true, at)
        const nows = await nowOfMany(db, person, here, at, entries)
        for (const { entry, file } of files)
          kept.push({
            entry: entry.id,
            language: at.key,
            path: file.within!,
            file: file.text,
            state: nows.get(entry.id)?.state ?? {},
            fingerprint: versionOf(file.text),
          })
      }
    }
    const name = type.folder.name || here.plural
    made.push(
      await addCollection(db, person.brand.id, { type: here.id, name, shape: type.folder.shape, by: person.id }, kept),
    )
  }
  return made
}
