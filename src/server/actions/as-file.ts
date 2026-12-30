// An entry as a file: giving it out, and seeing and then saving what a file brought back would change.

import { createHash } from 'node:crypto'
import type { FileChange, FileChoices, FilePreview, FileSaved } from '../../shared/as-file.ts'
import { type Problem, Refused } from '../../shared/errors.ts'
import type { Channel } from '../../shared/sending.ts'
import type { Kind } from '../../shared/types.ts'
import { levelFor, type Person } from '../access.ts'
import { entriesNamed, findDownload, keepDownload } from '../data/as-file.ts'
import { type Database, save } from '../data/database.ts'
import { nameEntries } from '../data/entries.ts'
import { describeFiles } from '../data/files.ts'
import { mainLanguage } from '../data/languages.ts'
import type { StoredType } from '../data/types.ts'
import { type FolderShape, holds, readFolderFile, shapeOf, type Where } from '../markdown/folder.ts'
import { type EntryState, type FileParts, readEntry, writeEntry } from '../markdown/form.ts'
import { inTurn, type Known, knownFrom } from '../markdown/known.ts'
import { ownShape, versionOf } from '../markdown/shape.ts'
import type { Context } from '../markdown/values.ts'
import { few } from '../markdown/yaml.ts'
import type { Tools } from '../tools.ts'
import { type Asked, type ByFile, markerOf, oneEntry, openEntry } from './entries.ts'
import { checkValues, type ExtraInput, type LookUp, lookIn } from './entry-check.ts'
import { type Compared, compare, mentionedIn, type Sides, type Step } from './file-compare.ts'
import { asSeen, codeOf, everyLanguageOf, layoutOf, nowOf, othersOf, pointedBy, type Side } from './file-now.ts'
import { fingerprint, keepUndo, type Made, stepsBack, takeBack, takeSteps, type Undo, valuesIn } from './file-steps.ts'
import { filesFor } from './files.ts'
import { inTurns } from './turns.ts'

/** The copy of a file with every language is kept under this, which no language has as its code. */
export const everyCode = '*'

/** An entry as a file, as this person can see it. A copy is kept, to know it again when it comes back. */
export async function downloadEntry({ db }: Pick<Tools, 'db'>, person: Person, id: string, asked?: Asked) {
  return save(db, async db => {
    const opened = await openEntry(db, person, id, 'view', asked)
    const { type, entry } = opened
    const keep = async (language: string, file: string, version: string, state: unknown) => {
      await keepDownload(db, { brand: person.brand.id, entry: id, language, user: person.id, version, file, state })
      return file
    }
    if (layoutOf(type, person) === 'first_language_first') {
      // Every language, whichever is being read.
      const first = opened.at.key === mainLanguage ? opened : await openEntry(db, person, id, 'view')
      const [main, ...others] = await everyLanguageOf(db, person, first, 'view')
      const groups = others.map(each => ({ part: each.now.part, state: each.now.state }))
      const version = versionOf(writeEntry(main!.now.part, main!.now.state, { groups }))
      const file = writeEntry(main!.now.part, main!.now.state, { version, groups })
      // What each language held, also those with nothing yet, to know what changed in each.
      const state = Object.fromEntries([main!, ...others].map(each => [each.code, each.now.state]))
      return { name: `${entry.key}.md`, file: await keep(everyCode, file, version, state) }
    }
    const { part, state } = await nowOf(db, person, opened)
    const version = versionOf(writeEntry(part, state))
    const file = await keep(opened.at.key, writeEntry(part, state, { version }), version, state)
    return { name: type.languages ? `${entry.key}.${codeOf(type, opened.at)}.md` : `${entry.key}.md`, file }
  })
}

/** One language of what a file would change: from the file, compared with the entry and the copy given out. */
interface Read {
  side: Side
  compared: Compared
}

const noParts = (): FileParts => ({ said: {}, fields: new Map(), unknown: [], problems: [] })

