// Where links in formatted text lead.

import type { Nodes } from 'mdast'
import { parseMarkdown } from './convert.ts'

/**
 * Another entry is linked to by its ID, so that the link stays right when its name changes. A link can also lead to
 * a heading in it, as `entry:<id>#a-heading` does.
 */
export const linkToEntry = (id: string) => `entry:${id}`
export const linkedEntry = (address: string) =>
  /^entry:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:#[^\s#]*)?$/.exec(address)?.[1]

/** A file in a text: a picture, or a link to anything else. */
export const linkToFile = (id: string) => `file:${id}`
export const linkedFile = (address: string) => /^file:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/.exec(address)?.[1]

/** An address that can be opened, or nothing for one that means nothing here or could run as a script. */
export const safeAddress = (address: string) => (/^(https?:\/\/|mailto:|tel:)\S/i.test(address) ? address : undefined)

/** Every entry that a text links to, in order. */
export const entriesIn = (markdown: string) => pointedAt(markdown, 'entry:', false, linkedEntry)

/** Every file that a text shows or links to, in order. */
export const filesIn = (markdown: string) => pointedAt(markdown, 'file:', true, linkedFile)

function pointedAt(
  markdown: string,
  start: string,
  inPictures: boolean,
  read: (address: string) => string | undefined,
): string[] {
  // Reading a long text takes a while, and most link to nothing.
  if (!markdown.includes(start)) return []
  const tree = parseMarkdown(markdown)
  const ids = new Set<string>()
  const add = (address = '') => {
    const id = read(address)
    if (id) ids.add(id)
  }
  // An address can also be kept apart from its link. When there are two for the same link, the first counts.
  const apart = new Map<string, string>()
  const walk = (node: Nodes, visit: (node: Nodes) => void) => {
    visit(node)
    if ('children' in node) for (const child of node.children) walk(child, visit)
  }
  walk(tree, node => {
    if (node.type === 'definition' && !apart.has(node.identifier)) apart.set(node.identifier, node.url)
  })
  walk(tree, node => {
    if (node.type === 'link' || (inPictures && node.type === 'image')) add(node.url)
    if (node.type === 'linkReference' || (inPictures && node.type === 'imageReference')) add(apart.get(node.identifier))
  })
  return [...ids]
}
