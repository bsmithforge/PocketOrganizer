// An entry as a file holds it: written out from what the app keeps, and read back into parts that can be compared.

import type { ExtraField } from '../../shared/entries.ts'
import type { Problem } from '../../shared/errors.ts'
import { plain } from '../../shared/keys.ts'
import type { Channel } from '../../shared/sending.ts'
import { splitFile } from '../../shared/text/file.ts'
import type { Translations } from '../../shared/translations.ts'
import type { Field } from '../../shared/types.ts'
import { fieldNamed, nameOf, type Shape, textField } from './shape.ts'
import { type Context, valueOut } from './values.ts'
import {
  find,
  mostInFile,
  type Names,
  type Node,
  names,
  type Out,
  type Pair,
  readTop,
  tooMany,
  writeTop,
} from './yaml.ts'

/** A field that only this entry has. Links and files are their IDs. */
export interface ExtraState {
  id: string
  name: string
  kind: ExtraField['kind']
  unit?: string
  running?: boolean
  value?: unknown
  /** Its text in other languages, by code. */
  translations?: Record<string, string>
}

/** An item of the log, with its time as a file writes it: a day, or a moment in the place's time. */
export interface ItemState {
  id: string
  marker: number
  at: string
  /** Who wrote it down, by name. */
  by: string
  /** The ID of the running field it is a value of. A note has none. */
  field?: string
  value?: unknown
  text: string
  /** What a note links to apart from the links in its text. */
  links: string[]
  translations?: Record<string, string>
}

export interface SentState {
  id: string
  at: string
  by: string
  link: string | null
  note: string
}

/** Where it goes in one channel, in the file's language. Times are as a file writes them. */
export interface CellState {
  channel: string
  going: boolean
  planned: string | null
  hold: boolean
  text: string | null
  marker: number
  sent: SentState[]
}

/** Everything a file holds of an entry, as the app keeps it, so that a file and the app can be compared. */
export interface EntryState {
  /** By the ID of each field the file holds. Empty ones are left out. */
  values: Record<string, unknown>
  extra: ExtraState[]
  /** The newest first. */
  log: ItemState[]
  cells: CellState[]
}

/** What one file of an entry is about. */
export interface Part {
  shape: Shape
  type: { key: string; languages: boolean; fields: Field[] }
  entry: { id: string; key: string }
  /** The fields this file holds. */
  fields: Field[]
  /** Whether it holds the fields of the entry's own and the log, which are with the shared fields. */
  holdsShared: boolean
  /** The channels its cells may name. Without Sending, none. */
  channels: Channel[]
  context: Context
}

const none: Node[] = []
const isUntouched = (cell: CellState) =>
  cell.going && cell.planned === null && !cell.hold && cell.text === null && !cell.sent.length

/** The name a log item gives its field: the field's name in files, or what a field of the entry's own is called. */
export const fieldName = (part: Part, extra: ExtraState[], id: string | undefined) => {
  if (id === undefined) return undefined
  const field = part.type.fields.find(each => each.id === id)
  return field ? nameOf(part.shape, field) : extra.find(each => each.id === id)?.name
}

const translationsOut = (translations: Record<string, string> | undefined) =>
  translations && Object.keys(translations).length
    ? names(Object.entries(translations).map(([code, text]) => [code, text]))
    : undefined

function itemOut(part: Part, state: EntryState, item: ItemState): Names {
  const { context } = part
  const named = fieldName(part, state.extra, item.field)
  const field =
    part.type.fields.find(each => each.id === item.field) ??
    (state.extra.find(each => each.id === item.field) as unknown as Field | undefined)
  return names([
    ['at', item.at],
    ['by', item.by],
    ['field', named],
    ['value', field ? valueOut({ ...field, many: true }, item.value, context) : undefined],
    ['text', item.text || undefined],
    [
      'links',
      item.links.length
        ? item.links.flatMap(id => context.within?.paths.get(id) ?? context.names.get(id) ?? [])
        : undefined,
    ],
    ['translations', translationsOut(item.translations)],
  ])
}

