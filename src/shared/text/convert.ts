// Translates between Markdown's structure (mdast) and the editor's document.

import type { JSONContent } from '@tiptap/core'
import type { Definition, List, ListItem, Nodes, PhrasingContent, RootContent, TableRow } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown, gfmToMarkdown } from 'mdast-util-gfm'
import { type Options, toMarkdown } from 'mdast-util-to-markdown'
import { gfm } from 'micromark-extension-gfm'

export type Definitions = Map<string, Definition>

/** Why something is locked. */
export type LockReason = 'html' | 'footnote' | 'address' | 'checklist' | 'list' | 'code' | 'other'

/** Thrown when the editor has no way to show something without changing it. */
export class CannotEdit extends Error {
  reason: LockReason
  constructor(reason: LockReason) {
    super(reason)
    this.reason = reason
  }
}

export const parseMarkdown = (markdown: string) =>
  fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] })

const style: Options = {
  emphasis: '*',
  strong: '*',
  rule: '-',
  fences: true,
  listItemIndent: 'one',
  extensions: [gfmToMarkdown()],
}

/** The characters that start list items, such as "-" and the "." in "1." */
export interface Markers {
  bullet: '-' | '*' | '+'
  number: '.' | ')'
}

/** How a block is written: unaligned, a table's cells have no spaces to line up its columns. */
export interface Written {
  aligned?: boolean
  /** A heading of the first two levels underlined with "===" or "---". */
  setext?: boolean
  /** Whether a numbered list counts up, rather than numbering each item as the first. */
  counted?: boolean
}

/** Writes one block. */
export const writeMarkdown = (
  node: RootContent,
  { bullet, number }: Markers,
  { aligned = true, setext, counted = true }: Written = {},
) =>
  toMarkdown(
    { type: 'root', children: [node] },
    {
      ...style,
      bullet,
      bulletOrdered: number,
      ...(setext ? { setext } : {}),
      ...(counted ? {} : { incrementListMarker: false }),
      ...(aligned ? {} : { extensions: [gfmToMarkdown({ tablePipeAlign: false })] }),
    },
  ).replace(/\n$/, '')

// ---------------------------------------------------------------- to the editor

type Mark = NonNullable<JSONContent['marks']>[number]

const oneLine = (text: string) => text.replace(/[ \t]*(\r\n|\r|\n)[ \t]*/g, ' ')

export function blockToEditor(node: Nodes, defs: Definitions, isItem = false): JSONContent {
  switch (node.type) {
    case 'paragraph':
      return withContent({ type: 'paragraph' }, inlineToEditor(withoutGuards(node.children, isItem), defs))
    case 'heading':
      return withContent({ type: 'heading', attrs: { level: node.depth } }, inlineToEditor(node.children, defs))
    case 'thematicBreak':
      return { type: 'horizontalRule' }
    case 'blockquote':
      return { type: 'blockquote', content: blocksToEditor(node.children, defs) }
    case 'code': {
      const language = [node.lang, node.meta].filter(Boolean).join(' ') || null
      const text = node.value.replace(/\r\n?/g, '\n')
      return withContent({ type: 'codeBlock', attrs: { language } }, text ? [{ type: 'text', text }] : [])
    }
    case 'list':
      return listToEditor(node, defs)
    case 'table':
      return {
        type: 'table',
        content: node.children.map((row, i) => rowToEditor(row, i === 0, node.align ?? [], defs)),
      }
    case 'html':
      throw new CannotEdit('html')
    case 'definition':
      throw new CannotEdit('address')
    case 'footnoteDefinition':
      throw new CannotEdit('footnote')
    default:
      throw new CannotEdit('other')
  }
}

const withContent = (node: JSONContent, content: JSONContent[]) => (content.length ? { ...node, content } : node)

const blocksToEditor = (nodes: Nodes[], defs: Definitions, isItem = false) =>
  nodes.length ? nodes.map((node, i) => blockToEditor(node, defs, isItem && i === 0)) : [{ type: 'paragraph' }]

function listToEditor(list: List, defs: Definitions): JSONContent {
  const tasks = list.children.filter(item => item.checked != null).length
  if (tasks && (tasks < list.children.length || list.ordered)) {
    throw new CannotEdit('checklist')
  }
  const loose = Boolean(list.spread || list.children.some(item => item.spread))
  const content = list.children.map(item => itemToEditor(item, defs))
  if (tasks) return { type: 'taskList', attrs: { loose }, content }
  if (list.ordered) return { type: 'orderedList', attrs: { loose, start: list.start ?? 1 }, content }
  return { type: 'bulletList', attrs: { loose }, content }
}