/** What a file in a zip brings with it, which a file by itself says at its top or not at all. */
export interface FromZip {
  /** The version of the copy it was given out as, which the zip lists beside it. */
  version?: string | undefined
  /** The entry that each path in the file leads to, in the zip or here, for those that may be seen. */
  known?: Known
  /** The file here that each file of the zip became, by the ID the zip gives it. */
  files?: Map<string, string>
  /** The entry is being brought in from it, so its notes and sends keep who wrote them. */
  bringing?: boolean
  /** The paths to entries of the zip that stay out, which links to them leave out. */
  left?: Set<string>
  /** What the zip calls the entry and its type, when they have another ID or key here. */
  as?: { id?: string | undefined; type?: string | undefined }
  /** For a folder brought as it is: how its files hold their entries, and what this one's place says about it. */
  folder?: { shape: FolderShape; where: Where }
  /** The file of the zip that each path in it shows, such as a picture. */
  shown?: Map<string, string>
  /** Entries and files that the same zip adds, which aren't here yet. What names them is checked once they are. */
  coming?: Set<string>
  /** Channels that the same zip adds, which aren't here yet. */
  toBe?: Channel[]
  /** Lets everyone else have a turn. See Sides. */
  pause?: () => Promise<void>
  /** For a file of a folder brought before: the file as it last matched its entry, which it is compared with. */
  kept?: { file: string; state: unknown }
  /** Its notes are checked later, by the same rules, with what many new entries look up at once. */
  notesLater?: boolean
  /** The fields its type was just given for names the zip's files have. See Sides. */
  fresh?: Map<string, string> | undefined
  /** The kind that suits each name the type doesn't have in every file of the entry. See Sides. */
  kinds?: Map<string, Kind> | undefined
}

/** Takes links to entries that aren't here yet out of what is checked, and a link field left with none out too. */
function leaveComing(type: StoredType, values: Record<string, unknown>, extra: ExtraInput[], coming: Set<string>) {
  const without = (value: unknown) =>
    Array.isArray(value) ? value.filter(each => !coming.has(each)) : coming.has(value as string) ? [] : value
  for (const [key, value] of Object.entries(values)) {
    if (type.fields.find(each => each.key === key)?.kind !== 'link') continue
    const left = without(value)
    if (Array.isArray(left) && !left.length && left !== value) delete values[key]
    else values[key] = left
  }
  for (const each of extra) if (each.kind === 'link' || each.kind === undefined) each.value = without(each.value)
}

/** Finds the files that aren't here yet too. */
const withComing = (look: LookUp, coming: Set<string> = new Set()): LookUp => ({
  ...look,
  files: async ids => [
    ...ids.filter(each => coming.has(each)),
    ...(await look.files(ids.filter(each => !coming.has(each)))),
  ],
})

/** How a file of an entry is read: as the app writes it, or through the shape of a folder brought as it is. */
export const partsOf = (type: StoredType, person: Person, text: string, zipped: FromZip) =>
  zipped.folder
    ? readFolderFile(text, { folder: zipped.folder.shape, fields: type.fields }, zipped.folder.where, zipped.known)
    : readEntry(text, { shape: ownShape, type }, othersOf(type, person))

/** What one language of a file would change, compared with what the entry holds there now. */
export function compareSide(
  db: Database,
  person: Person,
  side: Side,
  file: FileParts,
  base: Sides['base'],
  ids: Known,
  zipped: FromZip,
) {
  const { type } = side.opened
  const { folder } = zipped
  const context: Context = {
    ...side.now.part.context,
    ids,
    ...(zipped.files ? { fromZip: zipped.files } : {}),
    ...(zipped.left ? { left: zipped.left } : {}),
    ...(zipped.shown ? { shown: zipped.shown } : {}),
  }
  return compare(db, {
    person,
    type,
    entry: side.opened.entry,
    // A folder's file holds only the fields its shape takes. The others stay as they are.
    part: folder
      ? {
          ...side.now.part,
          context,
          shape: shapeOf(folder.shape, type.fields),
          fields: side.now.part.fields.filter(each => holds(folder.shape, each)),
        }
      : { ...side.now.part, context },
    now: side.now.state,
    own: side.now.own,
    items: side.now.items,
    channels: [...side.now.channels, ...(type.sending ? (zipped.toBe ?? []) : [])],
    file,
    base,
    context,
    bringing: zipped.bringing,
    notesLater: zipped.notesLater,
    fresh: zipped.fresh,
    kinds: zipped.kinds,
    pause: zipped.pause ?? inTurns(),
  })
}

/** Which language a file says it is in, and what is wrong with that, or with the type it says. */
export function saidIn(type: StoredType, person: Person, { said, groups }: FileParts, zipType?: string) {
  const mistakes: Problem[] = []
  const wrong = (line: number, field: string, message: string) =>
    mistakes.push({ code: 'invalid_value', line, field, message })
  let code = type.language
  if (type.languages && !said.language)
    mistakes.push({
      code: 'required',
      line: 2,
      field: 'language',
      message: `Say which language it is in, such as "language: ${groups ? type.language : (othersOf(type, person)[0] ?? type.language)}".`,
    })
  else if (groups && said.language && said.language.text !== type.language)
    wrong(said.language.line, 'language', 'This file writes its languages in two ways at once.')
  else if (type.languages && said.language) {
    if (person.brand.languages.includes(said.language.text)) code = said.language.text
    else wrong(said.language.line, 'language', `There is no language "${said.language.text}" here.`)
  } else if (said.language && said.language.text !== type.language)
    wrong(said.language.line, 'language', `"${type.plural}" are written in one language.`)
  if (said.type && said.type.text !== type.key && said.type.text !== zipType)
    wrong(said.type.line, 'type', "This is the file of another type's entry.")
  return { code, mistakes }
}

