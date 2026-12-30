import i18next from 'i18next'
import { beforeAll, expect, test, vi } from 'vitest'
import type { ImportCard } from '../../src/shared/imports.ts'
import { type Choices, changesIt, doneSays, said, valueSaid } from '../../src/web/bring/said.ts'
import en from '../../src/web/text/en.json' with { type: 'json' }

beforeAll(async () => {
  vi.stubGlobal('navigator', { languages: ['en-US'] })
  await i18next.init({
    lng: 'en',
    resources: { en: { translation: en } },
    interpolation: { escapeValue: false },
  })
})

const done = (more: object) =>
  doneSays(i18next.t, { added: 0, changed: 0, trashed: 0, types: 0, notices: [], ...more }, 'everything.zip', count =>
    count === 1 ? 'entry' : 'entries',
  )

test('what was brought in says the types it made too', () => {
  expect(done({ added: 10, types: 2 })).toBe('Added 10 entries and made 2 types, from everything.zip.')
  expect(done({ added: 1, types: 1 })).toBe('Added 1 entry and made 1 type, from everything.zip.')
  expect(done({ types: 1 })).toBe('Made 1 type, from everything.zip.')
  expect(done({ added: 3 })).toBe('Added 3 entries, from everything.zip.')
  expect(done({ added: 3, changed: 2, types: 1 })).toBe(
    'Added 3 entries, changed 2, and made 1 type, from everything.zip.',
  )
})

const none: Choices = { keep: {}, unknown: {}, trash: [], shape: {}, languages: true, past: {} }

test('a name can be anything, also one that every object has', () => {
  expect(said(none, 'goat', 'constructor')).toBe('keep')
  expect(said(none, 'constructor', 'name')).toBe('keep')
  const chosen: Choices = { ...none, unknown: { goat: Object.fromEntries([['toString', 'leave']]) } }
  expect(said(chosen, 'goat', 'toString')).toBe('leave')
})

test('an entry that only gains a name changes until the name is left out', () => {
  const unknown = [{ name: 'temperament', line: 3, kind: 'text' as const, value: 'calm' }]
  const card: ImportCard = { path: 'clover.md', is: 'changed', type: 'goat', title: 'Clover', unknown }
  expect(changesIt(card, none)).toBe(true)
  expect(changesIt(card, { ...none, unknown: { goat: { temperament: 'leave' } } })).toBe(false)
})

test('a value is said in words', () => {
  expect(valueSaid(['calm', 3, true])).toBe('calm, 3, and true')
  expect(valueSaid({ a: 1 })).toBe('{"a":1}')
})
