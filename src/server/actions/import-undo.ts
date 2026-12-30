// Taking back a zip that was brought in a moment ago, all of it, for whoever brought it in, as long as nothing it
// brought changed since and nothing else now leads to it. See import-bring.ts.

import { createHash } from 'node:crypto'
import { can } from '../../shared/access.ts'
import { Refused } from '../../shared/errors.ts'
import type { Languages } from '../../shared/languages.ts'
import { levelFor, notFound, type Person } from '../access.ts'
import { changeBrand } from '../data/brand.ts'
import { deleteCollection, putBack, shapeCollection } from '../data/collections.ts'
import { type Database, save } from '../data/database.ts'
import { forget, readMany } from '../data/entries.ts'
import { inMain, writeLanguages } from '../data/languages.ts'
import { deleteEntries } from '../data/many.ts'
import { brandsOf, findMember } from '../data/people.ts'
import { deleteChannel } from '../data/sending.ts'
import { listTypes, typesIn } from '../data/types.ts'
import { anythingElseAt, entriesWith, markersOf } from '../data/undo.ts'
import { removeView } from '../data/views.ts'
import type { Tools } from '../tools.ts'
import { languageIn, markerOf } from './entries.ts'
import { nowOfMany, othersOf } from './file-now.ts'
import { takeSidesBack, type Undo } from './file-steps.ts'
import { removeUnused } from './files.ts'
import { needsToBring } from './held.ts'
import type { KeptFolders } from './import-as-is.ts'
import { restore } from './trash.ts'
import { deleteType, saveType } from './types.ts'

/** Undo of a zip that was brought in, for whoever brought it in, as long as nothing changed since. */
export interface ImportUndo {
  brand: string
  user: string
  until: number
  added: string[]
  changed: { entry: string; type: string; sides: Undo['sides'] }[]
  trashed: string[]
  /** The types whose entries it added, changed or trashed, which Undo needs the right to change again. */
  within: string[]
  types: string[]
  views: string[]
  channels: string[]
  collections: string[]
  /** The files it changed in collections that were here, and what they were before. */
  folders: KeptFolders['changed']
  /** The fields it added to types that were here, by the ID of each type. */
  fields: Record<string, string[]>
  place: { timeZone?: string; languages?: Languages }
  /** What everything it touched was just after. */
  marker: string
}

export interface Imports {
  /** The places reading a zip now. One at a time in each, so that nobody can keep the app busy. */
  reading: Set<string>
  undos: Map<string, ImportUndo>
}

const lasts = 10 * 60_000
const mostKept = 50
const batch = 500

/** The person again, after what they may do or the place itself changed. */
export async function again(db: Database, person: Person): Promise<Person> {
  const brand = (await brandsOf(db, person.id)).find(each => each.id === person.brand.id)
  const member = brand && (await findMember(db, brand.id, person.id))
  // Someone can be removed from the place while something they brought comes in.
  if (!member) throw notFound()
  return { ...person, brand, access: member.access, types: await typesIn(db, brand.id) }
}

type Done = Omit<ImportUndo, 'brand' | 'user' | 'until' | 'marker' | 'within'>

const touchedBy = ({ added, changed, trashed }: Done) => [...added, ...changed.map(each => each.entry), ...trashed]

/** Whether it did anything that Undo could take back. */
export const didAnything = (done: Done) =>
  [touchedBy(done), done.types, Object.keys(done.fields), done.channels, Object.keys(done.place)].some(
    each => each.length,
  )

/**
 * What everything it touched holds in every language, in short, read in batches, to see whether anything changed. The
 * person has the place as it is now.
 */
export async function fingerprintAll(db: Database, person: Person, done: Done) {
  const ids = touchedBy(done)
  const made = done.types
  const hash = createHash('sha256')
  // The time zone and the languages, when it changed one, so that Undo never takes back what someone chose since.
  const { timeZone, languages, language } = person.brand
  if (done.place.timeZone) hash.update(JSON.stringify(timeZone))
  if (done.place.languages) hash.update(JSON.stringify([languages, language]))
  const collections = [...done.collections, ...done.folders.map(each => each.collection)]
  hash.update(JSON.stringify(await markersOf(db, person.brand.id, { ...done, collections })))
  const types = await listTypes(db, person.brand.id)
  // The types it made, as they were, so that what someone changed in one since isn't lost.
  hash.update(JSON.stringify(types.filter(each => made.includes(each.id)).map(each => [each.id, each.marker])))
  for (let i = 0; i < ids.length; i += batch) {
    const main = await readMany(db, person.brand.id, ids.slice(i, i + batch), true)
    hash.update(JSON.stringify(main.map(each => [each.id, markerOf(each)])))
    for (const type of types) {
      const of = main.filter(each => each.type === type.id)
      if (!of.length) continue
      for (const code of [type.language, ...othersOf(type, person)]) {
        const at = code === type.language ? inMain : languageIn(person, type, code)
        const entries =
          at === inMain
            ? of
            : await readMany(
                db,
                person.brand.id,
                of.map(each => each.id),
                true,
                at,
              )
        const nows = await nowOfMany(db, person, type, at, entries)
        hash.update(JSON.stringify([code, entries.map(each => [markerOf(each), nows.get(each.id)?.state])]))
      }
    }
  }
  return hash.digest('hex').slice(0, 16)
}

