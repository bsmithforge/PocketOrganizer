// Reads fields at the top of a file written in TOML, between "+++" lines, as Hugo can write them, into the same parts
// as YAML is read into. Nothing in TOML can run anything, but it can nest deep, so that is refused as YAML's is.

import { parse, TomlDate, TomlError } from 'smol-toml'
import type { Problem } from '../../shared/errors.ts'
import { type Node, type Pair, tooLarge } from './yaml.ts'

const deepest = 20
const unsafe = new Set(['__proto__', 'constructor', 'prototype'])
/** The name a line gives a value to, or starts a table with, in quotes or without. */
const nameAtStart = /^\s*(?:\[+\s*)?(?:"([^"]*)"|'([^']*)'|([\w-]+))\s*[=\].]/

/** Reads TOML, with each mistake named with its line. Gives nothing at all if there is one. */
export function readToml(text: string, firstLine = 1): { top?: Node; problems: Problem[] } {
  const wrong = (line: number, message: string, field?: string): { problems: Problem[] } => ({
    problems: [{ code: 'invalid_value', line, ...(field ? { field } : {}), message }],
  })
  const large = tooLarge(text, firstLine)
  if (large.length) return { problems: large }
  let read: Record<string, unknown>
  try {
    read = parse(text)
  } catch (error) {
    if (!(error instanceof TomlError)) return wrong(firstLine, "This can't be read as TOML.")
    const said = error.message.split('\n')[0]!.replace(/^Invalid TOML document: /, '')
    return wrong(firstLine + error.line - 1, `This isn't TOML: ${said.replace(/\.?$/, '.')}`)
  }
  // TOML says no lines, so each name gets the first line it is on, and what is inside it the line of the name.
  const lines = new Map<string, number>()
  for (const [i, line] of text.split('\n').entries()) {
    const [, inDouble, inSingle, bare] = nameAtStart.exec(line) ?? []
    const name = inDouble ?? inSingle ?? bare
    if (name !== undefined && !lines.has(name)) lines.set(name, firstLine + i)
  }
  let problem: { problems: Problem[] } | undefined
  const refuse = (line: number, message: string, field: string) => {
    problem ??= wrong(line, message, field)
    return undefined
  }
  const nodeOf = (value: unknown, line: number, depth: number, field: string): Node | undefined => {
    if (problem) return undefined
    if (depth > deepest) return refuse(line, 'This goes too many levels deep.', field)
    if (value instanceof TomlDate) {
      const written = value.toISOString().replace(/\.000(?=Z|[+-]\d\d:\d\d$|$)/, '')
      return { is: 'value', line, value: written, written, quoted: false }
    }
    if (typeof value === 'number' && !Number.isFinite(value))
      return refuse(line, 'This value means nothing here.', field)
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
      return { is: 'value', line, value, written: String(value), quoted: typeof value === 'string' }
    if (Array.isArray(value)) {
      const items = value.map((each, i) => nodeOf(each, line, depth + 1, `${field}.${i}`))
      return items.every(Boolean) ? { is: 'list', line, items: items as Node[] } : undefined
    }
    if (value && typeof value === 'object') {
      const pairs: Pair[] = []
      for (const [name, each] of Object.entries(value)) {
        if (unsafe.has(name)) return refuse(line, `"${name}" can't be a name.`, field)
        const at = depth === 0 ? (lines.get(name) ?? firstLine) : line
        const node = nodeOf(each, at, depth + 1, field ? `${field}.${name}` : name)
        if (!node) return undefined
        pairs.push({ name, line: at, node })
      }
      return { is: 'names', line, pairs }
    }
    return refuse(line, 'This value means nothing here.', field)
  }
  const top = nodeOf(read, firstLine, 0, '')
  return problem ?? (top ? { top, problems: [] } : wrong(firstLine, "This can't be read as TOML."))
}
