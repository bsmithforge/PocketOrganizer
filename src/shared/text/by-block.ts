// Checks a text merged with a change, as the editor's save checks each block it merges, for the server, which merges a
// whole text at once and has no editor.

import type { Nodes, RootContent } from 'mdast'
import { type Definitions, meaning, parseMarkdown } from './convert.ts'

interface Placed {
  node: RootContent
  from: number
  to: number
  source: string
}

/**
 * A text merged with a change, where each block the change made has to read as the same block written whole, or is
 * written whole instead. `original` is the text the merge started from, and `was` and `wanted` are the text before and
 * after the change, each written whole. The blocks nobody changed are left as they are, also where the original says
 * more than the whole text does.
 */
export function checkedMerge(merged: string, { original, was, wanted }: Record<'original' | 'was' | 'wanted', string>) {
  const [ours, theirs] = [parseMarkdown(merged), parseMarkdown(wanted)]
  const [mine, other] = [placed(merged, ours), placed(wanted, theirs)]
  const made = newIn(mine, placed(original, parseMarkdown(original)))
  const meant = newIn(other, placed(was, parseMarkdown(was)))
  if (!made.length && !meant.length) return merged
  if (!made.length || !meant.length) return wanted
  const [defs, theirDefs] = [definitionsIn(ours), definitionsIn(theirs)]
  const means = (list: Placed[], defs: Definitions) => JSON.stringify(list.map(each => meaning(each.node, defs)))
  if (made.length === meant.length)
    return made.reduceRight(
      (out, block, i) =>
        means([block], defs) === means([meant[i]!], theirDefs)
          ? out
          : out.slice(0, block.from) + meant[i]!.source + out.slice(block.to),
      merged,
    )
  if (means(made, defs) === means(meant, theirDefs)) return merged
  // From the first block it changed to the last, written whole.
  return merged.slice(0, made[0]!.from) + wanted.slice(meant[0]!.from, meant.at(-1)!.to) + merged.slice(made.at(-1)!.to)
}

const placed = (text: string, tree: ReturnType<typeof parseMarkdown>): Placed[] =>
  tree.children.map(node => {
    const [from, to] = [node.position!.start.offset!, node.position!.end.offset!]
    return { node, from, to, source: text.slice(from, to) }
  })

/** The blocks that the other text doesn't have, written the same, in order. */
function newIn(blocks: Placed[], others: Placed[]) {
  const left = new Map<string, number>()
  for (const each of others) left.set(each.source, (left.get(each.source) ?? 0) + 1)
  return blocks.filter(each => {
    const count = left.get(each.source) ?? 0
    if (count) left.set(each.source, count - 1)
    return !count
  })
}

function definitionsIn(node: Nodes, defs: Definitions = new Map()) {
  if (node.type === 'definition' && !defs.has(node.identifier)) defs.set(node.identifier, node)
  if ('children' in node) for (const child of node.children) definitionsIn(child, defs)
  return defs
}
