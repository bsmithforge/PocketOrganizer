// Reads the fields at the top of a file as YAML 1.2, refusing what could blow up or run anything, and writes them.

import { type Document, isAlias, isMap, isScalar, isSeq, LineCounter, type Node as Parsed, parseDocument } from 'yaml'
import type { Problem } from '../../shared/errors.ts'

/** What a file holds at its top, each part with the line it is on, so that a mistake can name it. */
export type Node =
  | { is: 'value'; line: number; value: string | number | boolean | null; written: string; quoted: boolean }
  | { is: 'list'; line: number; items: Node[] }
  | { is: 'names'; line: number; pairs: Pair[] }
export interface Pair {
  name: string
  line: number
  node: Node
}

/** The most a file can be, in bytes. */
export const mostInFile = 1024 * 1024
const deepest = 20

// Names that could change how every object behaves.
const unsafe = new Set(['__proto__', 'constructor', 'prototype'])
// The tags of YAML 1.2 itself. Any other could mean something to another program.
const ownTags = new Set(['str', 'int', 'float', 'bool', 'null', 'map', 'seq'].map(each => `tag:yaml.org,2002:${each}`))

/** The most names a file can have at its top, which is far more than a type can have fields. */
export const mostNames = 1000
const mostMistakes = 20

/** The first mistakes of a file, and how many more there are, so that a small file never gets a huge answer. */
export const few = (problems: Problem[]): Problem[] =>
  problems.length <= mostMistakes + 1
    ? problems
    : [
        ...problems.slice(0, mostMistakes),
        { code: 'invalid_value', message: `There are ${problems.length - mostMistakes} more mistakes after these.` },
      ]

/** What is wrong with a top that has more names than anyone would write. */
export const tooMany = (top: Node | undefined): Problem[] =>
  top?.is === 'names' && top.pairs.length > mostNames
    ? [
        {
          code: 'invalid_value',
          line: top.line,
          message: `A file can have up to ${mostNames} names at its top, and this one has ${top.pairs.length}.`,
        },
      ]
    : []

/** The most parts a top can have, by the commas and lines that part them: a small file could hold half a million. */
const mostParts = 100_000

/** What is wrong with a top that would take seconds and hundreds of megabytes to read. */
export function tooLarge(text: string, line: number): Problem[] {
  let parts = 0
  for (let i = 0; i < text.length; i++) if (text[i] === ',' || text[i] === '\n') parts++
  return parts <= mostParts
    ? []
    : [{ code: 'invalid_value', line, message: `The top of a file can have up to ${mostParts} values and lines.` }]
}

/** How many names and values a top holds, however deep, since a small zip can hold millions of them. */
export const sizeOf = (node: Node): number =>
  node.is === 'value'
    ? 1
    : node.is === 'list'
      ? node.items.reduce((sum, each) => sum + sizeOf(each), 1)
      : node.pairs.reduce((sum, each) => sum + sizeOf(each.node), 1)

/** Where each name is that stands beside another of the same. */
function repeatedIn(node: Parsed | null): number[] {
  if (isSeq(node)) return node.items.flatMap(each => repeatedIn(each as Parsed | null))
  if (!isMap(node)) return []
  const names = new Set<unknown>()
  return node.items.flatMap(({ key, value }) => {
    const inside = repeatedIn(value as Parsed | null)
    if (!isScalar(key)) return inside
    const isThere = names.has(key.value)
    names.add(key.value)
    return isThere ? [key.range?.[0] ?? 0, ...inside] : inside
  })
}

/** The rest of a line, as far as anything here looks. */
const lineFrom = (text: string, at: number) => text.slice(at, at + 200).split('\n')[0]!

/** What notes apps' templates hold until one is used, which YAML reads as names in braces. */
const isPlaceholder = (text: string) =>
  `"${text}" is a placeholder that a template fills in, not a value. Put quotes around it to keep it as text.`

