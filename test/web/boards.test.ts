import { expect, test } from 'vitest'
import type { EntryType, Field, Kind } from '../../src/shared/types.ts'
import { emptyShape, type Shape, type View } from '../../src/shared/views.ts'
import { boardsOf, choicesOf, laneFieldOf } from '../../src/web/board/boards.ts'

const field = (key: string, kind: Kind, more: Partial<Field> = {}): Field => ({
  id: `f-${key}`,
  key,
  name: key,
  kind,
  title: false,
  help: '',
  required: false,
  inList: false,
  hidden: false,
  perLanguage: false,
  shared: false,
  ...more,
})

const type = (id: string, fields: Field[]): EntryType => ({
  id,
  key: id,
  name: id,
  plural: id,
  icon: 'box',
  color: '#000000',
  private: false,
  fields,
  guidance: '',
  languages: false,
  language: 'en',
  translations: {},
  sending: false,
  channels: [],
  calendar: false,
  dates: [],
  marker: 1,
  level: 'edit',
  entries: 0,
})

const view = (id: string, of: string, shape: Partial<Shape> = {}): View => ({
  id,
  type: of,
  name: id,
  shared: false,
  shape: { ...emptyShape, ...shape },
  translations: {},
  marker: 1,
  by: { id: 'me', name: 'me' },
  canChange: true,
})

const name = field('name', 'text', { title: true })
const stage = field('stage', 'choice')
const health = field('health', 'choice', { steps: true })
const animals = type('animals', [name, field('weight', 'number'), stage, health])
const crafts = type('crafts', [name, field('stage', 'choice', { id: 'f-craft-stage' })])
const notes = type('notes', [name])
const gone = type('gone', [name, field('stage', 'choice', { hidden: true })])

test('only the choice fields that show can give the lanes', () => {
  expect(choicesOf(animals).map(each => each.key)).toEqual(['stage', 'health'])
  expect(choicesOf(gone)).toEqual([])
  expect(choicesOf(notes)).toEqual([])
})

test("a board has the field it asks for, or else the type's, or else the steps, or else the first choice", () => {
  expect(laneFieldOf(animals, { ...emptyShape, lanes: 'f-stage' })).toBe(stage)
  expect(laneFieldOf(animals, { ...emptyShape, lanes: 'stage' })).toBe(stage)
  expect(laneFieldOf(animals, emptyShape)).toBe(health)
  expect(laneFieldOf(animals, { ...emptyShape, lanes: 'f-weight' })).toBe(health)
  expect(laneFieldOf({ ...animals, lanes: 'f-stage' }, emptyShape)).toBe(stage)
  expect(laneFieldOf({ ...animals, lanes: 'f-stage' }, { ...emptyShape, lanes: 'health' })).toBe(health)
  expect(laneFieldOf({ ...animals, lanes: 'f-gone' }, emptyShape)).toBe(health)
  expect(laneFieldOf({ ...animals, fields: [stage] }, emptyShape)).toBe(stage)
  expect(laneFieldOf(notes, emptyShape)).toBeUndefined()
})

test('the Boards page has the views shown as boards, of types that still have lanes, in the order of the types', () => {
  const views = [
    view('crafts-board', 'crafts', { display: 'board' }),
    view('animals-table', 'animals'),
    view('animals-cards', 'animals', { display: 'cards' }),
    view('notes-board', 'notes', { display: 'board' }),
    view('gone-board', 'gone', { display: 'board' }),
    view('animals-board', 'animals', { display: 'board' }),
  ]
  const boards = boardsOf([animals, crafts, notes, gone], views)
  expect(boards.map(each => [each.type.id, each.view.id])).toEqual([
    ['animals', 'animals-board'],
    ['crafts', 'crafts-board'],
  ])
  expect(boardsOf([animals, crafts], [])).toEqual([])
})
