// Links in a text to entries someone can't see. They are given only the words, and when they save the text, each
// link goes back around its words, where those are still there. Deleting the words takes the link with them.

import type { Definition, Link, LinkReference, Nodes } from 'mdast'
import { parseMarkdown } from './convert.ts'
import { type Run, sameParts } from './diff.ts'
import { linkedEntry } from './links.ts'

type IsSeen = (id: string) => boolean

/** A link that was taken out. Its words are at "at" in what was shown, and "open" and "close" were around them. */
interface Taken {
  id: string
  at: number
  length: number
  open: string
  close: string
  /** An address kept apart from its links isn't put back. Those links are, with the address in them. */
  apart?: true
}

/** A text as someone may see it. A link to an entry they can't see, or that isn't there, is only its words. */
export const onlyWords = (markdown: string, isSeen: IsSeen) => shownOf(markdown, isSeen).text

function shownOf(markdown: string, isSeen: IsSeen): { text: string; taken: Taken[] } {
  // Reading a long text takes a while, and most link to nothing hidden.
  const named = [...markdown.matchAll(/entry:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/g)]
  if (named.every(([, id]) => isSeen(id!))) return { text: markdown, taken: [] }
  const tree = parseMarkdown(markdown)
  const unseen = (address: string) => {
    const id = linkedEntry(address)
    return id && !isSeen(id) ? id : undefined
  }
  const apart = new Map<string, Definition>()
  walk(tree, node => {
    if (node.type === 'definition' && !apart.has(node.identifier)) apart.set(node.identifier, node)
  })
  /** What is cut out of the text, and the part of it that stays. */
  const cuts: { start: number; end: number; words: [number, number]; id: string; close?: string; apart?: true }[] = []
  const whole = (node: Nodes, id: string) => {
    const { start, end } = spanOf(node)
    cuts.push({
      start,
      end,
      words: [start, start],
      id,
      ...(node.type === 'definition' ? { apart: true as const } : {}),
    })
    return false
  }
  walk(tree, node => {
    if (node.type === 'definition' || node.type === 'image') {
      const id = unseen(node.url)
      if (id) whole(node, id)
    } else if (node.type === 'imageReference') {
      const id = unseen(apart.get(node.identifier)?.url ?? '')
      if (id) whole(node, id)
    } else if (node.type === 'link' || node.type === 'linkReference') {
      const definition = node.type === 'link' ? undefined : apart.get(node.identifier)
      const id = unseen(node.type === 'link' ? node.url : (definition?.url ?? ''))
      if (!id) return
      const { start, end } = spanOf(node)
      if (!hasWords(node, markdown)) return whole(node, id)
      const words: [number, number] = [spanOf(node.children[0]!).start, spanOf(node.children.at(-1)!).end]
      // A link that names its address apart goes back with the address in it.
      const close = definition ? `](${definition.url}${titleOf(definition.title)})` : undefined
      cuts.push({ start, end, words, id, ...(close ? { close } : {}) })
      return false
    }
  })
  cuts.sort((a, b) => a.start - b.start)
  let text = ''
  let done = 0
  const taken: Taken[] = []
  for (const { start, end, words, id, close, apart } of cuts) {
    text += markdown.slice(done, start)
    taken.push({
      ...(apart ? { apart } : {}),
      id,
      at: text.length,
      length: words[1] - words[0],
      open: markdown.slice(start, words[0]),
      close: close ?? markdown.slice(words[1], end),
    })
    text += markdown.slice(...words)
    done = end
  }
  return { text: text + markdown.slice(done), taken }
}

/**
 * What someone saves, with the links they weren't shown put back around their words. Those whose words are gone,
 * or would read differently with the link around them, are left out. A text they didn't change stays exactly as it
 * was. "mayKeep" can leave out some more.
 */
export function withUnseen(before: string, after: string, isSeen: IsSeen, mayKeep: IsSeen = () => true): string {
  const { text: shown, taken } = shownOf(before, isSeen)
  if (!taken.length) return after
  if (after === shown) return before
  const runs = sameParts(shown, after)
  const placed = taken.flatMap(each => {
    const at = !each.apart && mayKeep(each.id) ? placeOf(each, runs, shown, after) : undefined
    return at ? [{ ...each, ...at }] : []
  })
  const tree = parseMarkdown(after)
  // Most go around plain words, which reads the same with any link around them, so the text needn't be read again.
  if (allPlain(tree, after, placed)) return putIn(after, placed)
  const wanted = readsAs(after, isSeen, tree)
  const fits = (some: typeof placed) => {
    const text = putIn(after, some)
    return readsAs(text, isSeen) === wanted ? text : undefined
  }
  const all = fits(placed)
  if (all !== undefined) return all
  // One at a time, for the few that are worth the time.
  const kept: typeof placed = []
  for (const each of placed.slice(0, 50)) if (fits([...kept, each]) !== undefined) kept.push(each)
  return putIn(after, kept)
}

/**
 * Where the words of a link are in what was saved, from the first of them that is still there to the last. At least
 * half of them have to be.
 */