/** What a file would change in an entry, worked out the same way for the preview and for saving it. */
export async function readBack(db: Database, person: Person, id: string, file: string, zipped: FromZip = {}) {
  const first = await openEntry(db, person, id, 'edit')
  const { type } = first
  const readOf = (text: string) => partsOf(type, person, text, zipped)
  const parts = readOf(file)
  const { code, mistakes: wrongly } = saidIn(type, person, parts, zipped.as?.type)
  // A file that can't be read may say its language where it can't be found.
  const mistakes: Problem[] = [
    ...parts.problems,
    ...wrongly.filter(each => !parts.problems.length || each.code !== 'required'),
  ]
  const wrong = (line: number | undefined, field: string, message: string) =>
    mistakes.push({ code: 'invalid_value', ...(line ? { line } : {}), field, message })
  const { said, groups } = parts
  const opened = code === type.language ? first : await openEntry(db, person, id, 'edit', code)
  const holdsShared = opened.at.key === mainLanguage
  const other = said.id
    ? said.id.text !== id && said.id.text !== zipped.as?.id
    : holdsShared && said.key !== undefined && said.key.text !== first.entry.key
  if (other) {
    // Named only for someone who can see it.
    const [found] = said.id ? await nameEntries(db, person.brand.id, [said.id.text]) : []
    const title = found && levelFor(person, found.type) !== 'none' ? found.title : undefined
    const where = said.id ?? said.key!
    wrong(
      where.line,
      where === said.id ? 'id' : 'key',
      title ? `This is the file of "${title}", not of "${first.entry.title}".` : 'This is the file of another entry.',
    )
  }
  // Each language the file holds, the first first. A language it leaves out stays as it is.
  const sides: Side[] = groups
    ? (await everyLanguageOf(db, person, first, 'edit')).filter(
        each => each.code === type.language || groups.has(each.code),
      )
    : [{ code, opened, now: await nowOf(db, person, opened) }]
  const version = said.version?.text ?? zipped.version
  const copyIn = async (language: string) =>
    version && !mistakes.length ? findDownload(db, { entry: id, language, user: person.id, version }) : undefined
  const ownCopy = zipped.kept
    ? { file: zipped.kept.file, state: zipped.kept.state, madeAt: undefined }
    : await copyIn(groups ? everyCode : opened.at.key)
  // A file with every language whose other languages were taken out is still known by its copy.
  const keptTogether = !ownCopy && !groups && type.languages ? await copyIn(everyCode) : undefined
  const copy = ownCopy ?? keptTogether
  const copyTogether = groups !== undefined || keptTogether !== undefined
  // Saving needs everything to be as it was when the file was looked at, also the copy it was compared with.
  const marker = createHash('sha256')
    .update(
      JSON.stringify([
        sides.map(each => [markerOf(each.opened.entry), each.now.state]),
        zipped.kept ? versionOf(zipped.kept.file) : copy ? version : null,
      ]),
    )
    .digest('hex')
    .slice(0, 16)
  const answer = { sides, marker, mistakes, together: groups !== undefined, downloaded: copy?.madeAt }
  if (mistakes.length) return { ...answer, mistakes: few(mistakes), reads: [] as Read[], notices: [] as string[] }

  const baseParts = copy && readOf(copy.file)
  const baseOf = (side: Side) => {
    if (!copy || !baseParts) return undefined
    if (!copyTogether) return { state: keptAsSeen ?? (copy.state as EntryState), parts: baseParts }
    const state = (copy.state as Record<string, EntryState>)[side.code]
    const isFirst = side.code === type.language
    return state && { state, parts: isFirst ? baseParts : (baseParts.groups?.get(side.code) ?? noParts()) }
  }
  const fileOf = (side: Side, i: number) => (i === 0 ? parts : groups!.get(side.code)!)
  // Each entry the file names, looked up at once. What this person can't see is as if it weren't there.
  const kept = zipped.kept?.state as EntryState | undefined
  const mentioned = [parts, ...(groups?.values() ?? [])].flatMap(each => mentionedIn(each, type))
  const asked = [...new Set([...mentioned, ...(kept ? pointedBy(type, kept) : [])])]
  const found = await entriesNamed(db, person.brand.id, {
    ids: asked.filter(each => !each.includes('/')),
    names: asked.filter(each => each.includes('/')),
  })
  const ids = new Map<string, string>()
  for (const each of found)
    if (levelFor(person, each.type) !== 'none') {
      ids.set(each.id, each.id)
      ids.set(each.name, each.id)
    }
  // The copy of a folder's file is as whoever brought it saw it, and only what this person sees may count.
  const keptAsSeen = kept && asSeen(type, kept, id => ids.has(id))
  const known = inTurn(zipped.known ?? knownFrom(), knownFrom(ids))
  const notices = new Set<string>()
  if (!copy && !zipped.bringing)
    notices.add(
      version
        ? "The copy this file was made from isn't kept any more, so every difference counts as a change."
        : "This file doesn't say which copy it was made from, so every difference counts as a change.",
    )
  const reads: Read[] = []
  for (const [i, side] of sides.entries()) {
    const compared = await compareSide(db, person, side, fileOf(side, i), baseOf(side), known, zipped)
    for (const each of compared.notices) notices.add(each)
    mistakes.push(...few(compared.mistakes))
    // In a file with every language, each change says its language when it is only that language's.
    if (groups)
      for (const { change } of compared.planned) {
        const own =
          i > 0 ||
          change.about === 'release' ||
          change.about === 'sent' ||
          (change.about === 'value' && type.fields.some(each => each.key === change.field && each.perLanguage))
        if (i > 0) change.part = `${side.code}:${change.part}`
        if (own) change.language = side.code
      }

    // The same checks as a change made on the page, before anything is saved, so that each mistake can name its line.
    const { values, extra, lines } = valuesIn(
      compared.planned.flatMap(each => each.steps.map(step => [step, each.change.line] as const)),
    )
    if (zipped.coming?.size) leaveComing(type, values, extra, zipped.coming)
    if (Object.keys(values).length || extra.length) {
      const { problems } = await checkValues(db, person, type, { values, extra }, side.opened.entry, side.opened.at, {
        look: withComing(lookIn(db, person), zipped.coming),
      })
      for (const each of problems) {
        const [, part, at] = /^(values|extra)\.([^.]+)/.exec(each.field ?? '') ?? []
        const line = part === 'values' ? lines.values[at!] : part === 'extra' ? lines.extra[Number(at)] : undefined
        mistakes.push({ ...each, ...(line ? { line } : {}) })
      }
    }
    reads.push({ side, compared })
  }
  return { ...answer, mistakes: few(mistakes), reads, notices: [...notices] }
}

