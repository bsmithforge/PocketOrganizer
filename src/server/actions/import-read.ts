// What a zip brought in holds, read only as names: which file is which, and what the place's own files say. Every
// part of a path that becomes a name here goes through makeKey or tidyName first, so nothing in one can lead
// elsewhere. Nothing is unpacked anywhere.

import { z } from 'zod'
import type { Problem } from '../../shared/errors.ts'
import { isZone } from '../../shared/fields/date.ts'
import { makeKey } from '../../shared/keys.ts'
import { colors, icons } from '../../shared/looks.ts'
import { tests } from '../../shared/shape.ts'
import { kinds, languageLayouts } from '../../shared/types.ts'
import type { Person } from '../access.ts'
import { newId } from '../data/ids.ts'
import { lineOf, readPlaceFile } from '../markdown/place.ts'
import type { Tools } from '../tools.ts'
import { openZip, type Zip, type ZipFile, zipLimits } from '../zip/read.ts'
import { tidyName } from './file-check.ts'
import { heldFor, heldWith } from './held.ts'

/** The file of one entry in a zip, or of one language of it. */
export interface EntryFile {
  /** Its path in the zip, which stands for it in the preview. */
  path: string
  /** The short name of its type, from the folder it is in. */
  type: string
  /** Its own short name, from its file or its folder. */
  key: string
  /** For a type with a file for each language: the language, from its file name. */
  code?: string
  /** For one of the app's own files by itself: what its top says of the entry, and of the copy it was given out as. */
  id?: string
  version?: string
  file: ZipFile
}

export interface Bundle {
  zip: Zip
  /** The ID that a type it makes will have, by the type's key in the zip. */
  newType: (key: string) => string
  settings?: ZipFile
  /** The file of each type, by the short name in its file name. */
  types: Map<string, ZipFile>
  content: EntryFile[]
  /** Each file the entries use, by the ID the zip gives it. */
  files: Map<string, { name: string; file: ZipFile }>
  described?: ZipFile
  /** For each file of an entry, which entry and language it was given out as, and the version of that copy. */
  given: Map<string, { id: string; language: string; version: string }>
  /** The place it was given out by, as its list says. */
  from?: string
  /** What is neither, and stays where it is. */
  others: string[]
  /** A folder someone brought as it is, rather than one in the app's own shape. */
  asIs?: AsIs
}

/** A folder someone brought as it is: its Markdown files, and the other files that those may show. */
export interface AsIs {
  /** What the folder brought is called, such as "docs", from the one folder around everything, if there is one. */
  name: string
  /** Each Markdown file, by its path below that folder. */
  files: { path: string; within: string; file: ZipFile }[]
  /** Every other file, by its path below that folder, since a Markdown file can show one, such as a picture. */
  others: Map<string, ZipFile>
}

/** A language's code as a file name has it, such as "pt-BR", and otherwise made into a key. */
export const codeIn = (name: string) => (/^[a-z]{2,3}(-[A-Za-z0-9]{1,8})*$/.test(name) ? name : makeKey(name, '-'))
export const isId = (text: string) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(text)
const ownNames = new Set(['settings.md', 'types', 'content', 'files', 'files.md', '.pocketorganizer'])