function placeOf({ at, length }: Taken, runs: Run[], shown: string, after: string) {
  if (!length) {
    // With no words, it goes where the text beside it still is.
    const [ending, going] = [runs[firstEnding(runs, at, true)], runs[firstEnding(runs, at, false)]]
    const run = ending && ending[0] < at ? ending : going && going[0] <= at ? going : undefined
    return run && { from: run[1] + at - run[0], to: run[1] + at - run[0] }
  }
  const letters = (text: string) => text.replace(/\s+/g, '').length
  let from: number | undefined
  let to = 0
  let kept = 0
  for (let i = firstEnding(runs, at, false); i < runs.length && runs[i]![0] < at + length; i++) {
    const [a, b, n] = runs[i]!
    const [start, end] = [Math.max(at, a), Math.min(at + length, a + n)]
    if (start >= end) continue
    from ??= b + start - a
    to = b + end - a
    kept += letters(shown.slice(start, end))
  }
  if (from === undefined || kept * 2 < letters(shown.slice(at, at + length))) return undefined
  while (from < to && /\s/.test(after[from]!)) from++
  while (to > from && /\s/.test(after[to - 1]!)) to--
  return from < to ? { from, to } : undefined
}

/** The first of the runs, which are in order, that ends at "at" or later, or after it. */
function firstEnding(runs: Run[], at: number, orAt: boolean) {
  let [low, high] = [0, runs.length]
  while (low < high) {
    const middle = (low + high) >> 1
    const [a, , n] = runs[middle]!
    if (orAt ? a + n >= at : a + n > at) high = middle
    else low = middle + 1
  }
  return low
}

// Words, and what is around them, that can't change how anything near them reads when a link goes around them.
const plainWords = /^[\p{L}\p{N} .,;:?!'’"“”-]+$/u
const plainBeside = /[\p{L}\p{N}\s.,;:?'’"“”()-]/u
const plainIn = new Set([
  'root',
  'paragraph',
  'heading',
  'emphasis',
  'strong',
  'delete',
  'list',
  'listItem',
  'blockquote',
])

/**
 * Whether each link goes around plain words, inside one piece of plain text, with nothing beside it that a link could
 * change, such as a mark for bold, a backslash or a "!" that would make it a picture. Such a text reads the same with
 * the links as without them, so it needn't be read again to know.
 */
function allPlain(tree: Nodes, text: string, placed: { from: number; to: number }[]) {
  const texts: { start: number; end: number }[] = []
  const visit = (node: Nodes, isPlain: boolean) => {
    // Text that a web address was found in has no place of its own any more, and isn't plain.
    if (node.type === 'text' && isPlain && node.position) texts.push(spanOf(node))
    else if ('children' in node) for (const child of node.children) visit(child, isPlain && plainIn.has(node.type))
  }
  visit(tree, true)
  let i = 0
  let last = 0
  for (const { from, to } of placed) {
    while (i < texts.length && texts[i]!.end < to) i++
    const inside = texts[i]
    if (!inside || inside.start > from || from < last || !plainWords.test(text.slice(from, to))) return false
    const [before, after] = [text[from - 1], text[to]]
    if ((before !== undefined && !plainBeside.test(before)) || (after !== undefined && !plainBeside.test(after)))
      return false
    last = to
  }
  return true
}

/** How a text reads to someone, without the links they can't see, to know that putting those back changes nothing. */
function readsAs(markdown: string, isSeen: IsSeen, tree = parseMarkdown(markdown)) {
  const apart = new Map<string, string>()
  walk(tree, node => {
    if (node.type === 'definition' && !apart.has(node.identifier)) apart.set(node.identifier, node.url)
  })
  return JSON.stringify(
    cleaned(tree, node => {
      const address =
        node.type === 'linkReference' || node.type === 'imageReference'
          ? apart.get(node.identifier)
          : 'url' in node
            ? node.url
            : undefined
      const id = linkedEntry(address ?? '')
      if (!id || isSeen(id)) return undefined
      return (node.type === 'link' || node.type === 'linkReference') && hasWords(node, markdown) ? 'words' : 'nothing'
    }),
  )
}

/** A part of a text without where it was written, and with what "unseen" says to leave out or keep only words of. */
function cleaned(node: Nodes, unseen: (node: Nodes) => 'words' | 'nothing' | undefined): unknown[] {
  const left = unseen(node)
  if (left === 'nothing') return []
  const { position: _, ...rest } = node as Nodes & { children?: Nodes[] }
  if (!('children' in rest) || !rest.children) return [rest]
  const children: Record<string, unknown>[] = []
  for (const child of rest.children.flatMap(each => cleaned(each, unseen)) as Record<string, unknown>[]) {
    const last = children.at(-1)
    if (last?.type === 'text' && child.type === 'text') last.value = `${last.value}${child.value}`
    else children.push(child)
  }
  return left === 'words' ? children : [{ ...rest, children }]
}

function putIn(text: string, placed: (Taken & { from: number; to: number })[]) {
  let out = ''
  let done = 0
  for (const { from, to, open, close } of placed) {
    out += text.slice(done, from) + open + text.slice(from, to) + close
    done = to
  }
  return out + text.slice(done)
}

const titleOf = (title: string | null | undefined) =>
  title ? ` "${title.replace(/["\\]/g, each => `\\${each}`)}"` : ''

/** An address written alone, such as <entry:…>, has no words of its own. Nor does a link around a picture. */
const hasWords = (node: Link | LinkReference, markdown: string) =>
  markdown[spanOf(node).start] !== '<' &&
  node.children.length > 0 &&
  !node.children.some(each => each.type === 'image' || each.type === 'imageReference')

const spanOf = (node: Nodes) => ({ start: node.position!.start.offset!, end: node.position!.end.offset! })

/** Goes through every part of a text, but not into a part that "visit" took out. */
function walk(node: Nodes, visit: (node: Nodes) => unknown) {
  if (visit(node) === false) return
  if ('children' in node) for (const child of node.children) walk(child, visit)
}
