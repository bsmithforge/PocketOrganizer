// Opens saved Markdown in the editor and saves it back, one block at a time.
//
// Every block remembers its exact original text. A block nobody changed is written back
// as it was, and a block the editor can't reproduce is locked instead of damaged.

import type { JSONContent } from '@tiptap/core'
import type { Nodes, RootContent } from 'mdast'
import {
  blockFromEditor,
  blockToEditor,
  CannotEdit,
  type Definitions,
  type LockReason,
  type Markers,
  meaning,
  parseMarkdown,
  type Written,
  writeMarkdown,
} from './convert.ts'
import { mergeTexts } from './merge.ts'
import { textSchema } from './schema.ts'

export interface Block {
  /** The exact text, with whole lines and no blank lines around it. */
  source: string
  /** The line endings between this block and the next. */
  gap: string
  node: JSONContent
  /** Why it can't be edited. Empty when it can. */
  locked: LockReason | ''
  /** The link addresses it relies on from elsewhere in the text. */
  needs: string[]
  /** The link address it provides to others. */
  provides?: string
}

export interface OpenText {
  doc: JSONContent
  blocks: Block[]
  /** Blank lines before the first block. */
  head: string
  newline: string
}

export function openText(markdown: string): OpenText {
  const tree = parseMarkdown(markdown)
  const defs: Definitions = new Map()
  walk(tree, node => {
    // When an address is given twice, Markdown uses the first.
    if (node.type === 'definition' && !defs.has(node.identifier)) defs.set(node.identifier, node)
  })

  const spans = blockSpans(markdown, tree.children)
  const blocks = tree.children.map((node, i): Block => {
    const { start, end } = spans[i]!
    const source = markdown.slice(start, end)
    const needs: string[] = []
    walk(node, child => {
      if (child.type === 'linkReference' || child.type === 'imageReference') needs.push(child.identifier)
    })
    return {
      source,
      gap: markdown.slice(end, spans[i + 1]?.start ?? markdown.length),
      needs,
      ...(node.type === 'definition' ? { provides: node.identifier } : {}),
      ...openBlock(node, source, start, defs, i),
    }
  })

  return {
    doc: { type: 'doc', content: blocks.length ? blocks.map(block => block.node) : [{ type: 'paragraph' }] },
    blocks,
    head: markdown.slice(0, spans[0]?.start ?? markdown.length),
    newline: markdown.includes('\r\n') ? '\r\n' : '\n',
  }
}

function openBlock(node: RootContent, source: string, start: number, defs: Definitions, block: number) {
  try {
    const opened = normalize({ ...blockToEditor(node, defs) }, block)
    const written = writeBlock(opened)
    const again = parseWith(written, notesIn(node))
    const same =
      again.length === 1 && JSON.stringify(meaning(again[0]!, new Map())) === JSON.stringify(meaning(node, defs))
    if (!same) throw new CannotEdit('other')
    if (!keepsSpecialText(node, source, start, written)) throw new CannotEdit('code')
    return { node: opened, locked: '' as const }
  } catch (error) {
    if (!(error instanceof CannotEdit || error instanceof RangeError)) throw error
    const reason = error instanceof CannotEdit ? error.reason : 'other'
    return { node: normalize({ type: 'locked', attrs: { source, reason } }, block), locked: reason }
  }
}

/** The footnotes that a block refers to. */
function notesIn(node: RootContent) {
  const notes = new Set<string>()
  walk(node, child => {
    if (child.type === 'footnoteReference') notes.add(child.label ?? child.identifier)
  })
  return [...notes]
}

/** Reads a block by itself. The marker of a footnote only counts as one when there is such a footnote. */
function parseWith(markdown: string, notes: string[]) {
  const { children } = parseMarkdown([markdown, ...notes.map(each => `[^${each}]: -`)].join('\n\n'))
  return children.slice(0, children.length - notes.length)
}

/** Checks the block against the editor's rules, and fills in what the editor would. */
function normalize(json: JSONContent, block: number | null): JSONContent {
  const node = textSchema.nodeFromJSON({ ...json, attrs: { ...json.attrs, block } })
  node.check()
  return node.toJSON()
}

const writeBlock = (node: JSONContent, markers: Markers = { bullet: '-', number: '.' }, how: Written = {}) => {
  const tree = blockFromEditor(node)
  return tree ? writeMarkdown(tree, markers, how) : ''
}

/**
 * A block that changed, with what didn't change in it as it was written: the rows of a table, the items of a list, and
 * the words, lines and marks around the change. Only when that reads back as the block should, or else as the editor
 * writes it.
 */
