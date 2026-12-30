// Folders brought as they are, with the real sample folders and this project's docs as the main cases: what each
// becomes, how many of its fields its own tool would agree with, and that bringing it again changes nothing.

import { expect, test } from 'vitest'
import type { ImportPreview } from '../../src/shared/imports.ts'
import { setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { sampleFiles, samplesTried } from './folder-samples.ts'
import { dropped, zipOf } from './folder-tools.ts'

/** Whether the tool would agree with a field: the same kind, or words where it has words, from where it takes them. */
function agrees(field: NonNullable<ImportPreview['types'][number]['suggested']>['fields'][number], tool: string) {
  const [kind, , from] = tool.split(' ')
  const words = new Set(['text', 'long_text', 'choice'])
  const sameKind = field.kind === kind || (kind === 'text' && words.has(field.kind))
  if (!from) return sameKind
  const source = 'top' in field.from ? 'top' : 'heading' in field.from ? 'heading' : 'file' in field.from ? 'file' : ''
  return sameKind && source === from
}

const measured: Record<string, unknown>[] = []

onBothEngines('folders brought as they are', db => {
  test.each(samplesTried)('$folder becomes one type, and comes back the same', async sample => {
    const place = await setUpInstall(db())
    const files = sampleFiles(sample)
    const zip = await zipOf(files, sample.name)
    const preview = await dropped(place, place.owner, zip)
    expect(preview.counts).toMatchObject({ added: sample.entries, unreadable: sample.unreadable, changed: 0 })
    const [type] = preview.types
    const suggested = type!.suggested!
    const agreed = suggested.fields.filter(each => sample.tool[each.key] && agrees(each, sample.tool[each.key]!))
    expect(agreed.length).toBeGreaterThanOrEqual(sample.agree)
    // Each field it suggests is one its tool has.
    expect(suggested.fields.filter(each => !sample.tool[each.key])).toEqual([])
    for (const each of preview.cards.filter(card => card.is === 'unreadable'))
      expect(each.mistakes?.every(mistake => mistake.line)).toBe(true)

    const done = await place.owner.ask('POST', `/imports/${preview.id}`, { marker: preview.marker, languages: true })
    expect([done.status, done.json.added]).toEqual([200, sample.entries])
    const [made] = (await place.owner.ask('GET', '/types')).json.items
    const again = await dropped(place, place.owner, zip, made.id)
    expect(again.counts).toMatchObject({ same: sample.entries, changed: 0, added: 0, unreadable: sample.unreadable })
    expect(again.files).toBe(0)
    measured.push({
      folder: sample.folder,
      markdown: [...files.keys()].filter(each => /\.(md|mdx|markdown)$/i.test(each)).length,
      entries: preview.counts.added,
      fields: `${agreed.length} of ${suggested.fields.length}`,
      disagree: suggested.fields.filter(each => !agreed.includes(each)).map(each => `${each.key}: ${each.kind}`),
      same: again.counts.same,
    })
  })

  test('a summary of what each folder became', () => {
    if (measured.length) console.info(JSON.stringify(measured.splice(0)))
  })
})