function itemToEditor(item: ListItem, defs: Definitions): JSONContent {
  const first = item.children[0]
  if (first && first.type !== 'paragraph') throw new CannotEdit('list')
  const content = blocksToEditor(item.children, defs, true)
  return item.checked == null
    ? { type: 'listItem', content }
    : { type: 'taskItem', attrs: { checked: item.checked }, content }
}

const rowToEditor = (row: TableRow, header: boolean, align: (string | null)[], defs: Definitions): JSONContent => ({
  type: 'tableRow',
  // A short row is filled up, as every Markdown reader does.
  content: Array.from({ length: Math.max(align.length, row.children.length) }, (_, i) => ({
    type: header ? 'tableHeader' : 'tableCell',
    attrs: { align: align[i] ?? null },
    content: [withContent({ type: 'paragraph' }, inlineToEditor(row.children[i]?.children ?? [], defs))],
  })),
})

function inlineToEditor(nodes: Nodes[], defs: Definitions, marks: Mark[] = []): JSONContent[] {
  const leaf = (node: JSONContent) => [marks.length ? { ...node, marks } : node]
  const inside = (children: Nodes[], mark: Mark) => inlineToEditor(children, defs, [...marks, mark])
  // The nodes up to here are part of a piece already.
  let done = 0

  return nodes.flatMap((node, i): JSONContent[] => {
    if (i < done) return []
    switch (node.type) {
      case 'text': {
        const text = oneLine(node.value)
        return text ? leaf({ type: 'text', text }) : []
      }
      case 'inlineCode':
        return inlineToEditor([{ type: 'text', value: node.value }], defs, [...marks, { type: 'code' }])
      case 'break':
        return [{ type: 'hardBreak' }]
      case 'strong':
        return inside(node.children, { type: 'bold' })
      case 'emphasis':
        return inside(node.children, { type: 'italic' })
      case 'delete':
        return inside(node.children, { type: 'strike' })
      case 'link':
        return inside(node.children, link(node.url, node.title))
      case 'linkReference': {
        const to = defs.get(node.identifier)
        if (!to) throw new CannotEdit('other')
        return inside(node.children, link(to.url, to.title))
      }
      case 'image':
        return leaf(image(node.url, node.alt, node.title))
      case 'imageReference': {
        const to = defs.get(node.identifier)
        if (!to) throw new CannotEdit('other')
        return leaf(image(to.url, node.alt, to.title))
      }
      case 'html':
        done = endOfTag(nodes, i) + 1
        return leaf(piece(sourceOf(nodes.slice(i, done)), 'html'))
      case 'footnoteReference':
        return leaf(piece(`[^${node.label ?? node.identifier}]`, 'footnote'))
      default:
        throw new CannotEdit('other')
    }
  })
}

const piece = (source: string, reason: string): JSONContent => ({ type: 'piece', attrs: { source, reason } })

/** Finds the end of an HTML tag that was opened here. One without an end stands by itself. */
function endOfTag(nodes: Nodes[], start: number): number {
  const tagAt = (node: Nodes | undefined) => {
    const [, end, name, alone] =
      (node?.type === 'html' && /^<(\/?)([a-z][\w:-]*)\b[\s\S]*?(\/?)>$/i.exec(node.value)) || []
    return { name: name?.toLowerCase(), by: end ? -1 : alone ? 0 : 1 }
  }
  const { name, by } = tagAt(nodes[start])
  if (!name || by !== 1) return start
  let open = 0
  for (let i = start; i < nodes.length; i++) {
    const tag = tagAt(nodes[i])
    if (tag.name !== name) continue
    open += tag.by
    if (!open) return i
  }
  return start
}

/** Writes a tag with everything inside it, so that nobody can delete only half of it. */
function sourceOf(nodes: Nodes[]): string {
  const flat = (node: Nodes): Nodes => {
    // Its address is somewhere else, which could be deleted.
    if (node.type === 'linkReference' || node.type === 'imageReference' || node.type === 'break')
      throw new CannotEdit('html')
    if ('children' in node) return { ...node, children: node.children.map(flat) } as Nodes
    return 'value' in node ? { ...node, value: oneLine(node.value) } : node
  }
  return writeMarkdown({ type: 'paragraph', children: nodes.map(flat) as never }, { bullet: '-', number: '.' })
}