function changedBlock(before: Block | undefined, node: JSONContent, markers: Markers, definitions: string[]) {
  const source = before?.source.replaceAll('\r\n', '\n') ?? ''
  // A heading underlined with "===" or "---" stays so, and a list numbered "1." each time goes on that way.
  const setext = node.type === 'heading' && /\n[ \t]*(?:=+|-+)[ \t]*$/.test(source)
  const numbers = new Set([...source.matchAll(/^(\d+)[.)][ \t]/gm)].map(each => each[1]))
  const counted = !(node.type === 'orderedList' && source.split(/^\d+[.)][ \t]/m).length > 2 && numbers.size === 1)
  const how = { setext, counted }
  const written = writeBlock(node, markers, how)
  if (!before || before.locked || before.node.type !== node.type) return written
  const merged = mergeTexts(
    writeBlock(before.node, markers, { ...how, aligned: false }),
    writeBlock(node, markers, { ...how, aligned: false }),
    source,
  )
  return merged !== written && readsAs(merged, written, definitions) ? merged : written
}

/** Whether a block reads as another, with the addresses that the text names apart from its links. */
function readsAs(text: string, other: string, definitions: string[]) {
  const [wanted] = parseMarkdown(other).children
  if (!wanted) return false
  const notes = notesIn(wanted)
  const read = parseMarkdown([text, ...definitions, ...notes.map(each => `[^${each}]: -`)].join('\n\n'))
  if (read.children.length !== 1 + definitions.length + notes.length) return false
  const defs: Definitions = new Map()
  walk(read, each => {
    if (each.type === 'definition' && !defs.has(each.identifier)) defs.set(each.identifier, each)
  })
  return JSON.stringify(meaning(read.children[0]!, defs)) === JSON.stringify(meaning(wanted, new Map()))
}

/** The "-" of a bulleted list or the "." of a numbered one, if the text starts with a list. */
function listMark(text = '') {
  const [, bullet, number] = /^\s*(?:([-*+])|\d+([.)]))\s/.exec(text) ?? []
  return bullet ?? number ?? ''
}

/** Keeps a list's own style when it is rewritten. */
const markersLike = (mark: string): Markers => ({
  bullet: ('-*+'.includes(mark) && mark ? mark : '-') as Markers['bullet'],
  number: mark === ')' ? ')' : '.',
})

// Codes that other tools read but Markdown sees as plain text, such as {{< video >}},
// $x_1$ or [[Page]]. Rewriting the text around one must leave it exactly as it was.
const specialText = new RegExp(
  [
    String.raw`\{\{[\s\S]*?\}\}`,
    String.raw`\{%[\s\S]*?%\}`,
    String.raw`\{[^{}\n]+\}`,
    String.raw`\$\$[\s\S]+?\$\$`,
    String.raw`\$(?!\s)[^$\n]+?(?<!\s)\$(?!\d)`,
    String.raw`!?\[\[[^\]\n]+\]\]`,
    String.raw`\[[\^!][^\]\n]+\]`,
    String.raw`\^\[[^\]\n]+\]`,
    String.raw`^\[(?:TOC|toc)\]`,
    String.raw`^[ \t]*:::.*$`,
    String.raw`==[^=\n]+==`,
    ':[a-z0-9][a-z0-9_+-]*:',
    String.raw`</?[A-Za-z][^>\n]*>`,
    String.raw`^(?:import|export)\s.+$`,
  ].join('|'),
  'gm',
)

function keepsSpecialText(node: RootContent, source: string, start: number, written: string) {
  let text = source
  const hide = (child: Nodes) => {
    const from = child.position!.start.offset! - start
    const to = child.position!.end.offset! - start
    text = text.slice(0, from) + ' '.repeat(to - from) + text.slice(to)
  }
  walk(node, child => {
    // Code is kept as it is anyway, and an image's own brackets aren't a code.
    if (['code', 'inlineCode', 'image', 'imageReference'].includes(child.type)) hide(child)
    // <https://example.com> is an ordinary link.
    // Links the reader spotted by itself have no position.
    if (child.type === 'link' && child.position && source[child.position.start.offset! - start] === '<') hide(child)
  })
  text = text.replaceAll('\r\n', '\n')
  let from = 0
  for (const match of text.matchAll(specialText)) {
    const special = match[0]
    const at = written.indexOf(special, from)
    if (at < 0) return false
    if (isWholeLine(text, match.index, special) && !isWholeLine(written, at, special)) return false
    from = at + special.length
  }
  return true
}

/** Many codes only work on a line of their own. */
const isWholeLine = (text: string, at: number, special: string) =>
  /(?:^|\n)[ \t>]*$/.test(text.slice(0, at)) && /^[ \t]*(?:\n|$)/.test(text.slice(at + special.length))

// ------------------------------------------------------------------------ save

