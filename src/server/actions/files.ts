// Uploading, opening and deleting files. A file can be opened by anyone who can see an entry that uses it.

import { can } from '../../shared/access.ts'
import { Refused } from '../../shared/errors.ts'
import { type FileDetails, type FileInfo, type FileUse, shownAs } from '../../shared/files.ts'
import { filesIn } from '../../shared/text/links.ts'
import { checkTranslations, mergeTranslations, type Translations } from '../../shared/translations.ts'
import { type Field, most } from '../../shared/types.ts'
import { levelFor, needs, notFound, type Person } from '../access.ts'
import { record } from '../data/activity.ts'
import { forgetCopies } from '../data/as-file.ts'
import { type Database, save } from '../data/database.ts'
import { forget, nameEntries, readMany } from '../data/entries.ts'
import {
  addFile,
  changeFile,
  contentOf,
  describeFiles,
  type Eyes,
  filesToRemove,
  giveUpFile,
  openable,
  removeFiles,
  usesOf,
} from '../data/files.ts'
import { newId } from '../data/ids.ts'
import type { Bytes, Storage } from '../data/storage.ts'
import { listTypes } from '../data/types.ts'
import type { JobKind } from '../jobs.ts'
import { say } from '../problem.ts'
import type { Tools } from '../tools.ts'
import { checkFile, refuseUnsafe, splitName, tidyName } from './file-check.ts'
import { refuse } from './types.ts'

const tooLarge = (bytes: number) => {
  const mb = Math.floor(bytes / 1024 / 1024)
  return new Refused({
    code: 'too_large',
    field: 'file',
    most: mb,
    message: `A file can have up to ${mb} MB.`,
  })
}

/** Takes in a file. Until something uses it, only this person can open it. */
export async function upload(
  { db, files, mostUpload }: Tools,
  person: Person,
  { name, size, content }: { name: string; size: number | undefined; content: ReadableStream<Uint8Array> | null },
): Promise<FileInfo> {
  if (!person.types.some(each => levelFor(person, each.id) === 'edit'))
    throw new Refused({ code: 'not_allowed', message: 'There is nothing here that you can add a file to.' })
  if (size !== undefined && size > mostUpload) throw tooLarge(mostUpload)
  return takeIn({ db, files }, person, { name, content, most: mostUpload })
}

/** Checks and keeps what arrives. What else belongs to it can be done in the same save. */
export async function takeIn(
  { db, files }: Pick<Tools, 'db' | 'files'>,
  person: Person,
  { name, content, most }: { name: string; content: ReadableStream<Uint8Array> | null; most: number },
  alsoDo?: (db: Database, file: { id: string; type: string }) => Promise<void>,
): Promise<FileInfo> {
  const arrived = await files.take(content ?? new ReadableStream({ start: each => each.close() }), most)
  if (!arrived) throw tooLarge(most)
  try {
    const checked = await checkFile(name, arrived)
    const id = newId()
    await save(db, async db => {
      const file = { id, ...checked, size: arrived.size, hash: arrived.hash, by: person.id }
      await addFile(db, person.brand.id, file)
      if (alsoDo) await alsoDo(db, file)
      else await record(db, { action: 'file_added', brand: person.brand.id, user: person.id, subject: id })
      // Before anyone can learn of it, so that nothing ever points at a file that isn't there.
      await arrived.keep(id)
    })
    return (await describeFiles(db, [id]))[0]!
  } finally {
    await arrived.drop()
  }
}

async function eyesOf(db: Database, person: Person): Promise<Eyes> {
  const on = (...levels: string[]) =>
    person.types.map(each => each.id).filter(each => levels.includes(levelFor(person, each)))
  const types = await listTypes(db, person.brand.id)
  return {
    user: person.id,
    seen: on('view', 'edit'),
    edited: on('edit'),
    hidden: types.flatMap(each => each.fields.filter(field => field.hidden).map(field => field.id)),
  }
}

/** Which of these files this person may open, in the same order. */
export async function filesFor(db: Database, person: Person, ids: string[]): Promise<string[]> {
  if (!ids.length) return []
  const asked = [...new Set(ids)]
  const eyes = await eyesOf(db, person)
  const may = new Set<string>()
  // A query can only take so many values.
  for (let i = 0; i < asked.length; i += 1000)
    for (const each of await openable(db, person.brand.id, asked.slice(i, i + 1000), eyes)) may.add(each)
  return asked.filter(each => may.has(each))
}

/** The files a text uses. A file that this person can't open is left out, and the text then leads nowhere. */
export const filesInText = (
  db: Database,
  person: Person,
  text: string,
  mayOpen = (ids: string[]) => filesFor(db, person, ids),
) => mayOpen(filesIn(text))

/** Checks the files someone puts in a field. Using a file lets others open it, so they must be able to as well. */
export async function checkFiles(
  db: Database,
  person: Person,
  field: Pick<Field, 'name' | 'many'>,
  given: unknown,
  wrong: (message: string) => void,
  mayOpen = (ids: string[]) => filesFor(db, person, ids),
): Promise<string[]> {
  const sent = [...new Set([given ?? []].flat())]
  if (!sent.every(each => typeof each === 'string')) {
    wrong(`"${field.name}" must be a list of the IDs of files.`)
    return []
  }
  const found = await mayOpen(sent)
  if (found.length < sent.length) wrong(`"${field.name}" has a file that isn't there.`)
  if (!field.many && sent.length > 1) wrong(`"${field.name}" can only have one file.`)
  if (sent.length > most.files) wrong(`"${field.name}" can have up to ${most.files} files.`)
  return found
}

