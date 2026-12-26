// A list, or everything, as a zip of Markdown files, as the person who asks can see it. A copy of each file is kept,
// as for one file downloaded alone, so that what comes back is compared with what was given out.

import { posix } from 'node:path'
import { setImmediate as othersTurn } from 'node:timers/promises'
import { freeKey, isEntryKey, isKey, makeKey } from '../../shared/keys.ts'
import { emptyShape, type Shape } from '../../shared/shape.ts'
import { filesIn } from '../../shared/text/links.ts'
import { levelFor, type Person } from '../access.ts'
import { type Download, entriesNamed, keepDownloads } from '../data/as-file.ts'
import { type Database, save } from '../data/database.ts'
import { readMany } from '../data/entries.ts'
import { describeFiles } from '../data/files.ts'
import { findEntries } from '../data/find.ts'
import { inMain } from '../data/languages.ts'
import { boardsOf } from '../data/order.ts'
import { namesOf } from '../data/people.ts'
import { listChannels } from '../data/sending.ts'
import { listTypes, type StoredType } from '../data/types.ts'
import { listViews } from '../data/views.ts'
import type { EntryState, Part } from '../markdown/form.ts'
import { writeEntry } from '../markdown/form.ts'
import { type Naming, writeSettings, writeType } from '../markdown/place.ts'
import { versionOf } from '../markdown/shape.ts'
import { names, writeTop } from '../markdown/yaml.ts'
import type { Tools } from '../tools.ts'
import { writeZip, type ZipSource } from '../zip/write.ts'
import { fitted } from './calendar.ts'
import { languageIn } from './entries.ts'
import { tidyName } from './file-check.ts'
import { layoutOf, nowOfMany, othersOf } from './file-now.ts'
import { filesFor } from './files.ts'
import { around, checkShape } from './find.ts'
import { readPage, writePlace } from './page.ts'
import { findType } from './types.ts'

/** One list, as someone sees it, or everything they can see. */
export interface ExportAsked {
  type?: string | undefined
  shape?: Shape | undefined
  text?: string | undefined
  language?: string | undefined
}

/** How many entries are read and written at once. Each batch takes the same queries, however many there are. */
const batch = 500
/** The copy of a file with every language is kept under this, as for one file. See as-file.ts. */
const everyCode = '*'

/** Names that Windows keeps for itself, whatever their ending, so that no file in a zip can have one. */
const reserved = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i

/**
 * Each part of a path is a key, or a name made safe, so that nothing in a name can lead elsewhere. Two that end up
 * the same, or one that Windows keeps, get a number.
 */
function safeKey(key: string, fallback: string, taken: Set<string>) {
  if (isSafe(key)) return key
  const made = makeKey(key, '-') || fallback
  const free = freeKey(made, reserved.test(made) ? [...taken, made] : taken, '-')
  taken.add(free)
  return free
}
const isSafe = (key: string) => isEntryKey(key) && !reserved.test(key)
/** The keys that are safe as they are, which those made safe have to stay clear of. */
const safeAlready = (keys: string[]) => new Set(keys.filter(isSafe))
const safeCode = (code: string) => {
  const made = /^[a-z]{2,3}(-[A-Za-z0-9]{1,8})*$/.test(code) ? code : makeKey(code, '-') || 'xx'
  return reserved.test(made) ? `${made}-1` : made
}
/** A file's name as the zip has it. */
export const nameInZip = (name: string) => {
  const tidy = tidyName(name)
  return reserved.test(tidy) ? `_${tidy}` : tidy
}

/** Every entry of a list, in its order, page by page. */
export async function idsOf(db: Database, person: Person, type: StoredType, asked: ExportAsked) {
  const at = languageIn(person, type, asked.language)
  const { asked: shaped } = await checkShape(db, person, type, asked.shape ?? emptyShape)
  const ids = new Set<string>()
  let after = ''
  for (;;) {
    const found = await findEntries(
      db,
      around(person, at),
      type,
      { ...shaped, trashed: false, text: asked.text ?? '' },
      readPage({ after, limit: batch }),
    )
    for (const row of found?.rows ?? []) ids.add(row.id)
    const next = writePlace(found?.next ?? null)
    if (!next) return [...ids]
    after = next
    await othersTurn()
  }
}

/** Where each file of an entry goes, and the one that links to it lead to. */
interface Placed {
  /** content/<type>/<entry>.md, or the folder of an entry with a file for each language. */
  at: string
  each: boolean
  first: string
}
const pathOf = (place: Placed, code: string) => (place.each ? `${place.at}/${code}.md` : place.at)

