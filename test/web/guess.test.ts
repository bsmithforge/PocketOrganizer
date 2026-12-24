import { expect, test } from 'vitest'
import { guessKind } from '../../src/web/entry/guess.ts'
import { inSentence } from '../../src/web/text/format.ts'

test('a field of its own takes its kind from the first value typed in it', () => {
  expect(guessKind('12.5')).toBe('number')
  expect(guessKind('-3')).toBe('number')
  expect(guessKind('2026-12-01')).toBe('date')
  expect(guessKind('https://example.com/vet')).toBe('url')
  expect(guessKind('www.example.com')).toBe('url')
  expect(guessKind('vet@example.com')).toBe('email')
  expect(guessKind('+44 20 7946 0958')).toBe('phone')
  expect(guessKind('Dr Ada Mensah')).toBe('text')
})

test('a code made of digits stays text, so that it keeps its noughts and isn\u2019t written as an amount', () => {
  expect(guessKind('981000123456')).toBe('text')
  expect(guessKind('007')).toBe('text')
})

test('a type in a sentence starts small, unless its name is in capitals', () => {
  expect(inSentence('Person')).toBe('person')
  expect(inSentence('DVD')).toBe('DVD')
  expect(inSentence('iPhone case')).toBe('iPhone case')
})
