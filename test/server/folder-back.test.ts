// Folders written back in their own shape, with the real sample folders and this project's docs: each file comes back
// exactly when nothing changed, and a letter typed into each entry changes nothing outside its line.

import type { JSONContent } from '@tiptap/core'
import { expect, test } from 'vitest'
import { openText, saveText } from '../../src/shared/text/blocks.ts'
import { gapsBetween } from '../../src/shared/text/merge.ts'
import { setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { sampleFiles, samplesTried } from './folder-samples.ts'
import { dropped, personOf, writtenBack, zipOf } from './folder-tools.ts'

const firstText = (node: JSONContent): JSONContent | undefined =>
  node.type === 'text' ? node : node.content?.map(firstText).find(Boolean)

/**
 * The text with a letter typed into one block that can be changed, saved as the editor saves it. The block is the one
 * in the middle, so that lists, tables, quotes and links are typed into as well as first paragraphs.
 */
function typedInto(text: string) {
  const opened = openText(text)
  const doc = structuredClone(opened.doc)
  const blocks = (doc.content ?? []).filter(
    each => each.type !== 'locked' && each.type !== 'codeBlock' && firstText(each),
  )
  const block = blocks[Math.floor(blocks.length / 2)]
  if (!block) return undefined
  const node = firstText(block)!
  node.text = `Q${node.text}`
  return saveText(text, doc)
}

/**
 * How many characters differ outside the line where the letter went, and whether only the letter differs. Typed into
 * the words of a wikilink, the letter also gives the link those words, as `[[Name|Qname]]`, which is still that line.
 */
function changedOutside(was: string, now: string) {
  const gaps = gapsBetween(was, now)
  const letter = gaps.find(gap => gap.text.includes('Q'))
  if (!letter) return { outside: Math.max(was.length, now.length), only: false }
  const start = was.lastIndexOf('\n', letter.from - 1) + 1
  const end = was.indexOf('\n', letter.from) < 0 ? was.length : was.indexOf('\n', letter.from)
  const outside = gaps
    .filter(gap => gap.to < start || gap.from > end)
    .reduce((sum, gap) => sum + Math.max(gap.to - gap.from, gap.text.length), 0)
  return { outside, only: gaps.length === 1 && letter.from === letter.to && letter.text === 'Q' }
}

const measured: Record<string, unknown>[] = []

onBothEngines('folders written back', db => {
  test.each(samplesTried)(
    '$folder comes back exactly, and a one-line change changes only that line',
    async sample => {
      const place = await setUpInstall(db())
      const files = sampleFiles(sample)
      const preview = await dropped(place, place.owner, await zipOf(files, sample.name))
      await place.owner.ask('POST', `/imports/${preview.id}`, { marker: preview.marker, languages: true })
      const person = await personOf(db(), place.owner)

      const before = await writtenBack(db(), person)
      const exact = [...before.out].filter(([path, text]) => files.get(path)?.equals(Buffer.from(text)))
      const markdown = [...files.keys()].filter(each => /\.(md|mdx|markdown)$/i.test(each))
      expect(before.out.size).toBe(markdown.length - sample.unreadable)
      expect(exact.map(([path]) => path)).toEqual([...before.out.keys()])

      // A letter typed into every entry that has text, each in a line of its own file.
      const key = before.folder.text
      const listed = (await place.owner.ask('GET', `/entries?type=${before.type.id}&limit=100`)).json.items
      const typed = new Set<string>()
      for (const { id } of listed as { id: string }[]) {
        const entry = (await place.owner.ask('GET', `/entries/${id}`)).json
        const text = key && typeof entry.values[key] === 'string' ? typedInto(entry.values[key]) : undefined
        if (!text) continue
        const changed = await place.owner.ask('PATCH', `/entries/${id}`, {
          marker: entry.marker,
          values: { [key!]: text },
        })
        expect(changed.status).toBe(200)
        typed.add(id)
      }
      const after = await writtenBack(db(), person)
      expect([...after.out.keys()]).toEqual([...before.out.keys()])
      let outside = 0
      let only = 0
      const around: string[] = []
      for (const [path, now] of after.out) {
        const was = files.get(path)!.toString('utf8')
        if (was === now) continue
        const counted = changedOutside(was, now)
        outside += counted.outside
        if (counted.only) only++
        else around.push(path)
      }
      measured.push({
        folder: sample.folder,
        exact: `${exact.length} of ${before.out.size}`,
        typed: typed.size,
        only,
        outside,
        around,
      })
      expect(outside).toBe(0)
      // This project's docs have pages of 150,000 letters, each read and written again as Markdown.
    },
    60_000,
  )

  test('a summary of how each folder came back', () => {
    if (measured.length) console.info(JSON.stringify(measured.splice(0)))
  })
})