/** Anyone who can't open a file gets the same answer as for one that doesn't exist. */
async function findFile(db: Database, person: Person, id: string): Promise<FileInfo> {
  const [may] = await filesFor(db, person, [id])
  const [file] = may ? await describeFiles(db, [may]) : []
  if (!file) throw notFound()
  return file
}

export async function oneFile({ db }: Pick<Tools, 'db'>, person: Person, id: string): Promise<FileDetails> {
  const file = await findFile(db, person, id)
  const types = await listTypes(db, person.brand.id)
  const all = await usesOf(db, id)
  const isHidden = (field: string | null) =>
    types.some(type => type.fields.some(each => each.id === field && each.hidden))
  const seen = all.filter(each => {
    const level = levelFor(person, each.type)
    return (
      level !== 'none' && !isHidden(each.field) && (level === 'edit' || !(each.trashed || each.removed || each.past))
    )
  })
  const ids = [...new Set(seen.map(each => each.entry))]
  const shown = ids.slice(0, 50)
  const entries = await readMany(db, person.brand.id, shown, false)
  const called = await nameEntries(db, person.brand.id, shown)
  const uses = entries.map((entry): FileUse => {
    const fields = [...types.find(each => each.id === entry.type)!.fields, ...entry.extra]
    const by = seen.filter(each => each.entry === entry.id && !each.past).map(each => each.field)
    return {
      ...called.find(each => each.id === entry.id)!,
      fields: fields.filter(each => by.includes(each.id)).map(each => each.name),
      inNotes: by.includes(null),
      isPast: !by.length,
    }
  })
  const mayEdit = all.every(each => levelFor(person, each.type) === 'edit')
  return {
    ...file,
    uses,
    entries: ids.length,
    canChange: !all.length || seen.some(each => levelFor(person, each.type) === 'edit'),
    canDelete: can(person.access, 'purge') && mayEdit,
  }
}

/** Changes what a file is called or what is said about it, everywhere it is used. */
export async function editFile(
  { db }: Tools,
  person: Person,
  id: string,
  {
    name,
    description,
    translations,
  }: { name?: string | undefined; description?: string | undefined; translations?: Translations | undefined },
): Promise<FileDetails> {
  return save(db, async db => {
    const file = await oneFile({ db }, person, id)
    if (!file.canChange) throw new Refused({ code: 'not_allowed', message: 'You can look at this, but not change it.' })
    refuse(checkTranslations(translations, person.brand.languages, 'translations'))
    // A name in another language keeps the ending too.
    const names = Object.fromEntries(
      Object.entries(translations ?? {}).map(([code, parts]) => [
        code,
        parts.name ? { ...parts, name: sameEnding(tidyName(parts.name), file.name) } : parts,
      ]),
    )
    const change = {
      ...(name === undefined ? {} : { name: sameEnding(tidyName(name), file.name) }),
      ...(description === undefined ? {} : { description }),
      ...(translations === undefined ? {} : { translations: mergeTranslations(file.translations, names) }),
    }
    for (const each of [change.name, ...Object.values(names).map(parts => parts.name)]) if (each) refuseUnsafe(each)
    if (Object.keys(change).length) {
      await changeFile(db, id, change)
      await record(db, { action: 'file_changed', brand: person.brand.id, user: person.id, subject: id })
    }
    return oneFile({ db }, person, id)
  })
}

/** Its ending says what it is, and that doesn't change with its name. */
function sameEnding(name: string, before: string) {
  const { ending } = splitName(before)
  if (!ending || splitName(name).ending.toLowerCase() === ending.toLowerCase()) return name
  return tidyName(`${name}.${ending}`)
}

/** Deletes a file at once, and takes it out of every entry that uses it. */
export async function deleteFile({ db, files }: Tools, person: Person, id: string) {
  needs(person, 'purge')
  await save(db, async db => {
    const file = await oneFile({ db }, person, id)
    if (!file.canDelete)
      throw new Refused({ code: 'file_in_use', message: "This is used in something that you can't change." })
    await giveUpFile(db, id)
    await forgetCopies(db, { naming: id })
    await record(db, { action: 'file_deleted', brand: person.brand.id, user: person.id, subject: id })
  })
  await removeUnused(db, files)
  await forget(db)
}

export interface Opened {
  name: string
  type: string
  size: number
  hash: string
  /** Whether a browser may show it, instead of only saving it. */
  canShow: boolean
  read(part?: { from: number; to: number }): Promise<Bytes>
}

export async function openFile({ db, files }: Tools, person: Person, id: string): Promise<Opened> {
  await findFile(db, person, id)
  return openStored({ db, files }, id)
}

/** Only for whoever already knows that this person may open it. */
export async function openStored({ db, files }: Pick<Tools, 'db' | 'files'>, id: string): Promise<Opened> {
  const { name, type, size, hash } = await contentOf(db, id)
  return {
    ...{ name, type, size, hash },
    canShow: shownAs(type) !== 'other',
    async read(part) {
      const stream = await files.open(id, part)
      if (stream) return stream
      say(`The file ${id} is in the database, but not in the data folder.`)
      throw notFound()
    },
  }
}

/** Deletes files whose time is up. The content goes first, so that nothing is left that nobody knows of. */
export async function removeUnused(db: Database, files: Storage) {
  for (;;) {
    const ids = await filesToRemove(db, 100)
    if (!ids.length) return
    for (const id of ids) await files.remove(id)
    await removeFiles(db, ids)
  }
}

export const cleanFiles = (files: Storage): JobKind => ({
  every: 60 * 60 * 1000,
  run: db => removeUnused(db, files),
})
