import { expect, test } from 'vitest'
import {
  type Draft,
  lanesOf,
  moved,
  newField,
  newOption,
  pluralOf,
  toSend,
  withKind,
} from '../../src/web/builder/draft.ts'

const draft = (fields: Draft['fields']): Draft => ({
  key: ' ',
  name: 'Song',
  plural: 'Songs',
  icon: 'music',
  color: 'blue',
  private: false,
  guidance: '',
  languages: false,
  language: '',
  translations: {},
  sending: false,
  channels: [],
  calendar: false,
  dates: [],
  fields,
})
const sent = (...fields: Draft['fields']) => toSend(draft(fields)).fields

test('temporary IDs and empty settings are not sent', () => {
  const [calm, loud, blank] = [newOption('Calm'), newOption('Loud'), newOption(' ')]
  const saved = { id: 'abc', name: 'Odd', hidden: true }
  expect(toSend(draft([]))).not.toHaveProperty('key')
  expect(
    sent(
      newField('number', { name: 'Size', unit: ' kg ', default: '13,1' }),
      newField('number', { name: 'Size', default: 'many' }),
      newField('choice', { name: 'Mood', options: [calm, loud, blank, saved], default: loud.id }),
      newField('choices', { name: 'Moods', options: [calm, saved], default: [calm.id, 'abc'] }),
      newField('toggle', { id: 'kept', key: 'on', name: 'On', default: false, running: false }),
      newField('toggle', { name: 'In', running: true }),
    ).map(({ help, required, inList, hidden, title, shared, ...rest }) => rest),
  ).toEqual([
    { name: 'Size', kind: 'number', unit: 'kg', default: 13.1, perLanguage: false },
    { name: 'Size', kind: 'number', default: 'many', perLanguage: false },
    {
      name: 'Mood',
      kind: 'choice',
      options: [{ name: 'Calm', hidden: false }, { name: 'Loud', hidden: false }, saved],
      default: 'Loud',
      perLanguage: false,
    },
    {
      name: 'Moods',
      kind: 'choices',
      options: [{ name: 'Calm', hidden: false }, saved],
      default: ['Calm', 'abc'],
      perLanguage: false,
    },
    { id: 'kept', key: 'on', name: 'On', kind: 'toggle', perLanguage: false },
    { name: 'In', kind: 'toggle', running: true, perLanguage: false },
  ])
})

test('dates name new fields by their name, and leave out what no longer fits', () => {
  const born = newField('date', { name: 'Born' })
  const starts = newField('date_time', { id: 'starts', name: 'Starts' })
  const ends = newField('date_time', { id: 'ends', name: 'Ends' })
  const venue = newField('text', { name: 'Venue' })
  const gone = newField('date', { id: 'gone', name: 'Gone', hidden: true })
  const notes = newField('long_text', { id: 'notes', name: 'Notes' })
  const dates = [
    { field: born.id, end: 'starts', place: venue.id, yearly: true },
    { field: 'starts', end: 'ends', place: 'notes', yearly: false },
    { field: 'gone', yearly: false },
    { field: 'ends', end: 'ends', yearly: false },
  ]
  expect(toSend({ ...draft([born, starts, ends, venue, gone, notes]), dates }).dates).toEqual([
    { field: 'Born', place: 'Venue', yearly: true },
    { field: 'starts', end: 'ends', yearly: false },
    // A removed field keeps its date, for when it comes back.
    { field: 'gone', yearly: false },
    { field: 'ends', yearly: false },
  ])
})

test('the language of a type is sent only when it has one', () => {
  expect(toSend(draft([]))).not.toHaveProperty('language')
  expect(toSend({ ...draft([]), languages: true, language: 'fr' })).toMatchObject({ languages: true, language: 'fr' })
})

test('the field that gives the boards their lanes is sent by its ID, or by its name when it is new', () => {
  const stage = { ...newField('choice', { name: 'Stage' }), id: 'stage' }
  const mood = newField('choice', { name: 'Mood', steps: true })
  const gone = { ...newField('choice', { name: 'Gone', hidden: true }), id: 'gone' }
  const size = { ...newField('number', { name: 'Size' }), id: 'size' }
  const fields = [stage, mood, gone, size]
  expect(toSend(draft(fields))).not.toHaveProperty('lanes')
  expect(lanesOf(draft(fields))).toBe(mood)
  expect(toSend({ ...draft(fields), lanes: 'stage' })).toMatchObject({ lanes: 'stage' })
  expect(toSend({ ...draft(fields), lanes: mood.id })).toMatchObject({ lanes: 'Mood' })
  // One that was removed, or is no longer a choice, stays the type's, for when it is back.
  expect(lanesOf({ ...draft(fields), lanes: 'gone' })).toBe(mood)
  expect(toSend({ ...draft(fields), lanes: 'gone' })).not.toHaveProperty('lanes')
  expect(toSend({ ...draft(fields), lanes: 'size' })).not.toHaveProperty('lanes')
})

test('a field can become another kind before it is saved', () => {
  const options = [newOption('Calm')]
  const choice = newField('choice', { name: 'Mood', options, default: options[0]!.id })
  expect(withKind(choice, 'choices')).toEqual({ ...choice, kind: 'choices', default: undefined })
  expect(withKind(choice, 'number')).not.toHaveProperty('options')
  expect(withKind(choice, 'link')).toMatchObject({ kind: 'link', to: [], many: false })
  const running = newField('number', { name: 'Size', running: true })
  expect(withKind(running, 'text')).toMatchObject({ kind: 'text', running: true })
  expect(withKind(running, 'long_text')).not.toHaveProperty('running')
})

test('items move to where they are put', () => {
  expect(moved(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd'])
  expect(moved(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c'])
})

test('plurals are guessed', () => {
  const names = ['Song', 'Story', 'Day', 'Box', 'Dish ', 'Bus', '歌', '']
  expect(names.map(pluralOf)).toEqual(['Songs', 'Stories', 'Days', 'Boxes', 'Dishes', 'Buses', '歌', ''])
})
