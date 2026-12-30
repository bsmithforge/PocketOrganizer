// How one file of a folder brought as it is is read: its first heading, its [[wikilinks]] and its TOML, each with a
// short made-up text for the one rule it shows. The real folders are in import-folders.test.ts.

import { expect, test } from 'vitest'
import { hasWikiLinks, headingKey, headingOf, topOf, wikiLinksIn } from '../../src/server/markdown/folder.ts'

test('[[wikilinks]] inside code are only words, and say nothing about how the folder links', () => {
  expect(hasWikiLinks('See [[Japan Trip]].')).toBe(true)
  expect(hasWikiLinks('Written as `[[Name]]` in notes apps.')).toBe(false)
  expect(hasWikiLinks('```\n[[Name]]\n```\n')).toBe(false)
  const known = new Map([['Japan Trip', 'a5e2a0f4-0000-4000-8000-000000000001']])
  expect(wikiLinksIn('See [[Japan Trip#Day One|the first day]] and `[[Japan Trip]]`.', known)).toBe(
    'See [the first day](entry:a5e2a0f4-0000-4000-8000-000000000001#day-one) and `[[Japan Trip]]`.',
  )
  // One to a note that doesn't come in, or a picture, stays as it was written.
  expect(wikiLinksIn('[[Elsewhere]] and ![[otter.png]]', known)).toBe('[[Elsewhere]] and ![[otter.png]]')
})

test('the first heading names a page, also after an anchor, which stays in its text', () => {
  expect(headingOf('<a id="top"></a>\n# Hello\n\nWorld\n')).toMatchObject({
    title: 'Hello',
    before: '<a id="top"></a>',
    rest: 'World\n',
  })
  expect(headingOf('Words first\n# Later\n')).toBeUndefined()
  expect(headingKey('Keeping it light, and safe!')).toBe('keeping-it-light-and-safe')
})

test('TOML at the top is read as YAML is, with the line of each value', () => {
  const { format, top, problems } = topOf("+++\ntitle = 'Post 1'\ndraft = false\ntags = ['red']\n+++\n\nText\n")
  expect([format, problems]).toEqual(['toml', []])
  expect(top.is === 'names' && top.pairs.map(each => [each.name, each.line])).toEqual([
    ['title', 2],
    ['draft', 3],
    ['tags', 4],
  ])
  const wrong = topOf('+++\ntitle = \n+++\n')
  expect(wrong.problems[0]).toMatchObject({ line: 2 })
})