/** One language after the first, in a file with every language. */
export interface Group {
  part: Part
  state: EntryState
}

/** The line before the text of each language after the first, which a Markdown viewer doesn't show. */
export const textOf = (code: string) => `<!-- language: ${code} -->`

/** The fields a part holds, apart from the one below the top, and where it goes. */
function fieldsOut(part: Part, state: EntryState): [string, Out | undefined][] {
  const { shape, context } = part
  const text = textField(shape, part.fields)
  const pairs: [string, Out | undefined][] = []
  for (const field of part.fields)
    if (field !== text) pairs.push([nameOf(shape, field), valueOut(field, state.values[field.id], context)])
  return pairs
}

function releasesOut(part: Part, state: EntryState): Out | undefined {
  const cells = state.cells.filter(each => !isUntouched(each))
  if (!cells.length) return undefined
  return names(
    cells.map(cell => [
      part.channels.find(each => each.id === cell.channel)?.name ?? cell.channel,
      names([
        ['going', cell.going ? undefined : false],
        ['planned', cell.planned ?? undefined],
        ['hold', cell.hold || undefined],
        ['text', cell.text ?? undefined],
        [
          'sent',
          cell.sent.length
            ? cell.sent.map(each =>
                names([
                  ['at', each.at],
                  ['by', each.by],
                  ['link', each.link ?? undefined],
                  ['note', each.note || undefined],
                ]),
              )
            : undefined,
        ],
      ]),
    ]),
  )
}

const textBelow = (part: Part, state: EntryState) => {
  const text = textField(part.shape, part.fields)
  return text ? String(valueOut(text, state.values[text.id], part.context) ?? '') : ''
}

/**
 * Writes one file of an entry. One given out by itself ends its fields with its version. See versionOf. With groups,
 * it holds every language: the first as in a file of its own, then what differs in each other one, by its code, and
 * the text of each after the text of the first.
 */
export function writeEntry(
  part: Part,
  state: EntryState,
  { version, groups = [] }: { version?: string | undefined; groups?: Group[] } = {},
): string {
  const { shape, type, entry, context } = part
  const said = shape.names
  const pairs: [string, Out | undefined][] = [
    ...(said.type ? [[said.type, type.key] as [string, Out]] : []),
    ...(said.id ? [[said.id, entry.id] as [string, Out]] : []),
    ...(said.key && part.holdsShared ? [[said.key, entry.key] as [string, Out]] : []),
    ...(said.language && type.languages ? [[said.language, context.code] as [string, Out]] : []),
    ...fieldsOut(part, state),
  ]
  if (said.extra && part.holdsShared && state.extra.length)
    pairs.push([
      said.extra,
      state.extra.map(each =>
        names([
          ['name', each.name],
          ['kind', each.kind],
          ['unit', each.unit],
          ['running', each.running || undefined],
          ['value', valueOut({ ...each, many: true } as Field, each.value, context)],
          ['translations', translationsOut(each.translations)],
        ]),
      ),
    ])
  if (said.releases) pairs.push([said.releases, releasesOut(part, state)])
  if (said.log && part.holdsShared && state.log.length)
    pairs.push([said.log, state.log.map(each => itemOut(part, state, each))])
  // A language with nothing in it yet still has its place, empty, so that it is plain where it goes.
  for (const group of groups)
    pairs.push([
      group.part.context.code,
      names([
        ...fieldsOut(group.part, group.state),
        ...(said.releases ? [[said.releases, releasesOut(group.part, group.state)] as [string, Out | undefined]] : []),
      ]),
    ])
  if (version && said.version) pairs.push([said.version, version])
  const text = textField(shape, part.fields)
  const texts = [
    textBelow(part, state),
    ...(text?.perLanguage
      ? groups.map(group => {
          const below = textBelow(group.part, group.state)
          return below ? `${textOf(group.part.context.code)}\n\n${below}` : textOf(group.part.context.code)
        })
      : []),
  ].filter(Boolean)
  const below = texts.join('\n\n')
  return `---\n${writeTop(names(pairs))}---\n${below ? `\n${below}\n` : ''}`
}

