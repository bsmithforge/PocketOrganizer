// Reading the top of a file that anyone could have written, and writing values that read back the same.

import { describe, expect, test } from 'vitest'
import { readEntry } from '../../src/server/markdown/form.ts'
import { ownShape } from '../../src/server/markdown/shape.ts'
import { names, plainOf, readTop, writeTop } from '../../src/server/markdown/yaml.ts'

const problemsOf = (text: string) => readTop(text).problems.map(each => [each.line, each.message])

describe('reading the top of a file', () => {
  test('reads YAML 1.2, where "yes", "no" and "on" are words', () => {
    const { top, problems } = readTop('a: yes\nb: no\nc: on\nd: 012\ne: 1.0\nf: true\ng: null\nh: 2026-12-01\n')
    expect(problems).toEqual([])
    expect(plainOf(top)).toEqual([
      ['a', 'yes'],
      ['b', 'no'],
      ['c', 'on'],
      ['d', 12],
      ['e', 1],
      ['f', true],
      ['g', null],
      ['h', '2026-12-01'],
    ])
  })

  test('refuses values that name or bring in others, which can grow without end', () => {
    const laughs = ['a: &a [x, x]', 'b: &b [*a, *a]', 'c: &c [*b, *b]', 'd: [*c, *c]'].join('\n')
    expect(problemsOf(laughs)).toEqual([
      [1, 'Each value is written out where it is used. "&" names one.'],
      [2, 'Each value is written out where it is used. "&" names one.'],
      [3, 'Each value is written out where it is used. "&" names one.'],
      [4, 'Each value is written out where it is used. "*" names another.'],
      [4, 'Each value is written out where it is used. "*" names another.'],
    ])
    expect(problemsOf('base: { a: 1 }\nother:\n  <<: { a: 2 }\n')).toEqual([
      [3, 'Each value is written out where it is used. "<<" brings in others.'],
    ])
  })

  test('refuses tags that could mean something to another program', () => {
    expect(problemsOf('a: !!js/function "function () {}"\nb: !custom x\nc: !!binary aGVsbG8=\nd: !!str 12\n')).toEqual([
      [1, '"tag:yaml.org,2002:js/function" means nothing here. Write the value without it.'],
      [2, '"!custom" means nothing here. Write the value without it.'],
      [3, '"tag:yaml.org,2002:binary" means nothing here. Write the value without it.'],
    ])
  })

  test('refuses names that would change how every object behaves', () => {
    for (const name of ['__proto__', 'constructor', 'prototype'])
      expect(problemsOf(`a:\n  ${name}: { polluted: true }\n`)).toEqual([[2, `"${name}" can't be a name.`]])
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  test('refuses names twice, several documents, directives, tabs and too many levels', () => {
    expect(problemsOf('a: 1\nb: 2\na: 3\n')).toEqual([[3, 'This name is there twice.']])
    expect(problemsOf('a: 1\n---\nb: 2\n')).toEqual([[2, 'Only one set of fields can be at the top.']])
    expect(problemsOf('%YAML 1.1\n---\na: yes\n')).toEqual([
      [1, 'Lines such as "%YAML" or "---" have no place inside the fields.'],
    ])
    expect(problemsOf('a:\n\t- b\n')[0]?.[1]).toBe('Lines start with spaces here, not tabs.')
    expect(problemsOf(`a: ${'['.repeat(30)}${']'.repeat(30)}\n`)).toEqual([[1, 'This goes too many levels deep.']])
    expect(problemsOf(`a: ${'['.repeat(100_000)}`)).not.toEqual([])
  })

  test('finds names twice at every level, and in a file with thousands of them', () => {
    const twice = 'This name is there twice.'
    expect(problemsOf('a: 1\n"a": 2\nb: { x: 1, x: 2 }\nc:\n  - y: 1\n    y: 2\n')).toEqual([
      [2, twice],
      [3, twice],
      [6, twice],
    ])
    const many = Array.from({ length: 20_000 }, (_, i) => `a${i}: 1`)
    expect(problemsOf([...many, 'a7: 2', ''].join('\n'))).toEqual([[20_001, twice]])
  })

  test('says what a placeholder of a template is, wherever it stands, and how to keep it', () => {
    const left = (text: string) =>
      `"${text}" is a placeholder that a template fills in, not a value. Put quotes around it to keep it as text.`
    expect(problemsOf('created: {{date:YYYY-MM-DD}}\ntitle: {{title}}\n')).toEqual([
      [1, left('{{date:YYYY-MM-DD}}')],
      [2, left('{{title}}')],
    ])
    expect(problemsOf('tags:\n  - {{tag}}\nalso: [{{more}}, b]\n')).toEqual([
      [2, left('{{tag}}')],
      [3, left('{{more}}')],
    ])
    // Two of them on a line make what comes after unreadable too, which nobody needs to hear about.
    expect(problemsOf('created: {{date}} {{time}}\ntitle: A\ntags: []\n')).toEqual([[1, left('{{date}} {{time}}')]])
    expect(plainOf(readTop('created: "{{date}}"\nabout: on {{date}}\n').top)).toEqual([
      ['created', '{{date}}'],
      ['about', 'on {{date}}'],
    ])
    expect(problemsOf('{ a: 1 }: 2\n')).toEqual([[1, 'A name is a word or a few, followed by ":".']])
  })

  test('refuses names that are not words, and a top that is not names', () => {
    expect(problemsOf('[a]: 1\n? |\n  b\n: 2\n')).toEqual([
      [1, 'A name is a word or a few, followed by ":".'],
      [2, 'A name is a word or a few, followed by ":".'],
    ])
    expect(problemsOf('- a\n- b\n')).toEqual([[1, 'The top holds names, each with a value.']])
  })

  test('refuses a file larger than 1 MB, before reading any of it', () => {
    const type = { fields: [], key: 'x' } as never
    const large = `---\na: ${'é'.repeat(600_000)}\n---\n`
    expect(readEntry(large, { shape: ownShape, type }).problems).toEqual([
      { code: 'too_large', most: 1, message: 'A file can be up to 1 MB.' },
    ])
  })
})

describe('writing the top of a file', () => {
  const tricky = [
    ...['yes', 'no', 'on', 'off', 'true', 'False', 'null', '~', '', ' ', '012', '1e3', '.5', '0x1F', '.inf', '-.NaN'],
    ...['- a', ': a', 'a: b', 'a #b', '#a', '[a]', '{a}', '&a', '*a', '!a', '%a', '@a', '`a', '|', '>', '"a"', "'a'"],
    ...['a\nb', 'a\n\nb', 'a\n', '\na', ' a\nb', 'a\tb', 'tab\t', 'line\r\nend', 'é ü 日本 🐐', '\u0007bell', '\u2028'],
    ...['2026-12-01', '2026-12-01 10:00', '12:30', 'https://a.example/x?y=1#z', '---', '...', '? a', 'a, b'],
  ]
  test('every word reads back as itself, alone, in a list and in a list of names', () => {
    for (const word of tricky) {
      const written = writeTop(
        names([
          ['a', word],
          ['b', [word, 'x']],
          ['c', [names([['d', word]])]],
        ]),
      )
      const { top, problems } = readTop(written)
      expect([word, problems]).toEqual([word, []])
      expect([word, plainOf(top)]).toEqual([
        word,
        [
          ['a', word],
          ['b', [word, 'x']],
          ['c', [[['d', word]]]],
        ],
      ])
    }
  })

  test('a log longer than a file may bring in can still be taken out', () => {
    const notes = Array.from({ length: 60_000 }, (_, i) =>
      names([
        ['at', '2026-01-01'],
        ['text', `Note ${i}`],
      ]),
    )
    const written = writeTop(names([['log', notes]]))
    expect(written).toContain('- { at: 2026-01-01, text: Note 59999 }')
    expect(readTop(written).problems).toHaveLength(1)
  })

  test('numbers and toggles stay what they are', () => {
    const written = writeTop(
      names([
        ['a', 12],
        ['b', 4.5],
        ['c', -0.25],
        ['d', true],
        ['e', false],
        ['f', 1e21],
      ]),
    )
    expect(plainOf(readTop(written).top)).toEqual([
      ['a', 12],
      ['b', 4.5],
      ['c', -0.25],
      ['d', true],
      ['e', false],
      ['f', 1e21],
    ])
  })
})