/** What someone sent, read as the app's own export reads. */
export async function openBundle(
  tools: Pick<Tools, 'held' | 'mostUpload'>,
  person: Person,
  key: string,
): Promise<Bundle> {
  const zip = await openZip(heldFor(tools, person, key), zipLimits(tools.mostUpload))
  // A zip of the folder an export was unpacked into has that folder around everything.
  const firsts = new Set(zip.files.map(each => each.path.split('/')[0]))
  const [only] = firsts
  const around = firsts.size === 1 && !ownNames.has(only!) && zip.files.every(each => each.path.includes('/'))
  const ids = heldWith(tools, person, key).types
  const newType = (type: string) => ids.get(type) ?? ids.set(type, newId()).get(type)!
  const bundle: Bundle = { newType, zip, types: new Map(), content: [], files: new Map(), given: new Map(), others: [] }
  let listed: ZipFile | undefined
  for (const file of zip.files) {
    const path = around ? file.path.slice(only!.length + 1) : file.path
    const parts = path.split('/')
    const md = /\.md$/i.test(path)
    const stem = (name: string) => name.replace(/\.md$/i, '')
    if (path === 'settings.md') bundle.settings = file
    else if (path === 'files.md') bundle.described = file
    else if (path === '.pocketorganizer/export.json') listed = file
    else if (parts[0] === 'types' && parts.length === 2 && md && makeKey(stem(parts[1]!), '-'))
      bundle.types.set(makeKey(stem(parts[1]!), '-'), file)
    else if (parts[0] === 'content' && (parts.length === 3 || parts.length === 4) && md) {
      const [, type, entry, code] = parts
      bundle.content.push({
        path: file.path,
        type: makeKey(type!, '-'),
        key: makeKey(code ? entry! : stem(entry!), '-'),
        ...(code ? { code: codeIn(stem(code)) } : {}),
        file,
      })
    } else if (parts[0] === 'files' && parts.length === 3 && isId(parts[1]!))
      bundle.files.set(parts[1]!, { name: tidyName(parts[2]!), file })
    else bundle.others.push(file.path)
  }
  if (!bundle.settings && !bundle.types.size && !listed) return { ...bundle, ...asIs(zip) }
  if (listed) {
    let said: unknown
    try {
      said = JSON.parse((await zip.read(listed)).toString())
    } catch {}
    const read = z
      .strictObject({
        place: z.string(),
        made: z.string(),
        files: z.record(
          z.string(),
          z.strictObject({ id: z.string().refine(isId), language: z.string(), version: z.string() }),
        ),
      })
      .safeParse(said)
    // A list that can't be read only means that every file is compared with what is here now.
    if (read.success) {
      bundle.from = read.data.place
      for (const [path, each] of Object.entries(read.data.files))
        bundle.given.set(around ? `${only}/${path}` : path, each)
    }
  }
  return bundle
}

/** Markdown files, as the tools that write them name them. */
const isMarkdown = (path: string) => /\.(?:md|mdx|markdown)$/i.test(path)

/** A folder as it is. What a tool keeps for itself, in a folder starting with ".", stays where it is. */
function asIs(zip: Zip): Pick<Bundle, 'content' | 'files' | 'others' | 'asIs'> {
  const firsts = new Set(zip.files.map(each => each.path.split('/')[0]))
  const [only] = firsts
  const around = firsts.size === 1 && zip.files.every(each => each.path.includes('/'))
  const found: AsIs = { name: around ? tidyName(only!) : '', files: [], others: new Map() }
  const stays: string[] = []
  for (const file of zip.files) {
    const within = around ? file.path.slice(only!.length + 1) : file.path
    const hidden = within.split('/').some(each => each.startsWith('.'))
    if (!hidden && isMarkdown(within)) found.files.push({ path: file.path, within, file })
    else {
      stays.push(file.path)
      if (!hidden) found.others.set(within, file)
    }
  }
  return { content: [], files: new Map(), others: stays, asIs: found }
}

// ---------------------------------------------------------------- the place's files

const name = z.string().min(1).max(100)
const words = z.string().max(5000)

const settingsFile = z.strictObject({
  time_zone: z.string().max(100).refine(isZone, 'must be a time zone, such as Europe/Paris').optional(),
  language: z.string().max(40).optional(),
  languages: z.array(z.string().max(40)).max(100).optional(),
  channels: z
    .array(
      z.strictObject({
        name,
        languages: z.array(z.string().max(40)).max(100).optional(),
        formatted: z.boolean().optional(),
        removed: z.boolean().optional(),
      }),
    )
    .max(100)
    .optional(),
})
export type SettingsFile = z.infer<typeof settingsFile>

