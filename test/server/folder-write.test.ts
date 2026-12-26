// How a changed file of a folder is written: the values at the top in YAML and TOML, lines of HTML before its first
// heading, and the check that what the merge wrote reads as the text now does.

import { expect, test } from 'vitest'
import { changeTop } from '../../src/server/markdown/folder-top.ts'
import { checkedMerge } from '../../src/shared/text/by-block.ts'
import { onBothEngines } from './engines.ts'
import { broughtIn, linesChanged, text } from './folder-again-tools.ts'

test('taking a name out of TOML never takes a line out of another value', () => {
  const escaped = 'desc = """\nfirst \\"""\ntitle = "secret line"\n"""\ntitle = "Real"\n'
  expect(changeTop(escaped, 'toml', [{ name: 'title', out: undefined }])).toBe(
    'desc = """\nfirst \\"""\ntitle = "secret line"\n"""\n',
  )
  // Up to two quotes before the end are words of their own.
  const quoted = 'desc = """says "a"""""\ntitle = "x"\nweight = 2\n'
  expect(changeTop(quoted, 'toml', [{ name: 'title', out: undefined }])).toBe('desc = """says "a"""""\nweight = 2\n')
  const literal = "desc = '''\nno \\'''\ntitle = 'y'\n"
  expect(() => changeTop(literal, 'toml', [{ name: 'title', out: undefined }])).not.toThrow()
})

test('changing a YAML list keeps the comments between its items', () => {
  const inside = 'tags:\n  - one\n  # about two\n  - two\n  - three\nother: x\n'
  expect(changeTop(inside, 'yaml', [{ name: 'tags', out: ['one', 'two', 'four'] }])).toBe(
    'tags:\n  - one\n  # about two\n  - two\n  - four\nother: x\n',
  )
  expect(changeTop(inside, 'yaml', [{ name: 'tags', out: ['one'] }])).toBe('tags:\n  - one\n  # about two\nother: x\n')
})

test('a merged block that reads otherwise than the text now is written again, and the rest stays', () => {
  const was = 'A\n\nb\n'
  const wanted = 'A\n\n**b**\n'
  expect(checkedMerge('# Title\n\nA\n\n**b*\n', { original: `# Title\n\n${was}`, was, wanted })).toBe(
    '# Title\n\nA\n\n**b**\n',
  )
  expect(checkedMerge('# Title\n\nA\n\nQb\n', { original: `# Title\n\n${was}`, was, wanted: 'A\n\nQb\n' })).toBe(
    '# Title\n\nA\n\nQb\n',
  )
})

onBothEngines('a page written back', db => {
  test('with lines of HTML before its heading has them once, before the heading, when they change', async () => {
    const book = await broughtIn(db(), 'plain-rust-book')
    const path = 'ch06-02-match.md'
    const was = text(book.files.get(path))
    const listed = (await book.owner.ask('GET', `/entries?type=${book.type.id}&limit=100`)).json.items
    const anchor = 'the-match-control-flow-operator'
    let shown: { id: string; marker: string; values: Record<string, unknown> } | undefined
    for (const { id } of listed) {
      const entry = (await book.owner.ask('GET', `/entries/${id}`)).json
      if (Object.values(entry.values).some(value => String(value).includes(anchor))) shown = entry
    }
    const key = Object.keys(shown!.values).find(each => String(shown!.values[each]).includes(anchor))!
    const words = String(shown!.values[key]).replace(anchor, 'match')
    await book.change(shown!, { [key]: words })
    const now = (await book.written()).get(path)
    expect(linesChanged(was, now)).toEqual([[3, '<a id="the-match-control-flow-operator"></a>', '<a id="match"></a>']])
  })
})
