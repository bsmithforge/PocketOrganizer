// A folder someone brought, written back out in its own shape, as the person who asks can see it. Each file whose entry
// didn't change is given back exactly as it was kept. See markdown/folder-out.ts for how a changed one is written.

import { posix } from 'node:path'
import { setImmediate as othersTurn } from 'node:timers/promises'
import { isEmpty } from '../../shared/fields/rules.ts'
import { levelFor, notFound, type Person } from '../access.ts'
import { entriesNamed } from '../data/as-file.ts'
import {
  type Collection,
  type CollectionFile,
  collectionFiles,
  collectionPaths,
  writesToml,
} from '../data/collections.ts'
import type { Database } from '../data/database.ts'
import { readMany } from '../data/entries.ts'
import { describeFiles } from '../data/files.ts'
import { inMain } from '../data/languages.ts'
import type { StoredType } from '../data/types.ts'
import { type FolderShape, topOf } from '../markdown/folder.ts'
import { newFolderFile, newPath, numbered, type Places, pathNow, writeFolderFile } from '../markdown/folder-out.ts'
import type { EntryState } from '../markdown/form.ts'
import type { Node } from '../markdown/yaml.ts'
import { languageIn } from './entries.ts'
import { filesOf, idsOf, nameInZip } from './export.ts'
import { nowOfMany, othersOf } from './file-now.ts'
import { filesFor } from './files.ts'

/** How many entries are read and written at once. */
const batch = 500

export interface WrittenFile {
  entry: string
  language: string
  path: string
  text: string
}

/**
 * Every file of a folder brought into a type, written back: those of entries that are in it, and new ones for entries
 * added since. Entries are read twice, in batches, first to know where each file goes, so that links can follow it.
 */
export async function* folderOut(
  db: Database,
  person: Person,
  type: StoredType,
  collection: Collection,
): AsyncGenerator<WrittenFile> {
  const brand = person.brand.id
  if (collection.type !== type.id || levelFor(person, type.id) === 'none') throw notFound()
  const folder = collection.shape as FolderShape
  const ids = await idsOf(db, person, type, {})
  const keys = new Map<string, string>()
  for (let i = 0; i < ids.length; i += 1000)
    for (const each of await entriesNamed(db, brand, { ids: ids.slice(i, i + 1000), names: [] }))
      keys.set(each.id, each.key)
  const languages = [type.language, ...othersOf(type, person)]
  const kept = await collectionPaths(db, brand, collection.id)
  const root = rootOf(
    kept.filter(each => each.language === kept[0]?.language).map(each => each.path),
    folder,
  )

  /** Each entry's files in every language, as the app holds them now, with each as it was kept. */
  async function* batches() {
    for (let i = 0; i < ids.length; i += batch) {
      await othersTurn()
      const some = ids.slice(i, i + batch)
      const rows = await collectionFiles(db, brand, collection.id, some)
      const sides = []
      for (const code of languages) {
        const at = code === type.language ? inMain : languageIn(person, type, code)
        const entries = await readMany(db, brand, some, true, at)
        sides.push({ code, key: at.key, nows: await nowOfMany(db, person, type, at, entries) })
      }
      yield { some, rows, sides }
    }
  }
  const rowOf = (rows: CollectionFile[], entry: string, language: string) =>
    rows.find(each => each.entry === entry && each.language === language)

  // ------------------------------------------------ where each file goes
  const wanted: { id: string; side: { code: string; key: string }; path: string; was?: string }[] = []
  for await (const { some, rows, sides } of batches())
    for (const id of some)
      for (const side of sides) {
        const now = side.nows.get(id)
        if (!now) continue
        const row = rowOf(rows, id, side.key)
        const key = keys.get(id) ?? id
        const path = row
          ? pathNow({
              folder,
              fields: type.fields,
              state: row.state as EntryState,
              now: now.state,
              file: row.file,
              path: row.path,
              key: { was: row.key, now: key },
              language: side.code,
            })
          : side.code !== type.language && !ownIn(type, now.state)
            ? undefined
            : newPath({
                folder,
                fields: type.fields,
                now: now.state,
                root,
                key,
                language: side.code,
                first: type.language,
              })
        if (path) wanted.push({ id, side, path, ...(row ? { was: row.path } : {}) })
      }
  // A file that stays where it was keeps its name. Another that would have the same one, also with other capitals, as
  // macOS and Windows see it, gets a number at its end, so that no file takes the place of another.
  const places: Places = { was: new Map(), now: new Map() }
  const paths = new Map<string, string>()
  const fold = (path: string) => path.normalize('NFC').toLowerCase()
  const used = new Set(wanted.flatMap(each => (each.path === each.was ? [fold(each.path)] : [])))
  for (const { id, side, path: first, was } of wanted) {
    let path = first
    if (path !== was) {
      for (let n = 2; used.has(fold(path)); n++) path = numbered(first, n, side.code, folder)
      used.add(fold(path))
    }
    paths.set(`${id} ${side.key}`, path)
    if (side.code === type.language) {
      places.now.set(id, path)
      if (was) places.was.set(id, was)
    }
  }

  // ------------------------------------------------ each file
  const toml = await writesToml(db, brand, collection.id)
  let example: Node | undefined
  for await (const { some, rows, sides } of batches()) {
    const used = new Set<string>()
    for (const side of sides) for (const [, now] of side.nows) for (const id of filesOf(type, now.state)) used.add(id)
    const openable = await filesFor(db, person, [...used])
    const files = new Map((await describeFiles(db, openable)).map(each => [each.id, nameInZip(each.name)]))
    for (const [n, id] of some.entries()) {
      if (n % 100 === 99) await othersTurn()
      for (const side of sides) {
        const now = side.nows.get(id)
        const to = paths.get(`${id} ${side.key}`)
        if (!now || !to) continue
        const row = rowOf(rows, id, side.key)
        const context = { ...now.part.context, files }
        example ??= rows[0] && topOf(rows[0].file).top
        const text = row
          ? writeFolderFile({
              folder,
              fields: type.fields,
              file: row.file,
              path: row.path,
              state: row.state as EntryState,
              now: now.state,
              to,
              context,
              places,
            })
          : newFolderFile({ folder, fields: type.fields, now: now.state, context, places, to, toml, example })
        yield { entry: id, language: side.key, path: to, text }
      }
    }
  }
}

/** Whether an entry has anything of its own in a language, so that a new file is written for it there. */
const ownIn = (type: StoredType, state: EntryState) =>
  type.fields.some(field => field.perLanguage && !isEmpty(state.values[field.id]))

/** The folder that holds the files of the first language, below the folder of each language. */
function rootOf(paths: string[], folder: FolderShape) {
  const dirs = paths.map(path => {
    const parts = posix
      .dirname(path)
      .split('/')
      .filter(each => each !== '.')
    return folder.languages?.by === 'folder' ? parts.slice(1) : parts
  })
  const common: string[] = []
  for (let i = 0; dirs.length && dirs.every(each => each.length > i && each[i] === dirs[0]![i]); i++)
    common.push(dirs[0]![i]!)
  return common.join('/')
}