export async function exportOf(tools: Pick<Tools, 'db' | 'files'>, person: Person, asked: ExportAsked) {
  const { db } = tools
  const brand = person.brand.id
  const everything = asked.type === undefined
  // What can't be done is refused before anything is sent.
  const types = everything
    ? (await listTypes(db, brand)).filter(each => levelFor(person, each.id) !== 'none')
    : [await findType(db, person, asked.type!, 'view')]
  const lists: { type: StoredType; ids: string[] }[] = []
  for (const type of types)
    lists.push({ type, ids: everything ? await idsOf(db, person, type, {}) : await idsOf(db, person, type, asked) })
  const channels = await listChannels(db, brand)

  // Every file's place first, so that each link can lead to the file of what it links to.
  const typesTaken = safeAlready(types.map(each => each.key))
  const typeKeys = new Map(types.map(each => [each.id, safeKey(each.key, 'type', typesTaken)]))
  const placed = new Map<string, Placed>()
  for (const { type, ids } of lists) {
    const each = type.languages && layoutOf(type, person) === 'each_language'
    const all = []
    for (let i = 0; i < ids.length; i += 1000) {
      all.push(...(await entriesNamed(db, brand, { ids: ids.slice(i, i + 1000), names: [] })))
      await othersTurn()
    }
    const taken = safeAlready(all.map(named => named.key))
    for (const named of all) {
      const at = `content/${typeKeys.get(type.id)}/${safeKey(named.key, named.id, taken)}`
      placed.set(named.id, { at: each ? at : `${at}.md`, each, first: safeCode(type.language) })
    }
  }
  const name = everything ? makeKey(person.brand.name, '-') || 'pocketorganizer' : makeKey(types[0]!.plural, '-')

  async function* sources(): AsyncGenerator<ZipSource> {
    const time = new Date()
    const text = (path: string, file: string): ZipSource => ({ path, time, bytes: Buffer.from(file) })
    const given: Record<string, { id: string; language: string; version: string }> = {}

    if (everything) yield text('settings.md', writeSettings(person.brand, channels))
    const views = await listViews(db, brand, { person: person.id, types: types.map(each => each.id) })
    const named = await entriesNamed(db, brand, {
      ids: [...new Set(views.flatMap(view => view.shape.conditions.flatMap(each => idsIn(each.value))))],
      names: [],
    })
    const naming: Naming = {
      types: new Map(types.filter(each => isKey(each.key)).map(each => [each.id, each.key])),
      channels,
      entries: new Map(named.filter(each => levelFor(person, each.type) !== 'none').map(each => [each.id, each.name])),
      people: await namesOf(db, [
        ...new Set(views.flatMap(view => view.shape.conditions.flatMap(each => idsIn(each.value)))),
      ]),
    }
    const boards = await boardsOf(
      db,
      brand,
      types.map(each => each.id),
    )
    for (const type of types)
      yield text(
        `types/${typeKeys.get(type.id)}.md`,
        writeType(
          asWritten(type),
          {
            views: views
              .filter(each => each.type === type.id)
              .map(each => ({ ...each, shape: shapeWritten(type, each.shape) })),
            board: boards.get(type.id) ?? [],
          },
          naming,
        ),
      )

    const used = new Set<string>()
    for (const { type, ids } of lists)
      for (let i = 0; i < ids.length; i += batch) {
        // Each query of the database holds up everyone else, so they get their turn between batches.
        await othersTurn()
        const written = await writeBatch(type, ids.slice(i, i + batch), used)
        await save(db, db => keepDownloads(db, written.copies))
        for (const each of written.files) {
          given[each.path] = { id: each.id, language: each.language, version: each.version }
          yield text(each.path, each.file)
        }
      }

    const files = await describeFiles(db, used)
    const described = files.filter(each => each.description || Object.keys(each.translations).length)
    if (described.length)
      yield text(
        'files.md',
        `---\n${writeTop(
          names([
            [
              'files',
              described.map(each =>
                names([
                  ['file', filePath(each.id, each.name)],
                  ['description', each.description || undefined],
                  [
                    'translations',
                    Object.keys(each.translations).length
                      ? names(
                          Object.entries(each.translations).map(([code, parts]) => [
                            code,
                            names(Object.entries(parts)),
                          ]),
                        )
                      : undefined,
                  ],
                ]),
              ),
            ],
          ]),
        )}---\n`,
      )
    for (const each of files) {
      const opened = await tools.files.open(each.id)
      // A file that was deleted for good meanwhile is left out, and its entries still name it.
      if (!opened) continue
      await opened.cancel()
      yield {
        path: filePath(each.id, each.name),
        time: new Date(each.added.at),
        size: each.size,
        open: async () => (await tools.files.open(each.id)) ?? emptyStream(),
      }
    }
    yield text(
      '.pocketorganizer/export.json',
      `${JSON.stringify({ place: brand, made: time.toISOString(), files: given }, null, 2)}\n`,
    )
  }

  /** The files of some entries of a type, in every language this person can read, and the copies to keep. */
  async function writeBatch(type: StoredType, ids: string[], used: Set<string>) {
    const languages = [type.language, ...othersOf(type, person)]
    const sides = []
    for (const code of languages) {
      const at = code === type.language ? inMain : languageIn(person, type, code)
      const entries = await readMany(db, brand, ids, true, at)
      sides.push({ code, at, nows: await nowOfMany(db, person, type, at, entries, { channels }) })
      await othersTurn()
    }
    const layout = layoutOf(type, person)
    const files: { path: string; id: string; language: string; version: string; file: string }[] = []
    const copies: Download[] = []
    const keep = (id: string, language: string, path: string, file: string, state: unknown) => {
      const version = versionOf(file)
      files.push({ path, id, language, version, file })
      copies.push({ brand, entry: id, language, user: person.id, version, file, state })
    }
    const fileIds = new Set<string>()
    for (const side of sides)
      for (const [, now] of side.nows) for (const id of filesOf(type, now.state)) fileIds.add(id)
    const openable = await filesFor(db, person, [...fileIds])
    const fileNames = new Map((await describeFiles(db, openable)).map(each => [each.id, nameInZip(each.name)]))
    for (const id of fileNames.keys()) used.add(id)

    for (const [n, id] of ids.entries()) {
      if (n % 100 === 99) await othersTurn()
      const place = placed.get(id)
      const main = sides[0]!.nows.get(id)
      if (!place || !main) continue
      const inZip = (part: Part, path: string): Part => ({
        ...part,
        context: {
          ...part.context,
          files: fileNames,
          within: { root: rootOf(path), paths: pathsFrom(path, part.context.names.keys()) },
        },
      })
      if (layout === 'first_language_first') {
        const path = place.at
        const groups = sides.slice(1).map(side => {
          const now = side.nows.get(id)!
          return { part: inZip(now.part, path), state: now.state }
        })
        const file = writeEntry(inZip(main.part, path), main.state, { groups })
        const state = Object.fromEntries(sides.map(side => [side.code, side.nows.get(id)!.state]))
        keep(id, everyCode, path, file, state)
        continue
      }
      for (const side of sides) {
        const now = side.nows.get(id)
        if (!now) continue
        // A language with nothing of its own yet has no file, and one can be added beside the others.
        if (side.code !== type.language && !hasOwn(now.state)) continue
        const path = pathOf(place, safeCode(side.code))
        keep(id, side.at.key, path, writeEntry(inZip(now.part, path), now.state), now.state)
      }
    }
    return { files, copies }
  }

  /** From a file's folder to the top of the zip. */
  const rootOf = (path: string) => {
    const up = posix.relative(posix.dirname(path), '')
    return up ? `${up}/` : ''
  }
  /** From this file to the file of each of these entries that is in the zip: its first language's. */
  function pathsFrom(path: string, ids: Iterable<string>) {
    const from = posix.dirname(path)
    const paths = new Map<string, string>()
    for (const id of ids) {
      const place = placed.get(id)
      if (place) paths.set(id, posix.relative(from, pathOf(place, place.first)))
    }
    return paths
  }

  return { name: `${name || 'export'}.zip`, zip: writeZip(sources()) }
}

