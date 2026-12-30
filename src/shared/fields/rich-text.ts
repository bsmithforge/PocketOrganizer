import type { Nodes, Paragraph } from 'mdast'
import { toString as words } from 'mdast-util-to-string'
import { parseMarkdown, writeMarkdown } from '../text/convert.ts'
import type { Rules } from './rules.ts'
import { unseen } from './text.ts'

/** The words without their formatting, with an empty line between blocks. */
function plainWords(node: Nodes): string {
  if (node.type === 'root' || node.type === 'blockquote') return node.children.map(plainWords).join('\n\n')
  if (node.type === 'list') return node.children.map(plainWords).join('\n')
  if (node.type === 'listItem') return node.children.map(plainWords).join('\n')
  if (node.type === 'table')
    return node.children.map(row => row.children.map(cell => words(cell)).join(' | ')).join('\n')
  // A single line break in Markdown only means a space.
  if (node.type === 'paragraph')
    return node.children.map(each => (each.type === 'break' ? '\n' : words(each).replace(/\n/g, ' '))).join('')
  return 'children' in node || 'value' in node ? words(node) : ''
}

// Reading Markdown takes far longer the more marks stand together, and marks nobody would write could take hours.
const most = { letters: 20_000, marks: 1500, inAll: 60_000 }
const marksIn = (text: string) => text.match(/[^\p{L}\p{N}\s.,;:'"()/]|\n/gu)?.length ?? 0

/**
 * The words of a text. A long one is read a few blocks at a time, and what has more marks than anyone would write
 * keeps them among its words. That is quick enough for every save.
 */
export function wordsOf(markdown: string) {
  const read = (text: string) => {
    try {
      return plainWords(parseMarkdown(text))
    } catch (error) {
      // Quotes in quotes in quotes, thousands deep.
      if (error instanceof RangeError) return text
      throw error
    }
  }
  if (markdown.length <= most.letters && marksIn(markdown) <= most.marks) return read(markdown)
  const pieces: { text: string; marks: number }[] = []
  for (const text of markdown.split(/(?<=\n)(?=\r?\n)/)) {
    const marks = marksIn(text)
    const last = pieces.at(-1)
    if (last && last.text.length + text.length <= most.letters && last.marks + marks <= most.marks) {
      last.text += text
      last.marks += marks
    } else pieces.push({ text, marks })
  }
  let left = most.inAll
  return pieces
    .map(({ text, marks }) => {
      if (text.length > most.letters * 5 || marks > most.marks || marks > left) return text
      left -= marks
      return read(text)
    })
    .join('\n\n')
}

/** Writes plain text as Markdown that reads exactly the same, so that "1. one" doesn't become a list. */
export const fromPlain = (text: string) =>
  text
    .split(/\n{2,}/)
    .map(block => {
      const children: Paragraph['children'] = block
        .split('\n')
        .flatMap((value, i) => [...(i ? [{ type: 'break' as const }] : []), { type: 'text' as const, value }])
      return writeMarkdown({ type: 'paragraph', children }, { bullet: '-', number: '.' }).trim()
    })
    .join('\n\n')

/** Whether there is anything besides plain paragraphs. */
export function hasFormatting(markdown: string) {
  const check = (node: Nodes): boolean =>
    !['root', 'paragraph', 'text', 'break'].includes(node.type) || ('children' in node && node.children.some(check))
  return check(parseMarkdown(markdown))
}

/** Without the empty lines around it. Spaces at the start of the first line can mean something. */
const tidy = (markdown: string) =>
  markdown
    .replace(unseen, '')
    .replace(/^(?:[ \t]*\r?\n)+/, '')
    .trimEnd()

/** Stored as Markdown. What can be edited is decided by the editor. */
export const richText: Rules<string> = {
  expected: 'Markdown with up to 1,000,000 characters',
  check: value => (typeof value === 'string' && value.length <= 1_000_000 ? tidy(value) : undefined),
  toText: wordsOf,
  fromText: fromPlain,
}
