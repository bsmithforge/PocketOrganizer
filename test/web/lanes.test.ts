import { expect, test } from 'vitest'
import type { ListedEntry } from '../../src/shared/entries.ts'
import type { Lane } from '../../src/shared/views.ts'
import { lay, type Moved } from '../../src/web/board/lanes.ts'

const trace = { at: '', by: { id: 'me', name: 'me' } }
/** IDs grow with time, and a board without an order shows the newest first. */
const entry = (id: string, stage: string | null, marker = '1'): ListedEntry => ({
  id,
  type: 't',
  key: id,
  title: id,
  values: stage ? { stage } : {},
  linked: [],
  files: [],
  marker,
  added: trace,
  changed: trace,
  extra: [],
  last: {},
})
const lane = (value: string | null, items: ListedEntry[], entries = items.length): Lane => ({
  value,
  entries,
  items,
  next: entries > items.length ? 'more' : null,
})
const board = () => [
  lane(null, []),
  lane('idea', [entry('e5', 'idea'), entry('e2', 'idea')]),
  lane('making', [entry('e4', 'making'), entry('e1', 'making')], 30),
  lane('done', []),
]
/** Each lane's cards, and how many it says it has. */
const names = (lanes: Lane[]) => lanes.map(each => `${each.items.map(one => one.id).join(' ')} (${each.entries})`)
/** A move that is saving has the marker the card had. Once saved, it has the next one, and when. */
const moving = (id: string, from: string | null, to: string | null): Moved => ({ entry: entry(id, to), lane: to, from })
const saved = (id: string, from: string | null, to: string | null): Moved => ({
  entry: entry(id, to, '2'),
  lane: to,
  from,
  saved: 100,
})

test('a moved card shows in its new lane at once, and the counts follow', () => {
  const lanes = lay(board(), [moving('e2', 'idea', 'making')], { sorted: false, updated: 0 })
  expect(names(lanes)).toEqual([' (0)', 'e5 (1)', 'e4 e2 e1 (31)', ' (0)'])
})

test('once the board has the move, its counts are the server’s', () => {
  const after = board()
  after[1] = lane('idea', [entry('e5', 'idea')])
  after[2] = lane('making', [entry('e4', 'making'), entry('e2', 'making', '2'), entry('e1', 'making')], 31)
  const want = [' (0)', 'e5 (1)', 'e4 e2 e1 (31)', ' (0)']
  expect(names(lay(after, [saved('e2', 'idea', 'making')], { sorted: false, updated: 200 }))).toEqual(want)
  // Also when the board was loaded while the move was on its way, before this page knew it was saved.
  expect(names(lay(after, [moving('e2', 'idea', 'making')], { sorted: false, updated: 50 }))).toEqual(want)
  expect(names(lay(after, [saved('e2', 'idea', 'making')], { sorted: false, updated: 50 }))).toEqual(want)
})

test('a board with an order of its own shows a moved card first until the server says where it goes', () => {
  expect(names(lay(board(), [moving('e5', 'idea', 'done')], { sorted: true, updated: 0 }))).toEqual([
    ' (0)',
    'e2 (1)',
    'e4 e1 (30)',
    'e5 (1)',
  ])
  const first = lay(board(), [moving('e2', 'idea', 'making')], { sorted: true, updated: 0 })
  expect(names(first)[2]).toBe('e2 e4 e1 (31)')
})

test('a moved card further down a lane than it shows stays in view, and is counted once', () => {
  // Before the board is loaded again, the counts follow it from the lane it was in.
  const before = board()
  before[1] = lane('idea', [entry('e5', 'idea')], 2)
  expect(names(lay(before, [saved('e2', 'idea', 'making')], { sorted: true, updated: 50 }))).toEqual([
    ' (0)',
    'e5 (1)',
    'e2 e4 e1 (31)',
    ' (0)',
  ])
  // Once the server has it, after the cards it shows.
  const after = board()
  after[1] = lane('idea', [entry('e5', 'idea')])
  after[2] = lane('making', [entry('e4', 'making'), entry('e1', 'making')], 31)
  const want = [' (0)', 'e5 (1)', 'e4 e1 e2 (31)', ' (0)']
  expect(names(lay(after, [saved('e2', 'idea', 'making')], { sorted: true, updated: 200 }))).toEqual(want)
  expect(names(lay(after, [saved('e2', 'idea', 'making')], { sorted: false, updated: 200 }))).toEqual(want)
})

