import { expect, test } from 'vitest'
import { inSentence } from '../../src/web/text/format.ts'

test('a type is named in a sentence with a small letter, unless its name or its language wants a capital', () => {
  expect(inSentence('Song', 'en')).toBe('song')
  expect(inSentence('Blog post', 'en')).toBe('blog post')
  expect(inSentence('Évènement', 'fr')).toBe('évènement')
  expect(inSentence('DVD', 'en')).toBe('DVD')
  expect(inSentence('iPhone app', 'en')).toBe('iPhone app')
  expect(inSentence('Lied', 'de')).toBe('Lied')
  expect(inSentence('Lied', 'de-AT')).toBe('Lied')
  expect(inSentence('Ödland', 'en')).toBe('ödland')
  expect(inSentence('猫', 'ja')).toBe('猫')
})
