// A file of a folder someone brought as it is, such as this project's docs, a Hugo site or a notes vault: its top in
// YAML, TOML or nothing, its first heading and its text, read into the same parts as a file of the app's own, through
// the folder's shape. Nothing in the file is changed, and what the shape doesn't take stays in it.

import type { Problem } from '../../shared/errors.ts'
import { plain } from '../../shared/keys.ts'
import { once } from '../../shared/once.ts'
import type { Field } from '../../shared/types.ts'
import type { FileParts } from './form.ts'
import { type Known, knownFrom } from './known.ts'
import type { Shape } from './shape.ts'
import { readToml } from './toml.ts'
import { mostInFile, type Node, type Pair, readTop, tooMany } from './yaml.ts'

/** How a folder's files hold its entries. Fields are named by their keys, so that it holds before the type is made. */
export interface FolderShape {
  /** The name at the top of each field it takes from there, by the field's key. */
  names: Record<string, string>
  /** The field below the top, or below the first heading when that is the title. */
  text?: string
  /**
   * The field that names each entry. Its name at the top comes first, then the first heading, when the file starts
   * with one and `heading` says so, and then the file's own name.
   */
  title?: { field: string; heading: boolean }
  /** The field a day at the start of a file's name goes in, as in 2016-05-20-welcome.md, when the top doesn't say it. */
  date?: string
  /** The choice field that the folder each file is in goes in. Files at the top have none. */
  folder?: string
  /** Where a file's language is: its first folder, or the end of its name, as about.fr.md has it. */
  languages?: { by: 'folder' | 'name'; first: string }
  /** Whether links are written as [[Name]], as notes apps write them. */
  wiki: boolean
  /** Names at the top that were left out of the type. They stay in the files as they are, and nothing asks about them. */
  left?: string[]
}

/** What a file's place says about it, since a folder's files say some of what they are by where they are. */
export interface Where {
  /** What its file name calls it, such as "Welcome to Jekyll" for 2016-05-20-welcome-to-jekyll.md. */
  named: string
  /** The day at the start of its name. */
  day?: string
  /** The folder it is in, below the one that holds them all. */
  folder?: string
  /** Its language, from its folder or its name. */
  language?: string
}

/** The shape step 1's reader takes, for a type whose fields are known. */
export function shapeOf(folder: FolderShape, fields: Pick<Field, 'id' | 'key'>[]): Shape {
  const ids = new Map(fields.map(each => [each.key, each.id]))
  const id = (key: string | undefined) => (key === undefined ? undefined : ids.get(key))
  return {
    names: {},
    fields: Object.fromEntries(
      Object.entries(folder.names).flatMap(([key, name]) => (id(key) ? [[id(key)!, name]] : [])),
    ),
    text: id(folder.text) ?? null,
  }
}

/** Whether a file of the folder holds a field, so that a file without it says it is empty. */
export const holds = (folder: FolderShape, field: Pick<Field, 'key'>) =>
  Object.hasOwn(folder.names, field.key) ||
  [folder.text, folder.title?.field, folder.date, folder.folder].includes(field.key)

/** A file's top, as it was written, and where its text starts. */
export function splitTop(file: string): { format: 'yaml' | 'toml' | null; inside: string; text: string } {
  const yaml = /^\uFEFF?---[ \t]*\n((?:[\s\S]*?\n)?)---[ \t]*(?:\n|$)/.exec(file)
  if (yaml) return { format: 'yaml', inside: yaml[1]!, text: file.slice(yaml[0].length) }
  const toml = /^\uFEFF?\+\+\+[ \t]*\n((?:[\s\S]*?\n)?)\+\+\+[ \t]*(?:\n|$)/.exec(file)
  if (toml) return { format: 'toml', inside: toml[1]!, text: file.slice(toml[0].length) }
  return { format: null, inside: '', text: file.replace(/^\uFEFF/, '') }
}

/** What a file's top holds, in YAML or TOML, with the line each part is on. */
export function topOf(file: string): { format: 'yaml' | 'toml' | null; top: Node; problems: Problem[]; text: string } {
  const { format, inside, text } = splitTop(file)
  const none: Node = { is: 'names', line: 1, pairs: [] }
  if (!format) return { format, top: none, problems: [], text }
  const read = format === 'toml' ? readToml(inside, 2) : readTop(inside, 2)
  return { format, top: read.top ?? none, problems: [...read.problems, ...tooMany(read.top)], text }
}

/**
 * The first heading of a text, when it starts with one after blank lines, comments and lines of HTML, such as an
 * anchor, what came before it, which stays in the text, and what comes after it.
 */