const link = (href: string, title?: string | null): Mark => ({
  type: 'link',
  attrs: { href, title: title ?? null },
})

const image = (src: string, alt?: string | null, title?: string | null): JSONContent => ({
  type: 'image',
  attrs: { src, alt: alt || null, title: title ?? null },
})

// -------------------------------------------------------------- from the editor

/** Returns nothing for an empty paragraph, which Markdown can't hold. */
export function blockFromEditor(node: JSONContent): RootContent | undefined {
  const children = node.content ?? []
  switch (node.type) {
    case 'paragraph': {
      const inline = inlineFromEditor(children)
      return inline.length ? { type: 'paragraph', children: withGuards(inline) } : undefined
    }
    case 'heading':
      return { type: 'heading', depth: node.attrs?.level ?? 1, children: inlineFromEditor(children) }
    case 'horizontalRule':
      return { type: 'thematicBreak' }
    case 'blockquote':
      return { type: 'blockquote', children: blocksFromEditor(children) as never }
    case 'codeBlock': {
      const [lang, ...meta] = (node.attrs?.language ?? '').trim().split(/\s+/)
      return {
        type: 'code',
        lang: lang || null,
        meta: meta.join(' ') || null,
        value: children.map(child => child.text ?? '').join(''),
      }
    }
    case 'bulletList':
    case 'orderedList':
    case 'taskList': {
      // A second paragraph in an item needs a blank line, which makes the whole list loose.
      const spread =
        Boolean(node.attrs?.loose) ||
        children.some(item =>
          item.content?.some((part, i) => i > 0 && part.type === 'paragraph' && blockFromEditor(part)),
        )
      return {
        type: 'list',
        ordered: node.type === 'orderedList',
        start: node.type === 'orderedList' ? (node.attrs?.start ?? 1) : null,
        spread,
        children: children.map(item => ({
          type: 'listItem',
          spread,
          checked: item.type === 'taskItem' ? Boolean(item.attrs?.checked) : null,
          children: itemFromEditor(item) as never,
        })),
      }
    }
    case 'table':
      return {
        type: 'table',
        align: (children[0]?.content ?? []).map(cell => cell.attrs?.align ?? null),
        children: children.map(row => ({
          type: 'tableRow',
          children: (row.content ?? []).map(cell => ({
            type: 'tableCell',
            children: inlineFromEditor(
              (cell.content ?? [])
                .flatMap(part => part.content ?? [])
                .map(part => (part.type === 'hardBreak' ? { type: 'text', text: ' ' } : part)),
            ),
          })),
        })),
      }
    case 'locked':
      return { type: 'html', value: node.attrs?.source ?? '' }
    default:
      throw new Error(`The editor has an unknown block: ${node.type}`)
  }
}

// At the start of a line, some HTML would begin a block of its own, with the words after it inside. A space in
// front keeps it in its sentence. Markdown writes that one as &#x20;, and it doesn't show.
const guard = (): PhrasingContent => ({ type: 'text', value: ' ' })
const startsLine = (nodes: PhrasingContent[], i: number) => i === 0 || nodes[i - 1]!.type === 'break'

const withGuards = (nodes: PhrasingContent[]) =>
  nodes.flatMap((node, i) => {
    if (node.type !== 'html' || !startsLine(nodes, i)) return [node]
    const end = nodes.findIndex((other, j) => j > i && other.type === 'break')
    const line = nodes.slice(i, end < 0 ? undefined : end)
    // Some only do so when nothing comes before them, so the line before counts too. For the others, the writer
    // would leave out the line break.
    const before: PhrasingContent[] = i ? [{ type: 'text', value: 'a' }, { type: 'break' }] : []
    const written = writeMarkdown({ type: 'paragraph', children: [...before, ...line] }, { bullet: '-', number: '.' })
    const [read, ...more] = parseMarkdown(written).children
    const isSame = read?.type === 'paragraph' && !more.length && (!i || read.children[1]?.type === 'break')
    return isSame ? [node] : [guard(), node]
  })

/** An item that starts with nothing. Without a space, Markdown would forget its checkbox, or what comes below it. */
const itemFromEditor = ({ type, content = [] }: JSONContent) => {
  const children = blocksFromEditor(content)
  const isBare = content[0]?.type === 'paragraph' && !blockFromEditor(content[0])
  const needsStart = isBare && (type === 'taskItem' || children.length > 0)
  return needsStart ? [{ type: 'paragraph', children: [guard()] }, ...children] : children
}