/** Every change of every language a file holds. */
export const changesIn = (reads: Read[]): FileChange[] =>
  reads.flatMap(each => each.compared.planned.map(one => one.change))

/** The ID of everything that changes point at, before and after: entries and files. */
export const pointedIn = (changes: FileChange[]) => [
  ...new Set(
    changes
      .flatMap(each => [each.was, each.becomes])
      .flatMap(each => (each && typeof each === 'object' && !Array.isArray(each) ? Object.values(each) : [each]))
      .flat()
      .filter((each): each is string => typeof each === 'string' && /^[0-9a-f-]{36}$/.test(each)),
  ),
]

/** A name the type doesn't have, as the API says it. */
const asUnknown = ({ name, line, kind, value }: Compared['unknown'][number]) => ({ name, line, kind, value })

/** What a file dropped on an entry's page would change. Nothing is saved. */
export async function previewFile(
  { db }: Pick<Tools, 'db'>,
  person: Person,
  id: string,
  file: string,
): Promise<FilePreview> {
  return save(db, async db => {
    const { marker, mistakes, reads, notices, sides, together, downloaded } = await readBack(db, person, id, file)
    const { type } = sides[0]!.opened
    const changes = mistakes.length ? [] : changesIn(reads)
    const pointed = pointedIn(changes)
    const linked = (await nameEntries(db, person.brand.id, pointed)).filter(
      each => levelFor(person, each.type) !== 'none',
    )
    const files = await describeFiles(db, await filesFor(db, person, pointed))
    const layout = together ? 'first_language_first' : 'each_language'
    return {
      marker,
      ...(type.languages && !together ? { language: sides[0]!.code } : {}),
      ...(type.languages && layout !== layoutOf(type, person) ? { otherLayout: layout } : {}),
      known: downloaded !== undefined,
      ...(downloaded ? { downloaded } : {}),
      mistakes,
      changes,
      unknown: mistakes.length ? [] : (reads[0]?.compared.unknown ?? []).map(asUnknown),
      notices: mistakes.length ? [] : notices,
      linked,
      files,
    }
  })
}

