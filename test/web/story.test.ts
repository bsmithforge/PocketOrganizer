import { expect, test } from 'vitest'
import type { StoryItem } from '../../src/shared/story.ts'
import { together } from '../../src/web/log/together.ts'

const jo = { id: 'jo', name: 'Jo' }
const kim = { id: 'kim', name: 'Kim' }
const edit = (id: string, at: string, fields: string[], by = jo): StoryItem => ({ id, kind: 'edit', at, by, fields })

test('changes by the same person on the same day are one item', () => {
  const items: StoryItem[] = [
    edit('4', '2026-12-18T16:00:00.000Z', ['Vet']),
    edit('3', '2026-12-18T09:00:00.000Z', ['Enclosure', 'Vet']),
    // Someone else, or another day, or something in between, keeps them apart.
    edit('2', '2026-12-18T08:00:00.000Z', ['Born'], kim),
    { kind: 'note', item: { at: '2026-12-17T20:00:00.000Z' } } as unknown as StoryItem,
    edit('1', '2026-12-17T19:00:00.000Z', ['Name']),
    edit('0', '2026-12-16T19:00:00.000Z', ['Name']),
    { id: 'a', kind: 'edit', at: '2026-12-16T18:00:00.000Z', by: jo, fields: [], added: true },
  ]
  const shown = together(items, 'UTC')
  expect(shown.map(each => ('item' in each ? each.kind : `${each.id}${'fields' in each ? each.fields : ''}`))).toEqual([
    '4Enclosure,Vet',
    '2Born',
    'note',
    '1Name',
    '0Name',
    'a',
  ])
})

test('the day is the one where someone is looking', () => {
  const items = [edit('1', '2026-12-18T23:30:00.000Z', ['Vet']), edit('0', '2026-12-18T22:30:00.000Z', ['Born'])]
  expect(together(items, 'UTC')).toHaveLength(1)
  // In Paris the first was already on the next day.
  expect(together(items, 'Europe/Paris')).toHaveLength(2)
})
