import { readdirSync, readFileSync } from 'node:fs'
import type { JSONContent } from '@tiptap/core'
import { describe, expect, test } from 'vitest'
import { openText, saveText } from '../../src/shared/text/blocks.ts'
import { blockFromEditor, meaning, parseMarkdown } from '../../src/shared/text/convert.ts'
import { splitFile } from '../../src/shared/text/file.ts'
import { textSchema } from '../../src/shared/text/schema.ts'

const folder = new URL('../content/', import.meta.url)
const files = readdirSync(folder)
  .filter(name => name.endsWith('.md'))
  .map(name => ({ name, file: readFileSync(new URL(name, folder), 'utf8') }))
  .map(({ name, file }) => ({ name, file, ...splitFile(file) }))

const copy = <T>(value: T): T => structuredClone(value)

/** What a document says, read from the editor and from saved Markdown. */
const inEditor = (doc: JSONContent) =>
  (doc.content ?? [])
    .map(blockFromEditor)
    .filter(node => node !== undefined)
    .map(node => meaning(node, new Map()))
const inMarkdown = (markdown: string) => {
  const { doc } = openText(markdown)
  return inEditor(doc)
}

const firstText = (node: JSONContent): JSONContent | undefined =>
  node.type === 'paragraph' || node.type === 'heading' || node.type === 'codeBlock'
    ? node
    : node.content?.map(firstText).find(found => found)

describe('files nobody edited', () => {
  test.each(files)('$name comes back identical', ({ file, fields, text }) => {
    expect(fields + saveText(text, openText(text).doc)).toBe(file)
  })
})

describe('editing one block', () => {
  test.each(files)('$name changes only that block', ({ text }) => {
    const { doc, blocks } = openText(text)
    blocks.forEach((block, i) => {
      const edited = copy(doc)
      const target = firstText(edited.content![i]!)
      if (block.locked || !target) return
      target.content = [...(target.content ?? []), { type: 'text', text: ' and more' }]

      const after = openText(saveText(text, edited))
      expect(after.blocks.length).toBe(blocks.length)
      after.blocks.forEach((now, j) => {
        expect(now.gap).toBe(blocks[j]!.gap)
        if (j !== i) expect(now.source).toBe(blocks[j]!.source)
      })
      expect(inEditor(after.doc)[i]).toEqual(inEditor(edited)[i])
      expect(after.blocks[i]!.source).toContain('and more')
    })
  })
})

describe('a changed block', () => {
  const textIn = (node: JSONContent): JSONContent | undefined =>
    node.type === 'text' ? node : node.content?.map(textIn).find(Boolean)
  /** The text saved after changing its first block. */
  const changed = (text: string, change: (block: JSONContent) => void) => {
    const edited = copy(openText(text).doc)
    change(edited.content![0]!)
    return saveText(text, edited)
  }
  const typed = (block: JSONContent, words: string) => {
    const found = (function find(node: JSONContent): JSONContent | undefined {
      return node.type === 'text' && node.text?.includes(words) ? node : node.content?.map(find).find(Boolean)
    })(block)!
    found.text = found.text!.replace(words, `${words}Q`)
  }

  test('keeps the words, lines and marks around the change as they were written', () => {
    const text = 'One line\nand _another_ [line][a]\nand https://example.com, \\[here].\n\n[a]: https://example.com/a'
    expect(changed(text, block => typed(block, 'another'))).toBe(text.replace('another', 'anotherQ'))
  })

  test('keeps the rows of a table with their spaces, so its columns may no longer line up', () => {
    const text = '| Name | Size  |\n| ---- | ----- |\n| Ox   | big   |\n| Cat  | small |'
    expect(changed(text, block => typed(block, 'Ox'))).toBe(text.replace('Ox', 'OxQ'))
    expect(changed(text, block => typed(block, 'small'))).toBe(text.replace('small', 'smallQ'))
  })

  test('keeps the items of a list, and a new item is written as the others are', () => {
    const text = '* one\n* two\n\n  more of two'
    expect(changed(text, block => typed(block, 'two'))).toBe('* one\n* twoQ\n\n  more of two')
    const add = (block: JSONContent) => block.content!.push(copy(block.content![0]!))
    expect(changed('* one\n* two', add)).toBe('* one\n* two\n* one')
    expect(changed('1. one\n2. two', add)).toBe('1. one\n2. two\n3. one')
    expect(changed('1. one\n1. two', add)).toBe('1. one\n1. two\n1. one')
  })

  test('keeps a heading underlined, as long as it was', () => {
    expect(changed('Title\n=====', block => typed(block, 'Title'))).toBe('TitleQ\n======')
    expect(changed('Part\n---', block => typed(block, 'Part'))).toBe('PartQ\n----')
  })

  test('is written as the editor writes it when what was kept would read differently', () => {
    const text = 'One _two_ three.'
    const bold = changed(text, block => {
      block.content = [{ type: 'text', text: 'One two three.', marks: [{ type: 'bold' }] }]
    })
    expect(bold).toBe('**One two three.**')
    expect(textIn(openText(bold).doc)?.marks).toEqual([{ type: 'bold' }])
  })
})