const withoutGuards = (nodes: PhrasingContent[], isItem: boolean) =>
  nodes.filter((node, i) => {
    if (isItem && nodes.length === 1 && node.type === 'text' && node.value === ' ') return false
    const next = nodes[i + 1]?.type
    const isGuard = node.type === 'text' && node.value === ' ' && (next === 'html' || next === 'footnoteReference')
    return !isGuard || !startsLine(nodes, i)
  })

const blocksFromEditor = (nodes: JSONContent[]) => nodes.map(blockFromEditor).filter(node => node !== undefined)

/** [[Page]] is written as it is. Escaping it, as Markdown would, breaks it for notes apps. */
const wikiLink = /(!?\[\[[^[\]\n*<>&\\`~]+\]\](?![([:]))/

interface Piece {
  node: PhrasingContent
  marks: Mark[]
}

function inlineFromEditor(nodes: JSONContent[]): PhrasingContent[] {
  const pieces = nodes.flatMap((node): Piece[] => {
    const marks = node.marks ?? []
    // Only words can be code. Selecting a whole sentence also covers what else is in it.
    const rest = marks.filter(mark => mark.type !== 'code')
    if (node.type === 'hardBreak') return [{ node: { type: 'break' }, marks: [] }]
    if (node.type === 'image') {
      const { src, alt, title } = node.attrs ?? {}
      return [{ node: { type: 'image', url: src ?? '', alt: alt ?? '', title: title ?? null }, marks: rest }]
    }
    if (node.type === 'piece') return [{ node: { type: 'html', value: node.attrs?.source ?? '' }, marks: rest }]
    const value = oneLine(node.text ?? '')
    if (marks.length !== rest.length) return [{ node: { type: 'inlineCode', value }, marks: rest }]
    return value
      .split(wikiLink)
      .filter(Boolean)
      .map(part => ({
        node: { type: wikiLink.test(part) ? 'html' : 'text', value: part },
        marks,
      }))
  })
  return nest(trimEdges(pieces))
}

/** Spaces and line breaks at the ends of a paragraph don't show, and Markdown drops them. */
function trimEdges(pieces: Piece[]): Piece[] {
  const trim = (piece: Piece | undefined, edge: RegExp) => {
    if (piece?.node.type === 'break') return true
    if (piece?.node.type !== 'text') return false
    piece.node = { type: 'text', value: piece.node.value.replace(edge, '') }
    return piece.node.value === ''
  }
  while (pieces.length && trim(pieces[0], /^[ \t]+/)) pieces.shift()
  while (pieces.length && trim(pieces.at(-1), /[ \t]+$/)) pieces.pop()
  return pieces
}

const sameMark = (a: Mark, b: Mark) =>
  a.type === b.type && a.attrs?.href === b.attrs?.href && (a.attrs?.title ?? null) === (b.attrs?.title ?? null)

/** Turns a flat run of marked text into nested formatting, longest stretch outermost. */
function nest(pieces: Piece[]): PhrasingContent[] {
  const out: PhrasingContent[] = []
  const rest = [...pieces]
  while (rest.length) {
    const piece = rest[0]!
    const reach = (mark: Mark) => {
      const end = rest.findIndex(other => !other.marks.some(each => sameMark(each, mark)))
      return end < 0 ? rest.length : end
    }
    // When two cover the same stretch, the link goes inside: **[like this](...)**
    const [mark] = [...piece.marks].sort(
      (a, b) => reach(b) - reach(a) || Number(a.type === 'link') - Number(b.type === 'link'),
    )

    if (!mark) {
      const last = out.at(-1)
      if (piece.node.type === 'text' && last?.type === 'text') last.value += piece.node.value
      else out.push({ ...piece.node })
      rest.shift()
      continue
    }

    const run = rest
      .splice(0, reach(mark))
      .map(({ node, marks }) => ({ node, marks: marks.filter(other => !sameMark(other, mark)) }))
    if (mark.type === 'link') {
      out.push(wrap(mark, nest(run)))
      continue
    }
    // Markdown can't start or end bold text with a space, so the space moves outside it.
    const before = takeSpaces(run, 0, /^\s+/)
    const after = takeSpaces(run, -1, /\s+$/)
    if (run.length) {
      out.push(...before.map(space => space.node), wrap(mark, nest(run)))
      rest.unshift(...after)
    } else {
      rest.unshift(...before)
    }
  }
  return out
}

function takeSpaces(run: Piece[], end: 0 | -1, edge: RegExp): Piece[] {
  const spaces: Piece[] = []
  for (;;) {
    const piece = run.at(end)
    if (piece?.node.type !== 'text') return spaces
    const value = edge.exec(piece.node.value)?.[0]
    if (!value) return spaces
    const space: Piece = { node: { type: 'text', value }, marks: piece.marks }
    if (end === 0) spaces.push(space)
    else spaces.unshift(space)
    const left = piece.node.value.replace(edge, '')
    if (left) piece.node = { type: 'text', value: left }
    else if (end === 0) run.shift()
    else run.pop()
  }
}

function wrap(mark: Mark, children: PhrasingContent[]): PhrasingContent {
  switch (mark.type) {
    case 'bold':
      return { type: 'strong', children }
    case 'italic':
      return { type: 'emphasis', children }
    case 'strike':
      return { type: 'delete', children }
    case 'link':
      return {
        type: 'link',
        url: mark.attrs?.href ?? '',
        title: mark.attrs?.title ?? null,
        children: children as never,
      }
    default:
      throw new Error(`The editor has unknown formatting: ${mark.type}`)
  }
}

// --------------------------------------------------------------------- compare

/** A description of what Markdown means, ignoring how it was typed. */
export function meaning(node: Nodes, defs: Definitions): unknown {
  switch (node.type) {
    case 'paragraph':
    case 'tableCell':
      return [node.type, inlineMeaning(node.children, defs)]
    case 'heading':
      return ['heading', node.depth, inlineMeaning(node.children, defs)]
    case 'code':
      return ['code', node.lang ?? '', node.meta ?? '', node.value.replace(/\r\n?/g, '\n')]
    case 'list':
      return [
        'list',
        node.ordered ? (node.start ?? 1) : false,
        Boolean(node.spread || node.children.some(item => item.spread)),
        node.children.map(item => meaning(item, defs)),
      ]
    case 'listItem':
      return ['item', node.checked ?? null, node.children.map(child => meaning(child, defs))]
    case 'table': {
      const columns = node.align?.length ?? 0
      return [
        'table',
        node.align ?? [],
        node.children.map(row =>
          Array.from({ length: Math.max(columns, row.children.length) }, (_, i) =>
            inlineMeaning(row.children[i]?.children ?? [], defs),
          ),
        ),
      ]
    }
    case 'html':
      return ['html', node.value]
    default:
      return [node.type, 'children' in node ? node.children.map(child => meaning(child, defs)) : []]
  }
}

/** Each stretch of text with its formatting, whichever order the formatting was nested in. */
function inlineMeaning(nodes: Nodes[], defs: Definitions): [string, string][] {
  const runs: [string, string][] = []
  const add = (text: string, marks: string[]) => {
    const key = [...new Set(marks)].sort().join(' ')
    const last = runs.at(-1)
    if (last && last[1] === key) last[0] += text
    else runs.push([text, key])
  }
  const visit = (node: Nodes, marks: string[]) => {
    const inside = (mark: string) => {
      if ('children' in node) for (const child of node.children) visit(child, [...marks, mark])
    }
    const address = (to?: { url: string; title?: string | null }) => JSON.stringify([to?.url, to?.title ?? ''])
    switch (node.type) {
      case 'text':
        return add(oneLine(node.value), marks)
      case 'inlineCode':
        return add(oneLine(node.value), [...marks, 'code'])
      case 'link':
        return inside(`link${address(node)}`)
      case 'linkReference':
        return inside(`link${address(defs.get(node.identifier))}`)
      case 'image':
        return add(`image${address(node)}${node.alt ?? ''}`, [...marks, 'image'])
      case 'imageReference':
        return add(`image${address(defs.get(node.identifier))}${node.alt ?? ''}`, [...marks, 'image'])
      case 'break':
        return add('\n', ['break'])
      case 'html':
        return add(oneLine(node.value), [...marks, 'html'])
      case 'footnoteReference':
        return add(node.identifier, [...marks, 'footnote'])
      default:
        return 'children' in node ? inside(node.type) : add(JSON.stringify(node), [node.type])
    }
  }
  for (const node of nodes) visit(node, [])
  return runs
}