// ---------------------------------------------------------------- reading

/** What a file says, in parts, each still as it was written and with its line. */
export interface FileParts {
  said: Partial<Record<'type' | 'id' | 'key' | 'language' | 'version', { text: string; line: number }>>
  /** By the ID of each field that the file has a value for, also an empty one. */
  fields: Map<string, Node>
  extra?: Node
  releases?: Node
  log?: Node
  /** Names that are neither a field nor anything else the file may hold. */
  unknown: Pair[]
  /** In a folder's file, those with names of their own inside them, which can't be one field. */
  nested?: string[]
  /** The lines of the file that each name is on, for the mistakes the app's own checks find. */
  problems: Problem[]
  /**
   * In a file with every language, what each language after the first says, by its code. Their mistakes are with
   * those of the whole file.
   */
  groups?: Map<string, FileParts>
}

const wrong = (line: number, message: string, field?: string): Problem => ({
  code: 'invalid_value',
  line,
  ...(field ? { field } : {}),
  message,
})

/**
 * Reads a file into parts, without yet knowing what each value means. Nothing in it has to be at its top: a shape
 * without names for the entry's ID and type takes the file as it is. For a type with languages, a name at the top that
 * is the code of another language holds what differs in it, as does the text after a line such as
 * "<!-- language: fr -->". See writeEntry.
 */
