import { expect, test } from 'vitest'
import { addressIn, placesFor } from '../../src/web/thrown/places.ts'

const field = (id: string, kind: string, more: object = {}) =>
  ({ id, name: id, kind, many: false, hidden: false, running: false, ...more }) as Parameters<typeof placesFor>[2][0]

test('a file goes to a field that holds several, or to an empty one when it comes alone', () => {
  const fields = [
    field('name', 'text'),
    field('photo', 'file'),
    field('papers', 'file', { many: true }),
    field('old', 'file', { hidden: true }),
    field('growth', 'file', { running: true }),
    field('site', 'url'),
  ]
  const values: Record<string, unknown> = { photo: [] }
  const parts = (kind: 'file' | 'url', count: number) =>
    placesFor(kind, count, fields, [], part => values[part]).map(each => each.part)
  expect(parts('file', 1)).toEqual(['photo', 'papers'])
  expect(parts('file', 2)).toEqual(['papers'])
  values.photo = ['f1']
  expect(parts('file', 1)).toEqual(['papers'])
  expect(parts('url', 1)).toEqual(['site'])
  values.site = 'https://example.com'
  expect(parts('url', 1)).toEqual([])
})

test("fields of the entry's own count too, and hold several files", () => {
  const extras = [
    ['extra.a', { name: 'Scans', kind: 'file', value: ['f1'] }],
    ['extra.b', { name: 'Shop', kind: 'url' }],
    ['extra.c', { name: 'Weights', kind: 'file', running: true }],
    ['extra.d', undefined],
  ] as const
  const found = (kind: 'file' | 'url', count: number) => placesFor(kind, count, [], extras, () => undefined)
  expect(found('file', 3)).toEqual([{ part: 'extra.a', name: 'Scans', many: true }])
  expect(found('url', 1)).toEqual([{ part: 'extra.b', name: 'Shop', many: false }])
})

test('only a web address on its own is taken for one', () => {
  expect(addressIn('  https://example.com/goats?id=1 \n')).toBe('https://example.com/goats?id=1')
  expect(addressIn('http://localhost:3000')).toBe('http://localhost:3000')
  expect(addressIn('see https://example.com')).toBeUndefined()
  expect(addressIn('javascript:alert(1)')).toBeUndefined()
  expect(addressIn('example.com')).toBeUndefined()
  expect(addressIn('Juniper')).toBeUndefined()
})