export function headingOf(text: string):
  | {
      title: string
      line: number
      before: string
      rest: string
      restLine: number
      /** Where its words are in the text, and where the text after it starts. */
      words: [number, number]
      restAt: number
      /** Where the lines before it are in the text. */
      beforeAt: [number, number]
    }
  | undefined {
  const lead = leadOf(text)
  const end = text.indexOf('\n', lead.length)
  const first = end < 0 ? text.slice(lead.length) : text.slice(lead.length, end)
  const marks = /^#{1,6}[ \t]+/.exec(first)?.[0]
  if (!marks) return undefined
  const words = withoutMarks(first.slice(marks.length))
  if (!words) return undefined
  const restAt = end < 0 ? text.length : end + 1
  const after = text.slice(restAt)
  const gap = /^(?:[ \t]*\n)*/.exec(after)![0]
  const from = lead.length + marks.length
  return {
    title: words.trim(),
    line: lineAt(text, lead.length),
    before: lead.trim(),
    rest: after.slice(gap.length),
    restLine: lineAt(text, restAt + gap.length),
    words: [from, from + words.length],
    restAt: restAt + gap.length,
    beforeAt: [lead.length - lead.trimStart().length, lead.length - lead.trimStart().length + lead.trim().length],
  }
}

/**
 * The words of a heading without the marks that may close it, as in "## Goats ##". It looks from the end rather than
 * with a pattern, which would take minutes for a long row of spaces.
 */
function withoutMarks(line: string) {
  const blank = (at: number) => line[at] === ' ' || line[at] === '\t'
  const back = (at: number) => {
    let end = at
    while (end > 0 && blank(end - 1)) end--
    return end
  }
  const end = back(line.length)
  let marks = end
  while (marks > 0 && line[marks - 1] === '#') marks--
  return line.slice(0, marks < end && marks > 0 && blank(marks - 1) ? back(marks) : end)
}

/** The blank lines, comments and lines of HTML that start a text, such as an anchor before its first heading. */
export const leadOf = (text: string) =>
  /^(?:[ \t]*\n|[ \t]*<!--[\s\S]*?-->[ \t]*\n|[ \t]*<[a-z][^<>\n]*>(?:<\/[a-z]+>)?[ \t]*\n)*/i.exec(text)![0]

/**
 * How a file of a folder is laid out: where its top ends, the first heading when that names the entry, and its words
 * below, as readFolderFile reads them. Places are in the file with its line endings made "\n".
 */
export function layoutOf(file: string, folder: FolderShape, titleAtTop: boolean) {
  const { text } = splitTop(file)
  const textAt = file.length - text.length
  const heading = folder.title?.heading && !titleAtTop ? headingOf(text) : undefined
  // Lines of HTML before the heading, such as an anchor, stay with the words, before them.
  const before = heading?.before ?? ''
  const body = heading ? text.slice(heading.restAt) : text
  const bodyAt = heading ? textAt + heading.restAt : textAt
  const lead = /^(?:[ \t]*\n)*/.exec(body)![0]
  const words = body.slice(lead.length).trimEnd()
  const at = bodyAt + lead.length
  return {
    textAt,
    heading: heading && { title: heading.title, words: heading.words.map(each => textAt + each) as [number, number] },
    before,
    beforeAt: (heading?.beforeAt.map(each => textAt + each) ?? [textAt, textAt]) as [number, number],
    /** What the text field holds, as it is written. */
    words: before ? (words ? `${before}\n\n${words}` : before) : words,
    at: [at, at + words.length] as [number, number],
  }
}

const lineAt = (text: string, offset: number) => text.slice(0, offset).split('\n').length

/** A heading as a link names it, as GitHub and most tools make it: small letters, dashes for spaces, no marks. */
export const headingKey = (heading: string) =>
  heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-')

/**
 * [[Name]], [[Name|words]] and [[Name#Heading]] as links to the entries they name, when those come in too. One to
 * anything else, and one inside code, stays as it was written.
 */