test('a card put below the last card a lane shows stays there once the server has it', () => {
  // The home screen shows 3 cards a lane. One put after the third is fourth, which the server doesn't show.
  const shows = () => [
    lane('idea', [entry('e9', 'idea'), entry('e8', 'idea'), entry('e7', 'idea')], 5),
    lane('making', [entry('e6', 'making'), entry('e5', 'making'), entry('e4', 'making')], 6),
  ]
  const put = { ...moving('e9', 'idea', 'making'), after: 'e4' }
  expect(names(lay(shows(), [put], { sorted: false, updated: 0 }))).toEqual(['e8 e7 (4)', 'e6 e5 e4 e9 (7)'])
  const server = shows()
  server[0] = lane('idea', [entry('e8', 'idea'), entry('e7', 'idea'), entry('e3', 'idea')], 4)
  server[1] = lane('making', [entry('e6', 'making'), entry('e5', 'making'), entry('e4', 'making')], 7)
  expect(
    names(lay(server, [{ ...put, entry: entry('e9', 'making', '2'), saved: 100 }], { sorted: false, updated: 200 })),
  ).toEqual(['e8 e7 e3 (4)', 'e6 e5 e4 e9 (7)'])
})

test('a card someone changed later goes where they put it', () => {
  const after = board()
  after[1] = lane('idea', [entry('e5', 'idea')])
  after[3] = lane('done', [entry('e2', 'done', '3')])
  for (const move of [moving('e2', 'idea', 'making'), saved('e2', 'idea', 'making')])
    expect(names(lay(after, [move], { sorted: false, updated: 200 }))).toEqual([
      ' (0)',
      'e5 (1)',
      'e4 e1 (30)',
      'e2 (1)',
    ])
})

test('a card is in one lane only, also while lanes loaded at different times disagree', () => {
  const after = board()
  after[2] = lane('making', [entry('e4', 'making'), entry('e2', 'making', '2'), entry('e1', 'making')], 31)
  const lanes = lay(after, [saved('e2', 'idea', 'making')], { sorted: false, updated: 50 })
  expect(lanes.flatMap(each => each.items).filter(each => each.id === 'e2')).toHaveLength(1)
  expect(names(lanes)[2]).toBe('e4 e2 e1 (31)')
})

test('a card moved to Unassigned and back is counted once in each lane', () => {
  expect(names(lay(board(), [moving('e5', 'idea', null)], { sorted: false, updated: 0 })).slice(0, 2)).toEqual([
    'e5 (1)',
    'e2 (1)',
  ])
  expect(names(lay(board(), [moving('e5', 'idea', 'idea')], { sorted: false, updated: 0 }))).toEqual(names(board()))
})

test('a card in two pages of a lane, when cards moved between them, shows once', () => {
  const after = board()
  after[2] = lane('making', [entry('e4', 'making'), entry('e1', 'making'), entry('e1', 'making')], 30)
  expect(names(lay(after, [], { sorted: false, updated: 0 }))[2]).toBe('e4 e1 (30)')
})

test('a card put at a spot shows there, in its lane or another, until the server has it', () => {
  const put = (id: string, from: string | null, to: string | null, after: string | null): Moved => ({
    ...moving(id, from, to),
    after,
  })
  const loose = { sorted: false, updated: 0 }
  expect(names(lay(board(), [put('e1', 'making', 'making', null)], loose))[2]).toBe('e1 e4 (30)')
  expect(names(lay(board(), [put('e5', 'idea', 'idea', 'e2')], loose))[1]).toBe('e2 e5 (2)')
  expect(names(lay(board(), [put('e2', 'idea', 'making', 'e4')], loose)).slice(1, 3)).toEqual([
    'e5 (1)',
    'e4 e2 e1 (31)',
  ])
  // Moves of two cards build on each other.
  const both = [put('e1', 'making', 'making', null), put('e4', 'making', 'making', 'e1')]
  expect(names(lay(board(), both, loose))[2]).toBe('e1 e4 (30)')
  // Once the server has it, its order is the server's. A board with a sort of its own follows the sort.
  const server = board()
  server[2] = lane('making', [entry('e4', 'making'), entry('e1', 'making')], 30)
  expect(
    names(lay(server, [{ ...put('e1', 'making', 'making', null), saved: 100 }], { sorted: false, updated: 200 }))[2],
  ).toBe('e4 e1 (30)')
  expect(names(lay(board(), [put('e1', 'making', 'making', null)], { sorted: true, updated: 0 }))[2]).toBe('e4 e1 (30)')
})
