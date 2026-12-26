// Puts a change into a text that is written another way, keeping the rest of it exactly as it was.
//
// "before" and "after" are the text before and after someone changed it, written one way, such as the editor writes
// it. "original" is the same text as "before", written another way, such as by hand. Each change from before to after
// is made in the original. Where a change falls on a part that the original writes differently, that part is written
// as "after" has it, and only that part.

import { sameParts } from './diff.ts'

/** A stretch of "before" that the other text has otherwise, and what it has there instead. */
export interface Gap {
  from: number
  to: number
  text: string
}

/**
 * The stretches where two texts differ, as stretches of the first with what the second has there. A short one is
 * looked at letter by letter, so that "_owner_" and "*owner*" differ only in their marks.
 */
export function gapsBetween(first: string, second: string): Gap[] {
  const gaps: Gap[] = []
  let [i, j] = [0, 0]
  for (const [from, to, length] of [...sameParts(first, second), [first.length, second.length, 0] as const]) {
    if (from > i || to > j) gaps.push(...byLetter(first.slice(i, from), second.slice(j, to), i))
    ;[i, j] = [from + length, to + length]
  }
  return gaps
}

const shortest = 64

/** The letters two short stretches have in common, by the longest run of them, and the gaps around them. */
function byLetter(a: string, b: string, at: number): Gap[] {
  if (!a || !b || a.length > shortest || b.length > shortest) return [{ from: at, to: at + a.length, text: b }]
  const longest = Array.from({ length: a.length + 1 }, () => new Int32Array(b.length + 1))
  for (let x = a.length - 1; x >= 0; x--)
    for (let y = b.length - 1; y >= 0; y--)
      longest[x]![y] = a[x] === b[y] ? longest[x + 1]![y + 1]! + 1 : Math.max(longest[x + 1]![y]!, longest[x]![y + 1]!)
  const gaps: Gap[] = []
  let [x, y, x0, y0] = [0, 0, 0, 0]
  const close = () => {
    if (x > x0 || y > y0) gaps.push({ from: at + x0, to: at + x, text: b.slice(y0, y) })
  }
  while (x < a.length || y < b.length) {
    if (x < a.length && y < b.length && a[x] === b[y]) {
      close()
      x++
      y++
      ;[x0, y0] = [x, y]
    } else if (y >= b.length || (x < a.length && longest[x + 1]![y]! >= longest[x]![y + 1]!)) x++
    else y++
  }
  close()
  return gaps
}

interface Part extends Gap {
  changed: boolean
}

/**
 * The original, with what changed from before to after. `differs` says where the original differs from before, when
 * that is known better than by comparing them, as for links written another way. `fresh` writes what comes from
 * "after" the way the original is written.
 */
export function mergeTexts(
  before: string,
  after: string,
  original: string,
  { differs = gapsBetween(before, original), fresh = (text: string) => text } = {} as {
    differs?: Gap[]
    fresh?: (text: string) => string
  },
): string {
  const changes = gapsBetween(before, after)
  if (!changes.length) return original
  const parts: Part[] = [
    ...changes.map(each => ({ ...each, changed: true })),
    ...differs.map(each => ({ ...each, changed: false })),
  ].sort((a, b) => a.from - b.from || a.to - b.to || Number(a.changed) - Number(b.changed))

  // Where a change and a difference meet, they are one stretch, written as "after" has it. Two that only add
  // something at the same place don't meet: what the original adds comes first.
  const meet = (a: Gap, b: Gap) =>
    Math.max(a.from, b.from) < Math.min(a.to, b.to) ||
    (a.from === a.to && b.from < a.from && a.from < b.to) ||
    (b.from === b.to && a.from < b.from && b.from < a.to)
  const groups: Part[][] = []
  for (const part of parts) {
    const last = groups.at(-1)
    if (last?.some(each => meet(each, part))) last.push(part)
    else groups.push([part])
  }
  let out = ''
  let at = 0
  for (const group of groups) {
    const from = Math.min(...group.map(each => each.from))
    const to = Math.max(...group.map(each => each.to))
    out += before.slice(at, from)
    if (group.length > 1) out += fresh(after.slice(startIn(changes, from), endIn(changes, to)))
    else out += group[0]!.changed ? fresh(group[0]!.text) : group[0]!.text
    at = to
  }
  return out + before.slice(at)
}

/** How much longer "after" is than "before" up to a place, without what is added there. */
const startIn = (changes: Gap[], at: number) =>
  at + changes.reduce((sum, each) => (each.to <= at && each.from < at ? sum + grew(each) : sum), 0)

/** The same, with every change that starts before it. */
const endIn = (changes: Gap[], at: number) =>
  at + changes.reduce((sum, each) => (each.from < at ? sum + grew(each) : sum), 0)

const grew = (each: Gap) => each.text.length - (each.to - each.from)
