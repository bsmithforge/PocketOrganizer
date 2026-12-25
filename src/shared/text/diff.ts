// What two texts have the same, in order: first by lines, then by words inside the lines that changed.

/** A stretch that both have: where it starts in the first, where it starts in the second, and how long it is. */
export type Run = [from: number, to: number, length: number]

/** Past this many differences, only the start and end that both have count, so that a long text stays quick. */
const most = 1000

const line = /[^\n]*\n|[^\n]+$/g
const word = /[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu

export function sameParts(a: string, b: string): Run[] {
  const numbers = new Map<string, number>()
  const [lines, others] = [piecesOf(a, line, numbers), piecesOf(b, line, numbers)]
  const runs: Run[] = []
  const inWords = (from: [number, number], to: [number, number]) => {
    const [x, y] = [a.slice(from[0], to[0]), b.slice(from[1], to[1])]
    if (!x || !y) return
    const [these, those] = [piecesOf(x, word, numbers), piecesOf(y, word, numbers)]
    for (const [i, j, n] of runsOf(these, those))
      runs.push([from[0] + these.at[i]!, from[1] + those.at[j]!, these.at[i + n]! - these.at[i]!])
  }
  // Between lines that are the same, those that changed are compared word by word: one with the other when there
  // are as many on each side, as when a word changed in every line, or else all of them together.
  const between = (i: number, j: number, toI: number, toJ: number) => {
    if (toI - i !== toJ - j) return inWords([lines.at[i]!, others.at[j]!], [lines.at[toI]!, others.at[toJ]!])
    for (let k = 0; k < toI - i; k++)
      inWords([lines.at[i + k]!, others.at[j + k]!], [lines.at[i + k + 1]!, others.at[j + k + 1]!])
  }
  let [i, j] = [0, 0]
  for (const [x, y, n] of runsOf(lines, others)) {
    between(i, j, x, y)
    runs.push([lines.at[x]!, others.at[y]!, lines.at[x + n]! - lines.at[x]!])
    ;[i, j] = [x + n, y + n]
  }
  between(i, j, lines.ids.length, others.ids.length)
  return runs.filter(([, , n]) => n > 0)
}

/** The pieces of a text, each as a number that is the same for the same piece, and where each starts. */
interface Pieces {
  ids: Int32Array
  at: number[]
}
function piecesOf(text: string, pattern: RegExp, numbers: Map<string, number>): Pieces {
  const ids: number[] = []
  const at: number[] = []
  for (const found of text.matchAll(pattern)) {
    if (!numbers.has(found[0])) numbers.set(found[0], numbers.size)
    ids.push(numbers.get(found[0])!)
    at.push(found.index)
  }
  at.push(text.length)
  return { ids: Int32Array.from(ids), at }
}

/** The runs of pieces that two lists have the same, by Myers' way of finding the fewest differences. */
function runsOf({ ids: a }: Pieces, { ids: b }: Pieces): Run[] {
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  const [n, m] = [a.length - start - end, b.length - start - end]
  const middle = n && m ? fewest(n, m, (x, y) => a[start + x] === b[start + y]) : []
  return [
    ...(start ? [[0, 0, start] as Run] : []),
    ...middle.map(([x, y, length]): Run => [start + x, start + y, length]),
    ...(end ? [[a.length - end, b.length - end, end] as Run] : []),
  ]
}

function fewest(n: number, m: number, same: (x: number, y: number) => boolean): Run[] {
  const limit = Math.min(n + m, most)
  const v = new Int32Array(2 * limit + 3)
  const middle = limit + 1
  const trace: Int32Array[] = []
  for (let d = 0; d <= limit; d++) {
    trace.push(v.slice(middle - d, middle + d + 1))
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && v[middle + k - 1]! < v[middle + k + 1]!) ? v[middle + k + 1]! : v[middle + k - 1]! + 1
      let y = x - k
      while (x < n && y < m && same(x, y)) {
        x++
        y++
      }
      v[middle + k] = x
      if (x >= n && y >= m) return back(trace, n, m)
    }
  }
  return []
}

/** Follows the way back from the end, keeping the stretches that were the same. */
function back(trace: Int32Array[], n: number, m: number): Run[] {
  const runs: Run[] = []
  let [x, y] = [n, m]
  for (let d = trace.length - 1; d > 0; d--) {
    const v = trace[d]!
    const at = (k: number) => v[k + d]!
    const k = x - y
    const from = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1
    const before = at(from)
    const start = from === k + 1 ? before : before + 1
    if (x > start) runs.push([start, start - k, x - start])
    x = before
    y = before - from
  }
  if (x > 0) runs.push([0, 0, x])
  return runs.reverse()
}