/** Kept by the same key as the zip was, which nobody can guess. */
export function keepUndo(undos: Map<string, ImportUndo>, key: string, undo: Omit<ImportUndo, 'until'>) {
  const now = Date.now()
  for (const [each, one] of undos) if (one.until < now) undos.delete(each)
  while (undos.size >= mostKept) undos.delete(undos.keys().next().value!)
  undos.set(key, { ...undo, until: now + lasts })
}

/** Takes back a zip this person brought in a moment ago, unless anything it touched changed since. */
export async function undoImport(tools: Tools, person: Person, key: string) {
  needsToBring(person)
  const undo = tools.imports.undos.get(key)
  if (!undo || undo.brand !== person.brand.id || undo.user !== person.id || undo.until < Date.now()) throw notFound()
  await save(tools.db, async db => {
    const done = { ...tools, db }
    // What they may do now, which may be less than when they brought it in. What they lost the right to isn't named.
    const me = await again(db, person)
    const types = undo.types.length || Object.keys(undo.fields).length || undo.channels.length || undo.place.languages
    if (
      !undo.within.every(each => levelFor(me, each) === 'edit') ||
      (types && !can(me.access, 'types')) ||
      (undo.place.timeZone && !can(me.access, 'settings'))
    )
      throw new Refused({
        code: 'not_allowed',
        message: 'You may no longer change all that it brought in, so it can’t be undone.',
      })
    if ((await fingerprintAll(db, me, undo)) !== undo.marker)
      throw new Refused({
        code: 'changed',
        message:
          'Something it brought in has changed since, so it can’t be undone. Earlier versions has what each was.',
      })
    // Undo deletes what it added, so nothing anyone else has since written may lead there. Who or what it is isn't
    // said, since it may be hidden. What it changed or trashed is put back, and nobody changed it since, so what links
    // from there goes too.
    const back = [...undo.changed.map(each => each.entry), ...undo.trashed]
    const added = { entries: undo.added, back, types: undo.types, views: undo.views, channels: undo.channels }
    const all = await listTypes(db, person.brand.id)
    const kept = undo.place.languages?.languages ?? me.brand.languages
    // A type that was here can be written first in a language it added by now, or go to a channel it added.
    const isUsed = all.some(
      ({ id, language, channels }) =>
        !undo.types.includes(id) &&
        (!kept.includes(language) || channels.some(each => undo.channels.includes(each.id))),
    )
    const ours = new Set([...undo.added, ...back])
    let isFilled = false
    for (const [type, fields] of Object.entries(undo.fields))
      isFilled ||= (await entriesWith(db, person.brand.id, type, fields)).some(each => !ours.has(each))
    if (isUsed || isFilled || (await anythingElseAt(db, person.brand.id, added)))
      throw new Refused({
        code: 'changed',
        message: 'Something now links to what it brought in, or was added to it, so it can’t be undone.',
      })
    for (const { entry, type, sides } of undo.changed) {
      await takeSidesBack(done, person, entry, all.find(each => each.id === type)!, sides)
    }
    for (const id of undo.trashed) await restore(done, person, id)
    await deleteEntries(db, person.brand.id, undo.added)
    for (const id of undo.views) await removeView(db, person.brand.id, id)
    for (const id of undo.collections) await deleteCollection(db, person.brand.id, id)
    for (const { collection, given, had, shape } of undo.folders) {
      await putBack(db, person.brand.id, collection, given, had)
      if (shape) await shapeCollection(db, person.brand.id, collection, shape)
    }
    for (const [id, fields] of Object.entries(undo.fields)) {
      const type = all.find(each => each.id === id)
      if (!type) continue
      await saveType(db, person, {
        ...type,
        fields: type.fields.map(each => (fields.includes(each.id) ? { ...each, hidden: true } : each)),
      })
    }
    for (const id of undo.types) await deleteType(done, person, id)
    for (const id of undo.channels) await deleteChannel(db, person.brand.id, id)
    if (undo.place.languages)
      await writeLanguages(db, person.brand.id, undo.place.languages.languages, undo.place.languages.language)
    if (undo.place.timeZone) {
      const { brand } = await again(db, person)
      await changeBrand(db, brand.id, brand.marker, { ...brand, timeZone: undo.place.timeZone })
    }
  })
  tools.imports.undos.delete(key)
  await removeUnused(tools.db, tools.files)
  await forget(tools.db)
}
