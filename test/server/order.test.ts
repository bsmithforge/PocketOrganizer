// The text that puts an entry between two others on a board. Its characters are what both databases sort by.

import { expect, test } from 'vitest'
import { between } from '../../src/server/actions/order.ts'
import { newId } from '../../src/server/data/ids.ts'

const sorted = (all: string[]) => all.toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0))

test('is always between, also next to IDs, and never ends with the lowest digit', () => {
  const ids = Array.from({ length: 50 }, newId)
  const places = sorted([...ids])
  let seed = 7
  const random = (n: number) => {
    seed = (seed * 48271) % 2147483647
    return seed % n
  }
  for (let i = 0; i < 2000; i++) {
    const at = random(places.length + 1)
    const below = places[at - 1] ?? ''
    const above = places[at] ?? null
    const made = between(below, above)
    expect(made > below && (above === null || made < above), `${below} < ${made} < ${above}`).toBe(true)
    expect(made.endsWith('-')).toBe(false)
    places.splice(at, 0, made)
  }
  expect(sorted(places)).toEqual(places)
  // Many in a row at the same spot only grow by a character for every five or so.
  let below = ids[0]!
  const above = ids[1]!
  for (let i = 0; i < 600; i++) below = between(below, above)
  expect(below.length).toBeLessThan(36 + 130)
})

test('stays short where there is room', () => {
  expect(between('', null)).toBe('V')
  expect(between('A', 'C')).toBe('B')
  expect(between('A', 'B')).toBe('AV')
  expect(between('', '0')).toBe('-V')
  expect(between('01a2a6db', '01a2a6db-5e35')).toBe('01a2a6db-2')
  expect(() => between('B', 'A')).toThrow()
  expect(() => between('A', 'A')).toThrow()
})