const option = z.union([name, z.strictObject({ name, hidden: z.literal(true) })])
const field = z.strictObject({
  name,
  kind: z.enum(kinds),
  title: z.boolean().optional(),
  help: words.optional(),
  required: z.boolean().optional(),
  in_list: z.boolean().optional(),
  running: z.boolean().optional(),
  per_language: z.boolean().optional(),
  shared: z.boolean().optional(),
  default: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]).optional(),
  options: z.array(option).max(500).optional(),
  unit: z.string().max(40).optional(),
  to: z.array(z.string().max(100)).max(100).optional(),
  many: z.boolean().optional(),
  steps: z.boolean().optional(),
})
const order = z.strictObject({ field: z.string().max(200), down: z.boolean().optional() })
const shape = z.strictObject({
  display: z.enum(['table', 'cards', 'board']).optional(),
  match: z.literal('any').optional(),
  conditions: z
    .array(z.strictObject({ field: z.string().max(200), is: z.enum(tests), value: z.unknown().optional() }))
    .max(50)
    .optional(),
  sort: z.array(order).max(10).optional(),
  group: order.optional(),
  columns: z.array(z.string().max(200)).max(100).optional(),
  lanes: z.string().max(200).optional(),
})
const typeFile = z.strictObject({
  type: z.string().max(60),
  name,
  plural: name,
  icon: z.enum(icons),
  color: z.enum(colors),
  private: z.boolean().optional(),
  languages: z.boolean().optional(),
  language: z.string().max(40),
  files: z.enum(languageLayouts).optional(),
  sending: z.boolean().optional(),
  channels: z
    .array(z.union([name, z.strictObject({ name, since: z.string().max(40) })]))
    .max(100)
    .optional(),
  calendar: z.boolean().optional(),
  dates: z
    .array(
      z.strictObject({
        field: z.string().max(60),
        end: z.string().max(60).optional(),
        place: z.string().max(60).optional(),
        yearly: z.boolean().optional(),
      }),
    )
    .max(20)
    .optional(),
  lanes: z.string().max(60).optional(),
  fields: z.record(z.string().max(60), field),
  views: z
    .array(z.strictObject({ name, shared: z.boolean().optional(), shape }))
    .max(100)
    .optional(),
  board: z.record(z.string().max(60), z.string().max(200)).optional(),
})
export type TypeFile = z.infer<typeof typeFile> & { guidance: string }

/** Reads a file of the place through a strict shape, naming the line of each mistake. */
function readThrough<T>(text: string, shape: z.ZodType<T>): { read?: T; below: string; problems: Problem[] } {
  const { top, node, below, problems } = readPlaceFile(text)
  if (problems.length) return { below, problems }
  const checked = shape.safeParse(top)
  if (checked.success) return { read: checked.data, below, problems: [] }
  return {
    below,
    problems: checked.error.issues.slice(0, 20).map(issue => ({
      code: 'invalid_value' as const,
      line: lineOf(node, issue.path),
      ...(issue.path.length ? { field: issue.path.join('.') } : {}),
      message:
        issue.code === 'unrecognized_keys'
          ? `There is no "${issue.keys.join('", "')}" here.`
          : `"${issue.path.join('.') || 'This'}" can't be read: ${issue.message.replace(/\.?$/, '.')}`,
    })),
  }
}

export const settingsIn = (text: string) => {
  const { read, problems } = readThrough(text, settingsFile)
  return { settings: read, problems }
}

export const typeIn = (text: string) => {
  const { read, below, problems } = readThrough(text, typeFile)
  return { type: read && { ...read, guidance: below }, problems }
}

const filesFile = z.strictObject({
  files: z
    .array(
      z.strictObject({
        file: z.string().max(1000),
        description: words.optional(),
        translations: z.record(z.string().max(40), z.record(z.string().max(40), words)).optional(),
      }),
    )
    .max(50_000),
})

/** files.md: the description of each file, and its name and description in other languages. */
export const describedIn = (text: string) => {
  const { read, problems } = readThrough(text, filesFile)
  return { files: read?.files ?? [], problems }
}