export function readEntry(
  given: string,
  part: Pick<Part, 'shape' | 'type'>,
  /** The codes of the languages after the first, for a type with languages. */
  others: string[] = [],
): FileParts {
  const parts: FileParts = { said: {}, fields: new Map(), unknown: [], problems: [] }
  if (new TextEncoder().encode(given).length > mostInFile)
    return { ...parts, problems: [{ code: 'too_large', most: 1, message: 'A file can be up to 1 MB.' }] }
  const file = given.replace(/\r\n?/g, '\n')
  const { fields: top, text: below } = splitFile(file)
  const inside = top.replace(/^\uFEFF?---[ \t]*\n?/, '').replace(/(?:^|\n)---[ \t]*\n?$/, '')
  const read = top ? readTop(inside, 2) : { top: { is: 'names', line: 1, pairs: [] } as Node, problems: [] }
  const problems = [...read.problems, ...tooMany(read.top)]
  if (problems.length || !read.top) return { ...parts, problems }
  const { shape } = part
  const fields = part.type.fields.filter(each => !each.hidden)
  const codes = part.type.languages ? others : []
  const reserved = new Map(Object.entries(shape.names).map(([what, name]) => [name, what]))
  const groups = new Map<string, FileParts>()
  const groupOf = (code: string) => {
    if (!groups.has(code)) groups.set(code, { said: {}, fields: new Map(), unknown: [], problems: [] })
    return groups.get(code)!
  }
  const fieldIn = (into: FileParts, field: Field, pair: Pair) => {
    if (into.fields.has(field.id)) parts.problems.push(wrong(pair.line, `"${field.name}" is there twice.`, pair.name))
    else into.fields.set(field.id, pair.node)
  }
  for (const pair of read.top.is === 'names' ? read.top.pairs : []) {
    const what = reserved.get(pair.name)
    // Shared fields are written in the file of the first language, but are taken from any.
    const field = what ? undefined : fieldNamed(shape, fields, pair.name)
    if (what === 'extra' || what === 'log' || what === 'releases') parts[what] = pair.node
    else if (what) {
      const value = wordIn(pair.node)
      if (value === undefined) parts.problems.push(wrong(pair.line, `"${pair.name}" needs a value.`, pair.name))
      else parts.said[what as keyof FileParts['said']] = { text: value, line: pair.line }
    } else if (field) fieldIn(parts, field, pair)
    else if (!codes.includes(pair.name)) parts.unknown.push(pair)
    else if (pair.node.is === 'value' && pair.node.value === null && !groups.has(pair.name)) groupOf(pair.name)
    else if (pair.node.is !== 'names' || groups.has(pair.name))
      parts.problems.push(
        wrong(
          pair.line,
          groups.has(pair.name)
            ? `"${pair.name}" is there twice.`
            : `"${pair.name}" holds the fields that differ in that language, each by its name.`,
          pair.name,
        ),
      )
    else {
      const group = groupOf(pair.name)
      for (const each of pair.node.pairs) {
        const inGroup = reserved.get(each.name)
        const own = inGroup ? undefined : fieldNamed(shape, fields, each.name)
        const at = `${pair.name}.${each.name}`
        if (inGroup === 'releases') group.releases = each.node
        else if (inGroup)
          parts.problems.push(wrong(each.line, `"${each.name}" is written once, above "${pair.name}".`, at))
        else if (own?.perLanguage) fieldIn(group, own, each)
        else
          parts.problems.push(
            wrong(
              each.line,
              own
                ? `"${own.name}" is the same in every language, so it is written once, above "${pair.name}".`
                : `There is no field "${each.name}" that differs by language.`,
              at,
            ),
          )
      }
    }
  }

  // The text of each language follows the line that names it. What comes before the first is the first language's.
  const text = textField(shape, part.type.fields)
  const start = file.length - below.length
  const marks = codes.length ? [...below.matchAll(/^<!--[ \t]*language:[ \t]*([^\s>]+)[ \t]*-->[ \t]*$/gm)] : []
  const pieces = [
    { code: undefined as string | undefined, from: 0, to: marks[0]?.index ?? below.length, line: 0 },
    ...marks.map((mark, i) => ({
      code: mark[1]!,
      from: mark.index + mark[0].length,
      to: marks[i + 1]?.index ?? below.length,
      line: lineOf(file, start + mark.index),
    })),
  ]
  const told = new Set<string>()
  for (const { code, from, to, line: marked } of pieces) {
    const piece = below.slice(from, to)
    const lead = /^(?:[ \t]*\n)*/.exec(piece)![0].length
    const body = piece.slice(lead).trimEnd()
    const line = lineOf(file, start + from + lead)
    if (code !== undefined && (!codes.includes(code) || told.has(code))) {
      const message = told.has(code)
        ? `The text in "${code}" is there twice.`
        : `There is no other language "${code}" here.`
      parts.problems.push(wrong(marked, message))
      continue
    }
    if (code !== undefined) told.add(code)
    const into = code === undefined ? parts : groupOf(code)
    if (!body) continue
    if (!text) parts.problems.push(wrong(line, 'The text below the fields has no field to go in.'))
    else if (code !== undefined && !text.perLanguage)
      parts.problems.push(wrong(line, `"${text.name}" is the same in every language, so it is written once.`))
    else if (into.fields.has(text.id))
      parts.problems.push(wrong(line, `"${text.name}" is there twice: at the top and below it.`))
    else into.fields.set(text.id, { is: 'value', line, value: body, written: body, quoted: true })
  }
  return groups.size ? { ...parts, groups } : parts
}

const lineOf = (file: string, offset: number) => file.slice(0, offset).split('\n').length

/** The items of a list, or nothing if it isn't one. */
export const itemsIn = (node: Node | undefined) => (node?.is === 'list' ? node.items : node ? undefined : none)
export const named = (node: Node, name: string) => find(node, name)?.node
export const wordIn = (node: Node | undefined) =>
  node?.is === 'value' && node.value !== null ? node.written : undefined

/** The key that matches an item of the log in a file with one in the app: when, who, and which field. */
export const itemKey = (at: string, by: string, field: string | undefined) =>
  `${at}|${plain(by).trim()}|${plain(field ?? '').trim()}`

/** Translations as a file writes them, by code, back into the app's form for one part. */
export const translationsIn = (node: Node | undefined, part: string): Translations | undefined => {
  if (node?.is !== 'names') return undefined
  return Object.fromEntries(node.pairs.map(each => [each.name, { [part]: wordIn(each.node) ?? '' }]))
}