/**
 * A type as its file holds it. Removed fields are left out, as their values are, so nothing in the file names one:
 * not a date of the calendar, the lanes of its boards, nor a view. As show() in types.ts does for anyone who may not
 * change types, and for everyone here, since the field itself isn't in the file.
 */
function asWritten({ lanes, ...type }: StoredType): StoredType {
  const fields = type.fields.filter(each => !each.hidden)
  const dates = type.dates.flatMap(each => fitted(each, type.fields) ?? [])
  return { ...type, fields, dates, ...(lanes && fields.some(each => each.id === lanes) ? { lanes } : {}) }
}
function shapeWritten(type: StoredType, { lanes, group, columns, ...shape }: Shape): Shape {
  const removed = new Set(type.fields.filter(each => each.hidden).flatMap(each => [each.id, `log:${each.id}`]))
  const kept = (ref: string) => !removed.has(ref)
  return {
    ...shape,
    conditions: shape.conditions.filter(each => kept(each.field)),
    sort: shape.sort.filter(each => kept(each.field)),
    group: group && kept(group.field) ? group : null,
    columns: columns?.filter(kept) ?? null,
    ...(lanes && kept(lanes) ? { lanes } : {}),
  }
}

const filePath = (id: string, name: string) => `files/${id}/${nameInZip(name)}`

/** Every file a file of an entry names: in its fields, its own fields, its log and its texts. */
export function filesOf(type: StoredType, state: EntryState): string[] {
  const kindOf = (id: string | undefined) => type.fields.find(each => each.id === id)?.kind
  const all: string[] = []
  const add = (kind: string | undefined, value: unknown) => {
    if (kind === 'file' && Array.isArray(value)) all.push(...value.filter(each => typeof each === 'string'))
    if (kind === 'rich_text' && typeof value === 'string') all.push(...filesIn(value))
  }
  for (const [id, value] of Object.entries(state.values)) add(kindOf(id), value)
  for (const each of state.extra) add(each.kind, each.value)
  for (const each of state.log) {
    add(kindOf(each.field), each.value)
    if (!each.field) all.push(...filesIn(each.text))
  }
  return all
}

const isId = (text: string) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(text)
const idsIn = (value: unknown): string[] =>
  Array.isArray(value) ? value.flatMap(idsIn) : typeof value === 'string' && isId(value) ? [value] : []

/** Whether a language has anything of its own, apart from what every language shares. */
const hasOwn = (state: EntryState) =>
  Object.keys(state.values).length > 0 || state.cells.some(each => each.text !== null || each.planned !== null)

const emptyStream = async function* (): AsyncGenerator<Uint8Array> {}
