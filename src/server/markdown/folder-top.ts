// Changes values at the top of a file of a folder someone brought, in YAML or TOML, the way the file writes them. Only
// the lines of a value that changed are written again, and in a list only the items that changed. Everything else,
// such as comments, quotes and names the app doesn't know, stays as it was.

import { isScalar, isSeq, type Node as Parsed, type Pair as ParsedPair, parseDocument, type Scalar } from 'yaml'
import { readToml } from './toml.ts'
import { find, type Node, type Out, type Pair, pairLines, quote, readTop, scalar } from './yaml.ts'

/** A value at the top to change, or to take out, and whether what is read back is right. */
export interface TopChange {
  name: string
  out: Out | undefined
  /** Whether the value reads back as it should. By default, when it says what `out` says. */
  reads?: (node: Node) => boolean
  /** How a word is written in the way the file wrote what was there, such as a time with its offset. */
  like?: (written: string) => string | undefined
  /** How another file of the folder writes a value of this name, for one that is new here. */
  example?: string
}

type Edit = { from: number; to: number; text: string }

/** The inside of a top with these values changed. One that can't be changed in its place is written again whole. */
export function changeTop(inside: string, format: 'yaml' | 'toml', changes: TopChange[]): string {
  const change = format === 'yaml' ? changeYaml : changeToml
  const readOf = (text: string) => (format === 'yaml' ? readTop(text) : readToml(text))
  // Every other value has to read back as it did, so that a change never takes part of another with it.
  const names = new Set(changes.map(each => each.name))
  const others = ({ top }: ReturnType<typeof readOf>) =>
    JSON.stringify(top?.is === 'names' ? top.pairs.filter(each => !names.has(each.name)).map(fully) : [])
  const before = others(readOf(inside))
  const whole = new Set<string>()
  for (let tries = 0; tries < 2; tries++) {
    const changed = change(inside, changes, whole)
    const read = readOf(changed)
    const wrong =
      read.problems.length || others(read) !== before
        ? changes
        : changes.filter(each => {
            const node = find(read.top, each.name)?.node
            if (each.out === undefined) return node !== undefined
            return !node || !(each.reads ?? sameAs(each.out))(node)
          })
    if (!wrong.length) return changed
    for (const each of wrong) whole.add(each.name)
  }
  throw new Error(`The top would be read back differently: ${changes.map(each => each.name).join(', ')}`)
}

/** All that a name says, with what is inside it. */
const fully = ({ name, node }: Pair): unknown => [name, everything(node)]
const everything = (node: Node): unknown =>
  node.is === 'value' ? node.value : node.is === 'list' ? node.items.map(everything) : node.pairs.map(fully)

/** Whether a value says what was meant to be written. */
const sameAs = (out: Out) => (node: Node) => JSON.stringify(plainOf(node)) === JSON.stringify(plainOut(out))
const plainOf = (node: Node): unknown =>
  node.is === 'value' ? node.value : node.is === 'list' ? node.items.map(plainOf) : undefined
const plainOut = (out: Out): unknown => (Array.isArray(out) ? out.map(plainOut) : out)

const isWord = (out: Out): out is string | number | boolean => typeof out !== 'object'

function apply(text: string, edits: Edit[], added: string) {
  let out = text
  for (const each of [...edits].sort((a, b) => b.from - a.from))
    out = out.slice(0, each.from) + each.text + out.slice(each.to)
  if (!added) return out
  return out && !out.endsWith('\n') ? `${out}\n${added}` : out + added
}

/** The items of a list to keep, by where each new one was before, when the two say the same. */
function kept(before: unknown[], after: Out[]) {
  const said = after.map(each => JSON.stringify(plainOut(each)))
  const had = before.map(each => JSON.stringify(each))
  const used = new Set<number>()
  return said.map(each => {
    const at = had.findIndex((one, i) => one === each && !used.has(i))
    if (at >= 0) used.add(at)
    return at
  })
}