/** Saves what a file brings, as someone chose after looking at it, all of it or none of it. It can be undone. */
export async function saveFile(
  tools: Tools,
  person: Person,
  id: string,
  file: string,
  choices: FileChoices,
): Promise<FileSaved> {
  const { entry, count, back, after } = await save(tools.db, async db => {
    const read = await readBack(db, person, id, file)
    if (read.mistakes.length) throw new Refused(...(read.mistakes as [Problem]))
    if (choices.marker !== read.marker)
      throw new Refused({ code: 'changed', message: 'This changed since the file was looked at. Drop it again.' })
    const { count, back } = await applyFile({ ...tools, db }, person, id, read, choices, { file: new Set() })
    const after = back.length
      ? await fingerprint(
          db,
          person,
          id,
          back.map(each => each.code),
        )
      : undefined
    const { sides } = read
    const entry = await oneEntry({ db }, person, id, sides[0]!.opened.type.languages ? sides[0]!.code : undefined)
    return { entry, count, back, after }
  })
  if (!after) return { entry, count }
  const undo = keepUndo(tools.undos, { brand: person.brand.id, entry: id, user: person.id, sides: back, marker: after })
  return { entry, count, undo }
}

/** What reading a file back gave. */
export type ReadBack = Awaited<ReturnType<typeof readBack>>

/**
 * Takes the changes of a file that was read, with what someone chose for each clash and each name the type doesn't
 * know. Gives how many were taken, and the steps that take them back, the last language first.
 */
export async function applyFile(
  tools: Tools,
  person: Person,
  id: string,
  { reads, sides }: ReadBack,
  choices: Omit<FileChoices, 'marker'>,
  /** The entry is being added from the file, so this is part of adding it, or else what the file changes is its own. */
  { adding = false, file }: { adding: true; file?: undefined } | { adding?: false; file: ByFile },
) {
  const problems: Problem[] = []
  const keep = choices.keep ?? {}
  const chosen = reads.map(() => [] as Step[])
  const clashes = new Set<string>()
  let count = 0
  for (const [i, { compared }] of reads.entries())
    for (const { change, steps } of compared.planned) {
      const picked = keep[change.part]
      if (change.clash) clashes.add(change.part)
      if (change.clash && !picked)
        problems.push({
          code: 'required',
          field: `keep.${change.part}`,
          message: 'Choose which to keep: the file, or what is here.',
        })
      if (!change.clash || picked === 'file') {
        chosen[i]!.push(...steps)
        count++
      }
    }
  for (const part of Object.keys(keep))
    if (!clashes.has(part))
      problems.push({ code: 'unknown_name', field: `keep.${part}`, message: 'There is no such clash.' })
  const unknown = choices.unknown ?? {}
  const named = reads[0]?.compared.unknown ?? []
  for (const each of named) {
    // A name such as "toString" is never one of the object's own.
    const picked = Object.hasOwn(unknown, each.name) ? unknown[each.name] : undefined
    const field = `unknown.${each.name}`
    if (!picked)
      problems.push({ code: 'required', field, message: `Say whether to keep "${each.name}" on this entry.` })
    else if (picked === 'keep' && !each.extra)
      problems.push({
        code: 'invalid_value',
        field,
        message: `"${each.name}" holds names of its own, so it can't be a field.`,
      })
    else if (picked === 'keep') {
      chosen[0]!.push({ extra: each.extra! })
      count++
    }
  }
  for (const name of Object.keys(unknown))
    if (!named.some(each => each.name === name))
      problems.push({ code: 'unknown_name', field: `unknown.${name}`, message: `The file has no "${name}" to keep.` })
  if (problems.length) throw new Refused(...(problems as [Problem]))

  const { type } = sides[0]!.opened
  // Undo takes back the last language first, each in the same order as saving.
  const back: Undo['sides'] = []
  for (const [i, side] of sides.entries()) {
    const steps = chosen[i]!
    if (!steps.length) continue
    const made: Made = await takeSteps(tools, person, id, type, side.code, steps, { adding, file })
    back.unshift({ code: side.code, ...stepsBack(type, side, steps, made) })
  }
  return { count, back }
}

/** Takes back a file this person saved in an entry a moment ago, unless anything changed since. */
export async function undoFile(tools: Tools, person: Person, id: string, undo: string, asked?: Asked) {
  await takeBack(tools, person, id, undo)
  return oneEntry(tools, person, id, asked)
}