export function wikiLinksIn(text: string, known: Pick<Known, 'get'>) {
  return outsideCode(text, part =>
    part.replace(/(!?)\[\[([^[\]|#\n]+)(#[^[\]|\n]+)?(?:\|([^[\]\n]+))?\]\]/g, (all, shows, name, heading, words) => {
      const id = known.get(name.trim()) ?? known.get(`${name.trim()}.md`)
      if (shows || !id) return all
      const at = heading ? `#${headingKey(heading.slice(1))}` : ''
      const said = (words ?? `${name.trim()}${heading ?? ''}`).replace(/([[\]\\])/g, '\\$1')
      return `[${said}](entry:${id}${at})`
    }),
  )
}

/** Whether a text links as notes apps do, with [[Name]] outside its code. */
export function hasWikiLinks(text: string) {
  let found = false
  outsideCode(text, part => {
    found ||= /\[\[[^[\]\n]+\]\]/.test(part)
    return part
  })
  return found
}

/** Changes a text only outside its code, in blocks or in a line. */
function outsideCode(text: string, change: (part: string) => string) {
  const lines = text.split(/(?<=\n)/)
  const ends = (line: string) => /^(?:```|~~~)[ \t]*\n?$/.test(line)
  // A block that never ends isn't one.
  const last = lines.findLastIndex(ends)
  let out = ''
  let words = ''
  let isCode = false
  const say = () => {
    out += words
      .split(/(`[^`\n]+`)/)
      .map((part, i) => (i % 2 ? part : change(part)))
      .join('')
    words = ''
  }
  for (const [i, line] of lines.entries())
    if (isCode) {
      out += line
      isCode = !ends(line)
    } else if (i < last && /^(?:```|~~~)/.test(line)) {
      say()
      out += line
      isCode = true
    } else words += line
  say()
  return out
}

/** The names at the top that a folder's fields come from, each with the key of its field, and those left out. */
const namesIn = once((folder: FolderShape) => {
  const keys = new Map(Object.entries(folder.names).map(([key, name]) => [name, key]))
  return { keys, alike: Map.groupBy(keys.keys(), plain), left: new Set(folder.left) }
})
const byKeyIn = once((fields: Field[]) => new Map(fields.flatMap(each => (each.hidden ? [] : [[each.key, each]]))))

/** Reads one file of a folder into parts, as readEntry does for the app's own. */
export function readFolderFile(
  given: string,
  part: { folder: FolderShape; fields: Field[] },
  where: Where,
  known: Pick<Known, 'get'> = knownFrom(),
): FileParts {
  const parts: FileParts = { said: {}, fields: new Map(), unknown: [], problems: [] }
  if (new TextEncoder().encode(given).length > mostInFile)
    return { ...parts, problems: [{ code: 'too_large', most: 1, message: 'A file can be up to 1 MB.' }] }
  const file = given.replace(/\r\n?/g, '\n')
  const { top, problems, text } = topOf(file)
  if (problems.length) return { ...parts, problems }
  const { folder } = part
  const fields = byKeyIn(part.fields)
  const byKey = (key: string | undefined) => (key === undefined ? undefined : fields.get(key))
  const { keys, alike, left } = namesIn(folder)
  const names = new Set(top.is === 'names' ? top.pairs.map(each => each.name) : [])
  /** One written with other capitals than in most files is the same name, unless the file has both or it was left out. */
  const alikeTo = (name: string) =>
    left.has(name) ? undefined : byKey(keys.get(alike.get(plain(name))?.find(each => !names.has(each)) ?? ''))
  const value = (text: string, line: number): Node => ({ is: 'value', line, value: text, written: text, quoted: true })
  const nested: Pair[] = []
  for (const pair of top.is === 'names' ? top.pairs : []) {
    const field = byKey(keys.get(pair.name)) ?? alikeTo(pair.name)
    if (field && !parts.fields.has(field.id))
      parts.fields.set(field.id, field.kind === 'link' ? unwiki(pair.node) : pair.node)
    // What holds names of its own can't be one field, so it stays in the file as it is.
    else if (!left.has(pair.name)) (isNested(pair.node) ? nested : parts.unknown).push(pair)
  }
  if (nested.length) parts.nested = nested.map(each => each.name)
  if (where.language) parts.said.language = { text: where.language, line: 1 }
  const start = lineAt(file, file.length - text.length)
  let body = text
  let bodyLine = start
  const title = byKey(folder.title?.field)
  const layout = layoutOf(file, folder, !title || parts.fields.has(title.id))
  if (title && !parts.fields.has(title.id)) {
    const heading = folder.title!.heading ? headingOf(text) : undefined
    if (heading) {
      parts.fields.set(title.id, value(heading.title, start + heading.line - 1))
      body = heading.before ? `${heading.before}\n\n${heading.rest}` : heading.rest
      if (!heading.before) bodyLine = start + heading.restLine - 1
    } else parts.fields.set(title.id, value(where.named, 1))
  }
  const date = byKey(folder.date)
  if (date && where.day && !parts.fields.has(date.id)) parts.fields.set(date.id, value(where.day, 1))
  const inFolder = byKey(folder.folder)
  if (inFolder && where.folder) parts.fields.set(inFolder.id, value(where.folder, 1))
  const below = byKey(folder.text)
  const lead = /^(?:[ \t]*\n)*/.exec(body)![0]
  const { words } = layout
  if (words && below) {
    const linked = folder.wiki ? wikiLinksIn(words, known) : words
    parts.fields.set(below.id, value(linked, bodyLine + lineAt(body, lead.length) - 1))
  }
  return parts
}

/** A link at the top written as [[Name]], as notes apps write one, as the name it leads to. */
export function unwiki(node: Node): Node {
  if (node.is === 'list') return { ...node, items: node.items.map(unwiki) }
  const name =
    node.is === 'value' ? /^\[\[([^[\]|#\n]+)(?:#[^[\]|\n]*)?(?:\|[^[\]\n]*)?\]\]$/.exec(node.written)?.[1] : undefined
  return name && node.is === 'value' ? { ...node, value: name.trim(), written: name.trim() } : node
}

/** A value with names inside it, such as Hugo's "menu", which can't be one field. */
export const isNested = (node: Node): boolean =>
  node.is === 'names' ? node.pairs.length > 0 : node.is === 'list' && node.items.some(each => each.is !== 'value')