describe('what gets locked', () => {
  const locks = (markdown: string) => openText(markdown).blocks.map(block => block.locked)

  test.each([
    ['HTML', '<iframe src="https://example.com"></iframe>', 'html'],
    ['a comment', '<!-- hello -->', 'html'],
    ['a footnote', '[^1]: Note.\n\nText.[^1]', 'footnote'],
    ['an address for links', '[b]: https://example.com', 'address'],
    ['HTML around a break', 'a <u>b\\\nc</u>', 'html'],
    ['a mixed checklist', '- [ ] a\n- b', 'checklist'],
    ['a list item that starts with a heading', '- # a\n- b', 'list'],
    ['lines that belong to a template', '{% highlight %}\na_b\n{% endhighlight %}', 'code'],
    ['a block of maths', '$$\nx_1\n$$', 'code'],
    ['a custom box', ':::tip\nText\n:::', 'code'],
    ['a callout', '> [!NOTE]\n> Hi', 'code'],
  ])('%s', (_, markdown, reason) => {
    expect(locks(markdown)[0]).toBe(reason)
  })

  test.each([
    ['a linked image', '[![alt](a.png)](https://example.com)'],
    ['a reference link', '[a][b]\n\n[b]: https://example.com'],
    ['a bold link', '**[a](https://example.com)**'],
    ['code in a link', '[`a`](https://example.com)'],
    ['entities and symbols', '&copy; AT&T, a < b, 5 * 3, snake_case'],
    ['an escaped number', '1986\\. A year'],
    ['a deep list', '1. a\n   - b\n     1. c'],
    ['a loose list', '- a\n\n- b'],
    ['a table', '| a | b |\n|:-:|--:|\n| **1** | x \\| y |'],
    ['a shortcode', '{{< video "a_b" >}}'],
    ['maths in a sentence', 'So $x_1$ it is.'],
    ['a wiki link', 'See [[Some_page]].'],
    ['a price', 'It cost $5 and then $6.'],
    ['HTML in a sentence', 'Press <kbd>C</kbd>.'],
    ['a footnote in a sentence', 'Text.[^1]\n\n[^1]: Note.'],
  ])('not %s', (_, markdown) => {
    expect(locks(markdown)[0]).toBe('')
  })

  const pieces = (node: JSONContent): string[] =>
    node.type === 'piece' ? [node.attrs!.source] : (node.content ?? []).flatMap(pieces)

  test.each<[string, string, string[]]>([
    ['HTML', 'Press <kbd>C</kbd> and <kbd>V</kbd>.', ['<kbd>C</kbd>', '<kbd>V</kbd>']],
    ['a break', 'One<br>two<br/>three', ['<br>', '<br/>']],
    ['a comment', 'One <!-- two --> three', ['<!-- two -->']],
    ['a tag in a tag', 'a <b>b <b>c</b> <i>d</i></b> e', ['<b>b <b>c</b> <i>d</i></b>']],
    ['formatting in a tag', 'a <u>b **c** [d](https://e.test)</u>', ['<u>b **c** [d](https://e.test)</u>']],
    ['a tag over two lines', '> a <u>b\n> c</u>', ['<u>b c</u>']],
    ['one that never ends', 'a <b>c', ['<b>']],
    ['inside bold text', '**a <u>b</u>**', ['<u>b</u>']],
    ['footnotes', 'a[^1] *b[^note]*\n\n[^1]: A\n\n[^note]: B', ['[^1]', '[^note]']],
    ['in a list and a table', '- a <u>b</u>\n\n| a[^1] |\n| - |\n| <br> |\n\n[^1]: A', ['<u>b</u>', '[^1]', '<br>']],
  ])('only a piece of a sentence: %s', (_, markdown, expected) => {
    const { doc } = openText(markdown)
    expect(pieces(doc)).toEqual(expected)
    // The words around it can be changed.
    doc.content!.forEach(node => {
      const target = node.type === 'locked' ? undefined : firstText(node)
      target?.content?.unshift({ type: 'text', text: 'New: ' })
    })
    const saved = saveText(markdown, doc)
    expect(saved).toContain('New: ')
    expect(pieces(openText(saved).doc)).toEqual(expected)
  })

  test('a locked block keeps its text wherever it is moved', () => {
    const text = 'One.\n\n<b>\n  odd\n</b>\n\nTwo.\n'
    const { doc } = openText(text)
    doc.content!.reverse()
    expect(saveText(text, doc)).toBe('Two.\n\n<b>\n  odd\n</b>\n\nOne.\n')
  })
})