/** Reads YAML 1.2, with its first mistakes, each with its line. Gives nothing at all if there is one. */
export function readTop(text: string, firstLine = 1): { top?: Node; problems: Problem[] } {
  const large = tooLarge(text, firstLine)
  if (large.length) return { problems: large }
  const read = readAll(text, firstLine)
  return { ...read, problems: few(read.problems) }
}

function readAll(text: string, firstLine: number): { top?: Node; problems: Problem[] } {
  const problems: Problem[] = []
  const lines = new LineCounter()
  const lineAt = (offset = 0) => lines.linePos(offset).line + firstLine - 1
  const wrong = (offset: number | undefined, message: string, field?: string) =>
    problems.push({ code: 'invalid_value', line: lineAt(offset), ...(field ? { field } : {}), message })
  let doc: Document.Parsed
  let twice: number[]
  try {
    doc = parseDocument(text, {
      version: '1.2',
      schema: 'core',
      // Looked for below, since the library compares each name with every one before it.
      uniqueKeys: false,
      prettyErrors: false,
      keepSourceTokens: true,
      lineCounter: lines,
    })
    twice = repeatedIn(doc.contents as Parsed | null)
  } catch {
    // Such as something nested so deep that reading it runs out of room.
    return { problems: [{ code: 'invalid_value', line: firstLine, message: "This can't be read as YAML." }] }
  }
  const found = doc.errors.map(error => ({
    at: error.pos[0],
    said:
      error.code === 'MULTIPLE_DOCS'
        ? 'Only one set of fields can be at the top.'
        : error.code === 'TAB_AS_INDENT'
          ? 'Lines start with spaces here, not tabs.'
          : `This isn't YAML: ${error.message.split('\n')[0]!.replace(/\.?$/, '.')}`,
  }))
  for (const at of twice) found.push({ at, said: 'This name is there twice.' })
  // The braces of a placeholder can make the rest of the file unreadable too, so after one, only others like it count.
  const told = new Set<number>()
  for (const { at, said } of found.sort((a, b) => a.at - b.at)) {
    const { line } = lines.linePos(at)
    if (told.has(line)) continue
    const [, left] = /^(?:.*?[:-]\s+|\s*)(\{\{.*?)\s*$/.exec(lineFrom(text, lines.lineStarts[line - 1]!)) ?? []
    if (left) told.add(line)
    else if (told.size) continue
    wrong(at, left ? isPlaceholder(left) : said)
  }
  if (doc.directives?.docStart || doc.directives?.yaml.explicit)
    wrong(0, 'Lines such as "%YAML" or "---" have no place inside the fields.')
  if (problems.length) return { problems }

  const read = (node: Parsed | null, depth: number, field: string): Node | undefined => {
    const at = node?.range?.[0]
    if (depth > deepest) return void wrong(at, 'This goes too many levels deep.', field)
    if (node === null) return { is: 'value', line: lineAt(at), value: null, written: '', quoted: false }
    if (isAlias(node)) return void wrong(at, 'Each value is written out where it is used. "*" names another.', field)
    if (node.anchor) return void wrong(at, 'Each value is written out where it is used. "&" names one.', field)
    if (node.tag && !ownTags.has(node.tag))
      return void wrong(at, `"${node.tag}" means nothing here. Write the value without it.`, field)
    if (isScalar(node)) {
      const value = node.value
      if (value !== null && !['string', 'number', 'boolean'].includes(typeof value))
        return void wrong(at, 'This value means nothing here.', field)
      const quoted = node.type !== 'PLAIN'
      const written = !quoted && node.source !== undefined ? String(node.source) : String(value ?? '')
      return { is: 'value', line: lineAt(at), value: value as string | number | boolean | null, written, quoted }
    }
    if (isSeq(node)) {
      const items = node.items.map((each, i) => read(each as Parsed | null, depth + 1, `${field}.${i}`))
      return items.every(Boolean) ? { is: 'list', line: lineAt(at), items: items as Node[] } : undefined
    }
    if (isMap(node)) {
      const [left] = /^\{\{.*?\}\}/.exec(lineFrom(text, at ?? 0)) ?? []
      if (left) return void wrong(at, isPlaceholder(left), field)
      const pairs: Pair[] = []
      let fine = true
      for (const { key, value } of node.items) {
        const where = (key as Parsed | null)?.range?.[0] ?? at
        const isWord =
          isScalar(key) && !key.tag && typeof key.value !== 'object' && !String(key.type).startsWith('BLOCK')
        const name = !isWord ? '' : key.type === 'PLAIN' ? String(key.source ?? key.value) : String(key.value)
        if (!name) {
          wrong(where, 'A name is a word or a few, followed by ":".', field)
          fine = false
        } else if (name === '<<') {
          wrong(where, 'Each value is written out where it is used. "<<" brings in others.', field)
          fine = false
        } else if (unsafe.has(name)) {
          wrong(where, `"${name}" can't be a name.`, field)
          fine = false
        }
        const child = read(value as Parsed | null, depth + 1, field ? `${field}.${name}` : name)
        if (!child) fine = false
        else if (fine) pairs.push({ name, line: lineAt(where), node: child })
      }
      return fine ? { is: 'names', line: lineAt(at), pairs } : undefined
    }
    return void wrong(at, 'This value means nothing here.', field)
  }
  const top = read(doc.contents as Parsed | null, 0, '')
  if (problems.length || !top) return { problems }
  if (top.is === 'value' && top.value === null) return { top: { is: 'names', line: firstLine, pairs: [] }, problems }
  if (top.is !== 'names')
    return { problems: [{ code: 'invalid_value', line: top.line, message: 'The top holds names, each with a value.' }] }
  return { top, problems }
}

/** A value as plain data, to compare one with another. Names are in pairs, so no name means more than it says. */
export function plainOf(node: Node | undefined): unknown {
  if (!node) return undefined
  if (node.is === 'value') return node.value
  if (node.is === 'list') return node.items.map(plainOf)
  return node.pairs.map(each => [each.name, plainOf(each.node)])
}

/** What a value says, to compare two copies of a file without reading either. */
export const rawOf = (node: Node | undefined) => JSON.stringify(plainOf(node) ?? null)

export const find = (node: Node | undefined, name: string) =>
  node?.is === 'names' ? node.pairs.find(each => each.name === name) : undefined

// ---------------------------------------------------------------- writing

/** What is written: words, numbers, yes or no, lists, and names with their values in order. */
export type Out = string | number | boolean | Out[] | Names
export interface Names {
  pairs: [string, Out][]
}
export const names = (pairs: [string, Out | undefined][]): Names => ({
  pairs: pairs.filter((each): each is [string, Out] => each[1] !== undefined),
})
const isNames = (out: Out): out is Names => typeof out === 'object' && !Array.isArray(out)
const isOneLine = (out: Out) => !isNames(out) && !Array.isArray(out) && !String(out).includes('\n')

// The values that YAML 1.2 reads as something other than words.
const typed = [
  /^(?:~|null|Null|NULL|true|True|TRUE|false|False|FALSE)$/,
  /^[-+]?[0-9]+$/,
  /^0o[0-7]+$/,
  /^0x[0-9a-fA-F]+$/,
  /^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)(?:[eE][-+]?[0-9]+)?$/,
  /^[-+]?\.(?:inf|Inf|INF)$/,
  /^\.(?:nan|NaN|NAN)$/,
]
const unprintable =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: these are the ones that can't be written as they are
  /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029\ufeff\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/
const indicator = /^[-?:,[\]{}#&*!|>'"%@`]|: |\s#|:$|^\s|\s$|\t|\r|\n/

/** Words as they are where nothing in them means something else, and in quotes otherwise. */
function word(text: string, inFlow: boolean) {
  const plain =
    text !== '' &&
    !indicator.test(text) &&
    !unprintable.test(text) &&
    !typed.some(each => each.test(text)) &&
    !(inFlow && /[,[\]{}]/.test(text))
  return plain ? text : quote(text)
}

const escapes: Record<string, string> = { '"': '\\"', '\\': '\\\\', '\n': '\\n', '\t': '\\t', '\r': '\\r' }
export const quote = (text: string) =>
  `"${text.replace(new RegExp(`["\\\\\\n\\t\\r]|${unprintable.source}`, 'g'), each => escapes[each] ?? `\\u${each.charCodeAt(0).toString(16).padStart(4, '0')}`)}"`

export const scalar = (out: Out, inFlow = false) =>
  typeof out === 'string' ? word(out, inFlow) : typeof out === 'number' ? String(out) : String(out)

const flowList = (items: Out[]) => `[${items.map(each => scalar(each, true)).join(', ')}]`
function flowNames(out: Names) {
  if (!out.pairs.every(([, value]) => isOneLine(value) || (Array.isArray(value) && value.every(isOneLine))))
    return undefined
  const each = out.pairs.map(
    ([name, value]) => `${word(name, true)}: ${Array.isArray(value) ? flowList(value) : scalar(value, true)}`,
  )
  return `{ ${each.join(', ')} }`
}

const pad = (spaces: number) => ' '.repeat(spaces)
const widest = 120

/** Text over several lines, below its name, as it is. Text that this can't hold exactly is in quotes instead. */
function block(text: string, indent: number): string[] | undefined {
  if (unprintable.test(text) || /\r/.test(text) || /^\s*\n|^ |\n$/.test(text)) return undefined
  return text.split('\n').map(line => (line ? pad(indent) + line : ''))
}

export function pairLines(name: string, value: Out, indent: number): string[] {
  const start = `${pad(indent)}${word(name, false)}:`
  // Only a language with nothing yet is empty at the top. It is left open, ready for what is written in it.
  if (isNames(value))
    return value.pairs.length
      ? [start, ...value.pairs.flatMap(([each, inside]) => pairLines(each, inside, indent + 2))]
      : [indent ? `${start} {}` : start]
  if (Array.isArray(value)) {
    if (value.every(isOneLine)) return [`${start} ${flowList(value)}`]
    return [start, ...value.flatMap(item => itemLines(item, indent + 2))]
  }
  const lines = typeof value === 'string' && value.includes('\n') ? block(value, indent + 2) : undefined
  return lines ? [`${start} |-`, ...lines] : [`${start} ${scalar(value)}`]
}

function itemLines(item: Out, indent: number): string[] {
  const start = `${pad(indent)}- `
  if (isNames(item)) {
    const flow = flowNames(item)
    if (flow && start.length + flow.length <= widest) return [start + flow]
    if (!item.pairs.length) return [`${start}{}`]
    const [[name, value], ...rest] = item.pairs as [[string, Out], ...[string, Out][]]
    const [first, ...after] = pairLines(name, value, indent + 2)
    return [
      start + first!.trimStart(),
      ...after,
      ...rest.flatMap(([each, inside]) => pairLines(each, inside, indent + 2)),
    ]
  }
  if (Array.isArray(item)) return [start + flowList(item)]
  const lines = typeof item === 'string' && item.includes('\n') ? block(item, indent + 2) : undefined
  return lines ? [`${start}|-`, ...lines] : [start + scalar(item)]
}

/**
 * The top of a file. It is read back at once, so that nothing could ever be written that reads otherwise. That goes
 * for one too long to bring in as well, since everything can be taken out.
 */
export function writeTop(top: Names): string {
  const text = top.pairs.flatMap(([name, value]) => pairLines(name, value, 0)).join('\n')
  const read = readAll(text, 1)
  const out = (value: Out): unknown =>
    isNames(value)
      ? value.pairs.map(([name, inside]) => [name, out(inside)])
      : Array.isArray(value)
        ? value.map(out)
        : value
  const outTop = top.pairs.map(([name, value]) => [name, isNames(value) && !value.pairs.length ? null : out(value)])
  if (read.problems.length || JSON.stringify(plainOf(read.top)) !== JSON.stringify(outTop))
    throw new Error(`The fields would be read back differently: ${read.problems.map(each => each.message).join(' ')}`)
  return text ? `${text}\n` : ''
}