// ---------------------------------------------------------------- YAML

const lineStart = (text: string, at: number) => text.lastIndexOf('\n', at - 1) + 1
const lineEnd = (text: string, at: number) => {
  if (at > 0 && text[at - 1] === '\n') return at
  const end = text.indexOf('\n', at)
  return end < 0 ? text.length : end + 1
}

function changeYaml(inside: string, changes: TopChange[], whole: Set<string>) {
  const doc = parseDocument(inside, { version: '1.2', keepSourceTokens: true })
  const pairs = ((doc.contents as { items?: ParsedPair<Parsed, Parsed | null>[] } | null)?.items ?? []).filter(each =>
    isScalar(each.key),
  )
  const edits: Edit[] = []
  let added = ''
  for (const each of changes) {
    const pair = pairs.find(one => String((one.key as Scalar).value) === each.name)
    if (!pair) {
      if (each.out === undefined) continue
      const time = isWord(each.out) && each.example !== undefined ? each.like?.(each.example) : undefined
      added += `${pairLines(each.name, time ?? each.out, 0).join('\n')}\n`
      continue
    }
    const key = pair.key as Scalar
    const start = lineStart(inside, key.range![0])
    const value = pair.value
    const end = lineEnd(inside, value?.range?.[2] ?? key.range![2])
    if (each.out === undefined) {
      edits.push({ from: start, to: end, text: '' })
      continue
    }
    const out = each.out
    const indent = key.range![0] - start
    const named = inside.slice(key.range![0], key.range![1])
    const again = () => {
      const [first, ...rest] = pairLines('_', out, indent)
      const text = [first!.replace(/^(\s*)_:/, `$1${named}:`), ...rest].join('\n')
      edits.push({ from: start, to: end, text: `${text}\n` })
    }
    if (whole.has(each.name) || !value?.range) again()
    else if (isScalar(value) && isWord(out)) {
      const text = yamlWord(out, value, each.like)
      if (text === undefined) again()
      else edits.push({ from: value.range[0], to: value.range[1], text })
    } else if (isSeq(value) && Array.isArray(out) && out.every(isWord) && out.length && value.items.every(isScalar)) {
      const items = value.items as Scalar[]
      const keep = kept(
        items.map(one => one.value),
        out,
      )
      const like = items[0]
      const write = (one: string | number | boolean, i: number) =>
        keep[i]! >= 0
          ? inside.slice(items[keep[i]!]!.range![0], items[keep[i]!]!.range![1])
          : (yamlWord(one, like, each.like, value.flow) ?? scalar(one, value.flow))
      if (value.flow) {
        const open = items.length ? inside.slice(value.range[0], items[0]!.range![0]) : '['
        const close = items.length ? inside.slice(items.at(-1)!.range![1], value.range[1]) : ']'
        const between = items.length > 1 ? inside.slice(items[0]!.range![1], items[1]!.range![0]) : ', '
        edits.push({ from: value.range[0], to: value.range[1], text: open + out.map(write).join(between) + close })
      } else {
        const lines = items.map(one => [lineStart(inside, one.range![0]), lineEnd(inside, one.range![1])])
        // A new item starts as the first does, such as "  - ".
        const dash = inside.slice(lines[0]![0], items[0]!.range![0])
        const parts = out.map((one, i) =>
          keep[i]! >= 0 ? inside.slice(...lines[keep[i]!]!) : `${dash}${write(one, i)}\n`,
        )
        // Comments and blank lines between items stay where they were, and any left over follow the last item.
        const gaps = lines.slice(1).map((line, k) => inside.slice(lines[k]![1], line[0]))
        const text =
          parts.map((part, i) => part + (i < parts.length - 1 ? (gaps[i] ?? '') : '')).join('') +
          gaps.slice(parts.length - 1).join('')
        edits.push({ from: lines[0]![0]!, to: lines.at(-1)![1]!, text })
      }
    } else again()
  }
  return apply(inside, edits, added)
}