const text = (value: string, ...marks: string[]): JSONContent =>
  marks.length ? { type: 'text', text: value, marks: marks.map(type => ({ type })) } : { type: 'text', text: value }
const linked = (value: string, href: string, ...marks: string[]): JSONContent => ({
  type: 'text',
  text: value,
  marks: [{ type: 'link', attrs: { href } }, ...marks.map(type => ({ type }))],
})
const block = (type: string, ...content: JSONContent[]): JSONContent => ({ type, content })
const paragraph = (...content: JSONContent[]) => block('paragraph', ...content)
const item = (...content: JSONContent[]) => block('listItem', ...content)
const reopens = (...content: JSONContent[]) => {
  const saved = saveText('', { type: 'doc', content })
  expect(inMarkdown(saved), saved).toEqual(inEditor({ content }))
  expect(
    openText(saved).blocks.filter(each => each.locked),
    saved,
  ).toEqual([])
  return saved
}

describe('writing in the editor', () => {
  test.each([
    '1986. A year',
    '1) x',
    '# hi',
    '- hi',
    '+ hi',
    '* hi',
    '> hi',
    '---',
    '===',
    '```',
    '~~~ a',
    '| a | b |',
    'a | b',
    '[x] y',
    '[ ] y',
    '*',
    '**',
    '_a_',
    'a_b_c',
    'back\\slash',
    'end\\',
    '[ref]: /x',
    '&copy; &lt;',
    '&',
    '<b>x</b>',
    '<!-- c -->',
    'a  b',
    '[a](b)',
    '![a](b)',
    '`tick`',
    '``',
    '~~x~~',
    'a*b*c',
    '1.',
    'a ** b',
    ':::',
    '~',
    '!',
    '[',
    ']',
    'a:b',
    'x\u00a0y',
    '«\u202fa\u202f»',
  ])('plain text stays plain: %s', value => {
    reopens(paragraph(text(value)))
    reopens(paragraph(text('before')), paragraph(text(value)), paragraph(text('after')))
    reopens(paragraph(text('line one'), { type: 'hardBreak' }, text(value)))
    reopens(block('bulletList', item(paragraph(text(value)))))
    reopens({ type: 'heading', attrs: { level: 2 }, content: [text(value)] })
    reopens(block('blockquote', paragraph(text(value))))
    reopens(
      block(
        'table',
        block('tableRow', block('tableHeader', paragraph(text(value)))),
        block('tableRow', block('tableCell', paragraph(text(value)))),
      ),
    )
  })

  const piece = (source: string, reason = 'html'): JSONContent => ({ type: 'piece', attrs: { source, reason } })

  // Words next to a piece can be deleted. Left at the start of a block, a comment or <div> would begin an HTML block.
  test.each(['<!-- c -->', '<div>x</div>', '<details>', '<pre>', '<br>', '<u>', '</u>'])(
    'a piece at the start of a block or a line stays in its sentence: %s',
    source => {
      const sentence = [piece(source), text(' b')]
      reopens(paragraph(...sentence))
      reopens(paragraph(piece(source)))
      reopens(paragraph(text('a'), { type: 'hardBreak' }, ...sentence))
      reopens(block('bulletList', item(paragraph(...sentence))))
      reopens(block('blockquote', paragraph(...sentence)))
    },
  )

  // A line that follows a break is also the start of a line.
  test('a piece after a break stays in its sentence', () => {
    for (const source of ['<div>x</div>', '<!-- c -->', '<br>', '<u>'])
      reopens(paragraph(text('a'), { type: 'hardBreak' }, piece(source), text(' b')))
  })

  // Some HTML only starts a block when nothing comes before it, and after a line of words it stays in the sentence.
  test('a piece after a break gets no guard when it cannot start a block there', () => {
    const saved = reopens(paragraph(text('a'), { type: 'hardBreak' }, piece('<u>x</u>'), text(' w')))
    expect(saved).toBe('a\\\n<u>x</u> w\n')
  })

  test('the start of a line is guarded in headings, cells, tasks and quotes too', () => {
    const words = [piece('<div>x</div>'), text(' b')]
    reopens(block('heading', ...words))
    reopens(block('blockquote', block('blockquote', paragraph(...words))))
    reopens(block('taskList', block('taskItem', paragraph(...words))))
    reopens(block('orderedList', item(paragraph(...words))))
    reopens(
      block(
        'table',
        block('tableRow', block('tableHeader', paragraph(text('h')))),
        block('tableRow', block('tableCell', paragraph(piece('<!-- c -->'), text(' b')))),
      ),
    )
  })

  test('two pieces in a row, and a piece inside bold text or a link, keep to their sentence', () => {
    reopens(paragraph(piece('<div>x</div>'), piece('<div>y</div>'), text(' b')))
    reopens(paragraph(piece('<u>'), piece('</u>')))
    reopens(paragraph({ ...piece('<div>x</div>'), marks: [{ type: 'bold' }] }, text(' b', 'bold')))
    const marks = [{ type: 'link', attrs: { href: 'https://x.test' } }]
    reopens(paragraph({ ...piece('<div>x</div>'), marks }, { ...text(' b'), marks }))
  })

  test('a footnote marker followed by words stays a marker, not a note', () => {
    const before = 'A.[^1]\n\n[^1]: Note.\n'
    const { doc } = openText(before)
    doc.content![0]!.content = [piece('[^1]', 'footnote'), text(': words')]
    const saved = saveText(before, doc)
    const after = openText(saved)
    expect(after.blocks.map(each => each.locked)).toEqual(['', 'footnote'])
    expect(after.blocks[1]!.source).toBe('[^1]: Note.')
    expect(JSON.stringify(after.doc.content![0])).toContain(': words')
    expect(saveText(saved, after.doc)).toBe(saved)
  })

  // The space that guards a piece is not part of the text, so a real one is kept and nothing grows.
  test('a guarded line is saved the same each time, and what looks like the guard is not lost', () => {
    for (const lead of [text('&#32;'), text(' '), text('&#x20;')]) {
      const saved = reopens(paragraph(lead, piece('<div>x</div>'), text(' b')))
      expect(saveText(saved, openText(saved).doc)).toBe(saved)
    }
    const saved = reopens(paragraph(piece('<div>x</div>'), text(' b')))
    expect(saved).toContain('&#x20;<div>')
    expect(saveText(saved, openText(saved).doc)).toBe(saved)
    // Opening leaves the guard out, so that it is never part of the words.
    expect(openText(saved).doc.content![0]!.content![0]!.type).toBe('piece')
  })

  const empty = () => paragraph()
  const task = (checked: boolean, ...content: JSONContent[]) => ({ type: 'taskItem', attrs: { checked }, content })
  const list = (type: string, attrs: object, ...items: JSONContent[]) => ({ type, attrs, content: items })

  test.each([
    ['only item', [[]]],
    ['first item', [[], ['b']]],
    ['middle item', [['a'], [], ['c']]],
    ['last item', [['a'], []]],
    ['spaces only', [['a'], [' '], ['c']]],
  ])('an empty list item stays empty: %s', (_, items) => {
    const words = (each: string[]) => (each.length ? [paragraph(text(each[0]!))] : [empty()])
    // A list of one item has nothing that could be loose.
    for (const loose of items.length > 1 ? [false, true] : [false]) {
      const saved = reopens(
        list('bulletList', { loose }, ...items.map(each => item(...words(each)))),
        paragraph(text('end')),
      )
      expect(saveText(saved, openText(saved).doc), 'twice').toBe(saved)
    }
    for (const checked of [false, true]) {
      const saved = reopens(list('taskList', { loose: false }, ...items.map(each => task(checked, ...words(each)))))
      expect(saveText(saved, openText(saved).doc), 'twice').toBe(saved)
    }
    const saved = reopens(list('orderedList', { loose: false, start: 1 }, ...items.map(each => item(...words(each)))))
    expect(saveText(saved, openText(saved).doc), 'twice').toBe(saved)
  })

  test('an empty checklist item is written with a guard, a bullet is not', () => {
    const tasks = list('taskList', { loose: false }, task(false, empty()), task(true, empty()))
    expect(reopens(tasks)).toBe('- [ ] &#x20;\n- [x] &#x20;\n')
    // The guard is not words: the item opens empty.
    const paragraphs = openText('- [ ] &#x20;\n- [x] &#x20;\n').doc.content![0]!.content!.map(each => each.content![0]!)
    expect(paragraphs).toEqual(
      [{ type: 'paragraph' }, { type: 'paragraph' }].map(each => expect.objectContaining(each)),
    )
    expect(paragraphs.map(each => each.content)).toEqual([undefined, undefined])
    expect(reopens(list('bulletList', { loose: false }, item(empty()), item(empty())))).toBe('-\n-\n')
  })

  test('a list can be under an item that starts with nothing', () => {
    const inner = (type: string) =>
      type === 'taskList'
        ? list('taskList', { loose: false }, task(false, paragraph(text('x'))))
        : list(type, { loose: false, start: 1 }, item(paragraph(text('x'))))
    for (const outer of ['bulletList', 'orderedList', 'taskList'])
      for (const nested of ['bulletList', 'orderedList', 'taskList']) {
        const content = [empty(), inner(nested)]
        const first = outer === 'taskList' ? task(false, ...content) : item(...content)
        const saved = reopens(
          list(outer, { loose: false, start: 1 }, first, outer === 'taskList' ? task(true, empty()) : item(empty())),
        )
        expect(saveText(saved, openText(saved).doc), `${outer} ${nested}`).toBe(saved)
      }
  })

  test('a start that Markdown reads as a sentence gets no guard', () => {
    for (const source of ['<u>x</u>', '<span>x</span>', '<kbd>C</kbd>', '<b>', '<a href="x">y</a>']) {
      const saved = reopens(paragraph(piece(source), text(' words')))
      expect(saved, source).toBe(`${source} words\n`)
    }
  })

  test('code formatting over an image or a piece is dropped', () => {
    const marks = [{ type: 'code' }]
    const image = { type: 'image', attrs: { src: 'a.png', alt: 'x' }, marks }
    expect(saveText('', { type: 'doc', content: [paragraph(text('a '), image)] })).toBe('a ![x](a.png)\n')
    const kept = saveText('', { type: 'doc', content: [paragraph({ ...piece('<kbd>C</kbd>'), marks }, text(' b'))] })
    expect(kept).toBe('<kbd>C</kbd> b\n')
  })

  test.each(['http://x.test', 'www.x.test', 'me@x.test'])('a plain web address becomes a link: %s', value => {
    const saved = saveText('', { content: [paragraph(text(value))] })
    const [inline] = openText(saved).doc.content![0]!.content!
    expect(inline!.text).toBe(value)
    expect(inline!.marks![0]!.type).toBe('link')
  })

  test.each<[string, JSONContent[]]>([
    ['mid-word', [text('a'), text('b', 'bold'), text('c')]],
    ['around brackets', [text('a'), text('(b)', 'bold'), text('c')]],
    ['overlapping', [text('a', 'bold'), text('b', 'bold', 'italic'), text('c', 'italic')]],
    ['overlapping three ways', [text('a', 'bold'), text('b', 'bold', 'strike'), text('c', 'strike', 'italic')]],
    ['touching', [text('a', 'bold'), text('b', 'italic'), text('c', 'bold')]],
    ['with code', [text('a', 'bold'), text('b', 'bold', 'code'), text('c')]],
    ['code holding a tick', [text('a`b', 'code'), text('``', 'code')]],
    ['a partly bold link', [linked('x', 'https://x.test', 'bold'), linked('y', 'https://x.test')]],
    ['two links touching', [linked('x', 'https://x.test'), linked('y', 'https://y.test')]],
    ['an awkward address', [linked('x', 'https://x.test/a_(b) c')]],
    ['bold across a break', [text('a', 'bold'), { type: 'hardBreak' }, text('b', 'bold')]],
  ])('formatting survives: %s', (_, content) => {
    reopens(paragraph(...content))
  })

  test('spaces at the edge of bold text move outside it', () => {
    expect(saveText('', { content: [paragraph(text('a '), text(' b ', 'bold'), text('c'))] })).toBe('a  **b** c\n')
    expect(saveText('', { content: [paragraph(text('a'), text(' ', 'bold'), text('c '))] })).toBe('a c\n')
  })

  test('a second paragraph in a list item stays in it', () => {
    reopens(block('bulletList', item(paragraph(text('a')), paragraph(text('b'))), item(paragraph(text('c')))))
    reopens(
      block(
        'bulletList',
        item(paragraph(text('a')), block('bulletList', item(paragraph(text('b')))), paragraph(text('c'))),
      ),
    )
  })

  test('lists side by side stay apart', () => {
    reopens(block('bulletList', item(paragraph(text('a')))), block('bulletList', item(paragraph(text('b')))))
    reopens(block('orderedList', item(paragraph(text('a')))), block('orderedList', item(paragraph(text('b')))))
    reopens(block('bulletList', item(paragraph(text('a')))), block('codeBlock', text('b')))
  })

  test('three lists in a row stay apart, however they were written', () => {
    for (const marks of ['---', '-*-', '**-', '-**', '+*+']) {
      const before = [...marks].map(mark => `${mark} a`).join('\n\nbetween\n\n')
      const { doc } = openText(before)
      doc.content = doc.content!.filter(node => node.type === 'bulletList')
      expect(inMarkdown(saveText(before, doc)).length).toBe(3)
    }
  })

  test('lists stay apart when what was between them is deleted', () => {
    const before = '- a\n\nbetween\n\n- b\n'
    const { doc } = openText(before)
    doc.content!.splice(1, 1)
    const saved = saveText(before, doc)
    expect(inMarkdown(saved)).toEqual(inEditor(doc))
  })

  test('code can hold anything', () => {
    reopens(block('codeBlock', text('```\nx\n```\n\n~~~')))
    reopens(block('codeBlock', text('  indented\n\n\nend  ')))
    reopens(block('bulletList', item(paragraph(text('a')), block('codeBlock', text('x\n\ny')))))
  })

  test('an address kept elsewhere is written in when it is deleted', () => {
    const before = 'See [a][b].\n\n[b]: https://example.com\n'
    const { doc } = openText(before)
    doc.content!.pop()
    expect(saveText(before, doc)).toBe('See [a](https://example.com).\n')
  })

  test('an empty document saves as nothing', () => {
    expect(saveText('', openText('').doc)).toBe('')
    expect(saveText('Hi.\n', { type: 'doc', content: [{ type: 'paragraph' }] })).toBe('')
  })
})