interface Part {
  text: string
  node: JSONContent
  was: number
  kept: boolean
  gap: string
  stuck?: boolean
}

/** Turns the edited document back into Markdown, changing only the blocks that changed. */
export function saveText(original: string, doc: JSONContent): string {
  const { blocks, head, newline } = openText(original)
  const nodes = doc.content ?? []
  const provided = new Set(nodes.map(node => blocks[node.attrs?.block]?.provides).filter(name => name !== undefined))
  const definitions = blocks.flatMap(each => (each.provides && provided.has(each.provides) ? [each.source] : []))

  const parts = nodes.flatMap((json): Part[] => {
    const was: number = json.attrs?.block ?? -1
    const before = blocks[was]
    const node = normalize(json, json.attrs?.block ?? null)
    const kept =
      before !== undefined &&
      JSON.stringify(node) === JSON.stringify(before.node) &&
      (before.locked !== '' || before.needs.every(name => provided.has(name)))
    const text = kept
      ? before.source
      : node.type === 'locked'
        ? node.attrs!.source
        : changedBlock(before, node, markersLike(listMark(before?.source)), definitions).replaceAll('\n', newline)
    return text ? [{ text, node, was, kept, gap: newline + newline }] : []
  })

  // Neighbours that were neighbours before keep the space between them.
  parts.forEach((part, i) => {
    const next = parts[i + 1]
    if (part.was >= 0 && next?.was === part.was + 1) part.gap = blocks[part.was]!.gap
    // The Markdown reader misses a list that starts above 1 straight after indented code.
    else if (part.node.type === 'codeBlock' && /^(\t| {4})/.test(part.text) && /^\d+[.)]\s/.test(next?.text ?? ''))
      Object.assign(part, { text: writeBlock(part.node, markersLike('')).replaceAll('\n', newline), kept: false })
  })
  const last = parts.at(-1)
  if (last) last.gap = blocks.at(-1)?.gap ?? newline

  const start = parts[0]?.was === 0 ? head : ''
  for (let tries = 0; tries <= parts.length * 2; tries++) {
    const text = start + parts.map(part => part.text + part.gap).join('')
    const joined = firstJoined(text, start.length, parts)
    if (joined < 1) return text
    if (!separate(parts, joined, newline)) parts[joined]!.stuck = true
  }
  return start + parts.map(part => part.text + part.gap).join('')
}

/** Finds the first block that Markdown would read as part of the one before it. */
function firstJoined(text: string, at: number, parts: Part[]): number {
  const starts = new Set(blockSpans(text, parseMarkdown(text).children).map(span => span.start))
  for (const [i, part] of parts.entries()) {
    if (!part.stuck && !starts.has(at)) return i
    at += part.text.length + part.gap.length
  }
  return -1
}

/** Pulls a block away from the one before it. Returns false when nothing more can be done. */
function separate(parts: Part[], i: number, newline: string): boolean {
  const before = parts[i - 1]!
  const part = parts[i]!
  if (before.gap.split(newline).length < 3) {
    before.gap = newline + newline
    return true
  }
  // Two lists in a row need different marks. Working downwards, a mark that differs from both
  // neighbours always exists. An untouched list is left alone when the one above was edited.
  const bothLists = listMark(before.text) && listMark(part.text)
  const changeAbove =
    part.node.type === 'locked' || (bothLists && part.kept && !before.kept && !listMark(parts[i - 2]?.text))
  const change = changeAbove && before.node.type !== 'locked' ? i - 1 : i
  const each = parts[change]!
  if (each.node.type === 'locked') return false
  const taken = listMark(parts[change - 1]?.text) + listMark(parts[change + 1]?.text) + listMark(each.text)
  const free = [...'-*+'].find(mark => !taken.includes(mark))
  const text = writeBlock(each.node, {
    ...markersLike(free ?? '-'),
    number: listMark(each.text) === '.' ? ')' : '.',
  }).replaceAll('\n', newline)
  if (text === each.text) return false
  Object.assign(each, { text, kept: false })
  return true
}

// --------------------------------------------------------------------- helpers

function blockSpans(text: string, nodes: RootContent[]) {
  return nodes.map(({ position }) => {
    const from = position!.start.offset!
    const to = position!.end.offset!
    const lineEnd = text.slice(to).search(/[\r\n]/)
    return {
      start: Math.max(text.lastIndexOf('\n', from - 1), text.lastIndexOf('\r', from - 1)) + 1,
      end: lineEnd < 0 ? text.length : to + lineEnd,
    }
  })
}

function walk(node: Nodes, visit: (node: Nodes) => void) {
  visit(node)
  if ('children' in node) for (const child of node.children) walk(child, visit)
}