/** A word as YAML writes it in the way another was written: bare, in double or single quotes. */
function yamlWord(out: string | number | boolean, was: Scalar | undefined, as?: TopChange['like'], inFlow = false) {
  const time =
    typeof out === 'string' && was?.type === 'PLAIN' ? as?.(String(was.source ?? was.value ?? '')) : undefined
  const text = time ?? out
  if (typeof text !== 'string' || /[\n\r]/.test(text)) return scalar(text, inFlow)
  if (time !== undefined) return time
  switch (was?.type) {
    case 'QUOTE_DOUBLE':
      return quote(text)
    case 'QUOTE_SINGLE':
      return /[\p{Cc}]/u.test(text) ? quote(text) : `'${text.replaceAll("'", "''")}'`
    case 'BLOCK_LITERAL':
    case 'BLOCK_FOLDED':
      return undefined
    default:
      return scalar(text, inFlow)
  }
}

// ---------------------------------------------------------------- TOML

/** Where each name at the top of TOML is, before its first table, with where its value starts and ends. */
function tomlPairs(inside: string) {
  const found: { name: string; start: number; value: number; end: number }[] = []
  let at = 0
  while (at < inside.length) {
    const end = inside.includes('\n', at) ? inside.indexOf('\n', at) + 1 : inside.length
    const line = inside.slice(at, end)
    if (/^\s*\[/.test(line)) break
    const pair = /^\s*("(?:[^"\\]|\\.)*"|'[^']*'|[A-Za-z0-9_-]+)\s*=\s*/.exec(line)
    if (pair) {
      const name = pair[1]!.startsWith('"') ? JSON.parse(pair[1]!) : pair[1]!.replace(/^'|'$/g, '')
      const value = at + pair[0].length
      const stop = tomlValueEnd(inside, value)
      found.push({ name, start: at, value, end: stop })
      at = lineEnd(inside, stop)
    } else at = end
  }
  return { found, tables: at }
}

/** Where words in quotes that start here end, or nothing when none start here. */
function pastWords(text: string, at: number): number | undefined {
  const long = text.startsWith('"""', at) ? '"""' : text.startsWith("'''", at) ? "'''" : undefined
  if (long) {
    // Only words in double quotes have escapes, such as \" or \\. Up to two more quotes at the end are words too.
    let i = at + 3
    while (i < text.length && !text.startsWith(long, i)) i += long === '"""' && text[i] === '\\' ? 2 : 1
    if (i >= text.length) return text.length
    i += 3
    for (let more = 0; more < 2 && text[i] === long[0]; more++) i++
    return i
  }
  if (text[at] === "'") {
    const close = text.indexOf("'", at + 1)
    return close < 0 ? text.length : close + 1
  }
  if (text[at] !== '"') return undefined
  let i = at + 1
  while (i < text.length && text[i] !== '"' && text[i] !== '\n') i += text[i] === '\\' ? 2 : 1
  return i + 1
}

/** Where a TOML value that starts here ends: a list or a table can go on over several lines. */
function tomlValueEnd(text: string, at: number, inList = false) {
  let depth = 0
  let i = at
  while (i < text.length) {
    const past = pastWords(text, i)
    if (past !== undefined) {
      i = past
      continue
    }
    const letter = text[i]!
    if (letter === '[' || letter === '{') depth++
    else if (letter === ']' || letter === '}') {
      if (depth === 0) break
      depth--
    } else if (depth === 0 && (letter === '#' || letter === '\n' || (inList && letter === ','))) break
    else if (letter === '#') {
      const line = text.indexOf('\n', i)
      i = line < 0 ? text.length : line
      continue
    }
    i++
  }
  let end = i
  while (end > at && /\s/.test(text[end - 1]!)) end--
  return end
}

const tomlEscapes: Record<string, string> = { '"': '\\"', '\\': '\\\\', '\n': '\\n', '\t': '\\t', '\r': '\\r' }