describe('random edits', () => {
  // The same numbers every time, so that a failure can be repeated.
  const random = (seed: number) => () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return seed / 0x7fffffff
  }
  // The marker of a footnote is only plain text in a file without that footnote.
  const pool = files
    .flatMap(({ text: each }) => openText(each).doc.content!)
    .filter(node => node.type !== 'locked' && !JSON.stringify(node).includes('"reason":"footnote"'))

  test.each(files)('$name says the same after saving', ({ text: original }) => {
    const next = random(original.length + 1)
    const pick = (length: number) => Math.floor(next() * length)
    for (let round = 0; round < 40; round++) {
      const doc = copy(openText(original).doc)
      const nodes = doc.content!
      for (let edits = 0; edits < 3; edits++) {
        const at = pick(nodes.length)
        const choice = pick(4)
        // Markers such as [^1] turn into plain text without their note, so notes stay.
        if (choice === 0 && !nodes[at]?.attrs?.source?.startsWith('[')) nodes.splice(at, 1)
        if (choice === 1) {
          const added = copy(pool[pick(pool.length)]!)
          nodes.splice(at, 0, { ...added, attrs: { ...added.attrs, block: null } })
        }
        if (choice === 2 && nodes[at]) nodes.splice(pick(nodes.length), 0, ...nodes.splice(at, 1))
        if (choice === 3 && nodes[at]) nodes.splice(at, 0, copy(nodes[at]))
      }
      const saved = saveText(original, doc)
      // Two locked lists side by side can't be kept apart without changing one, so they join.
      const lockedList = (node?: JSONContent) =>
        node?.type === 'locked' && /^([-*+]|\d+[.)])\s/.test(node.attrs!.source)
      const joined = nodes.some((node, i) => lockedList(node) && lockedList(nodes[i + 1]))
      if (joined) for (const node of nodes) expect(saved).toContain(node.type === 'locked' ? node.attrs!.source : '')
      else expect(inMarkdown(saved), saved).toEqual(inEditor(doc))
    }
  })
})

test('the editor accepts every document', () => {
  for (const { text: each } of files) textSchema.nodeFromJSON(openText(each).doc).check()
})

test('reading the parser directly agrees with opening', () => {
  const tree = parseMarkdown('# A\n\nB *c*\n')
  expect(tree.children.map(node => meaning(node, new Map()))).toEqual(inMarkdown('# A\n\nB *c*\n'))
})