/** A word as TOML writes it in the way another was written: in double or single quotes, or bare for a time. */
function tomlWord(out: string | number | boolean, written: string | undefined, as?: TopChange['like']) {
  if (typeof out !== 'string') return String(out)
  const bare = written !== undefined && !/^["']/.test(written) ? written : undefined
  const time = bare !== undefined ? as?.(bare) : undefined
  if (time !== undefined) return time
  if (written?.startsWith("'") && !written.startsWith("'''") && !/['\n\r\p{Cc}]/u.test(out)) return `'${out}'`
  // biome-ignore lint/suspicious/noControlCharactersInRegex: these are the ones TOML writes as codes
  return `"${out.replace(/["\\\n\t\r]|[\u0000-\u001f\u007f]/g, each => tomlEscapes[each] ?? `\\u${each.charCodeAt(0).toString(16).padStart(4, '0')}`)}"`
}

/** The items of a TOML list as they are written, each with where it is. The list starts at `from`. */
function tomlItems(text: string, from: number) {
  const items: [number, number][] = []
  let i = from + 1
  while (i < text.length) {
    while (i < text.length && /[\s,]/.test(text[i]!)) i++
    if (text[i] === '#') {
      const line = text.indexOf('\n', i)
      i = line < 0 ? text.length : line
      continue
    }
    if (i >= text.length || text[i] === ']') break
    const end = tomlValueEnd(text, i, true)
    items.push([i, end])
    i = Math.max(end, i + 1)
  }
  return items
}

function changeToml(inside: string, changes: TopChange[], whole: Set<string>) {
  const { found, tables } = tomlPairs(inside)
  const read = readToml(inside).top
  const edits: Edit[] = []
  let added = ''
  const list = (out: Out[], as?: TopChange['like'], like?: string) =>
    `[${out.map(each => (isWord(each) ? tomlWord(each, like, as) : '""')).join(', ')}]`
  for (const each of changes) {
    const pair = found.find(one => one.name === each.name)
    const named = /^[A-Za-z0-9_-]+$/.test(each.name) ? each.name : JSON.stringify(each.name)
    const fresh = (out: Out) =>
      Array.isArray(out)
        ? list(out, each.like, each.example)
        : isWord(out)
          ? tomlWord(out, each.example, each.like)
          : '""'
    if (!pair) {
      if (each.out !== undefined) {
        const line = `${named} = ${fresh(each.out)}\n`
        if (tables < inside.length) edits.push({ from: tables, to: tables, text: line })
        else added += line
      }
      continue
    }
    if (each.out === undefined) {
      edits.push({ from: pair.start, to: lineEnd(inside, pair.end), text: '' })
      continue
    }
    const out = each.out
    const written = inside.slice(pair.value, pair.end)
    const node = find(read, each.name)?.node
    let text: string
    if (whole.has(each.name)) text = fresh(out)
    else if (isWord(out) && !written.startsWith('[')) text = tomlWord(out, written, each.like)
    else if (Array.isArray(out) && out.every(isWord) && written.startsWith('[') && node?.is === 'list') {
      const items = tomlItems(inside, pair.value)
      const keep = items.length === node.items.length ? kept(node.items.map(plainOf), out) : out.map(() => -1)
      const like = items[0] ? inside.slice(...items[0]) : undefined
      const between = items.length > 1 ? inside.slice(items[0]![1], items[1]![0]) : ', '
      const open = items.length ? inside.slice(pair.value, items[0]![0]) : '['
      const close = items.length ? inside.slice(items.at(-1)![1], pair.end) : ']'
      text = `${open}${out.map((one, i) => (keep[i]! >= 0 ? inside.slice(...items[keep[i]!]!) : tomlWord(one as string, like, each.like))).join(between)}${close}`
    } else text = fresh(out)
    edits.push({ from: pair.value, to: pair.end, text })
  }
  return apply(inside, edits, added)
}
