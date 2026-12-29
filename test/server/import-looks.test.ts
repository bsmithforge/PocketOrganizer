// What a preview says so that its page can show things as they will be: how a type that would be made looks, and
// which languages can be left out.

import { expect, test } from 'vitest'
import type { ImportPreview } from '../../src/shared/imports.ts'
import { setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { dropped, zipOf } from './folder-tools.ts'
import { setUp } from './history-tools.ts'
import { emptyInstall, exported, sent } from './import-tools.ts'
import { setUp as setUpDocs } from './translating-tools.ts'

onBothEngines('what a preview says of types that would be made', db => {
  test('has what their cards need, as each type’s file says it', async () => {
    const world = await setUp(db())
    const { keeper, goats } = world
    const other = await emptyInstall(db())
    const shown = await sent(other, other.owner, await exported(keeper))
    const type = shown.types.find(each => each.key === goats.key)!
    expect(type).toMatchObject({ icon: goats.icon, color: goats.color, language: goats.language })
    const said = (fields: typeof goats.fields) =>
      fields.map(({ key, kind, title, inList, unit, options }) => ({
        ...{ key, kind, title, inList, unit },
        options: options?.map(each => each.name),
      }))
    expect(said(type.fields as typeof goats.fields)).toEqual(said(goats.fields))
    expect(type.dates).toHaveLength(goats.dates.length)
  })

  test('has the look of a folder’s type, also while it can’t be made', async () => {
    const place = await setUpInstall(db())
    const files = new Map([['notes/one.md', '# One\n']])
    const shown = await dropped(place, place.owner, await zipOf(files, 'notes'))
    const [{ key }] = shown.types as [ImportPreview['types'][number]]
    expect(shown.types[0]).toMatchObject({ icon: 'book', color: 'blue' })
    await place.owner.ask('POST', '/types', {
      ...{ name: 'Taken', plural: 'Takens', icon: 'star', color: 'red', private: false },
      fields: [{ name: 'Name', kind: 'text', title: true }],
    })
    const again = await place.owner.ask('POST', `/imports/${shown.id}/choices`, {
      shape: { [key]: { name: 'Taken', plural: 'Takens' } },
    })
    const [refused] = (again.json as ImportPreview).types
    expect(refused!.refused).toBeDefined()
    expect([refused!.icon, refused!.color, refused!.fields]).toEqual(['book', 'blue', undefined])
  })
})

onBothEngines('the languages a preview says can be left out', db => {
  test('are those of a folder that the place lacks, whether or not they are being added', async () => {
    const place = await setUpInstall(db())
    const files = new Map(['en', 'fr'].map(code => [`${code}/one.md`, `# One in ${code}\n`]))
    const shown = await dropped(place, place.owner, await zipOf(files, 'site'))
    expect([shown.place.languages, shown.place.lacking]).toEqual([['fr'], ['fr']])
    const without = await place.owner.ask('POST', `/imports/${shown.id}/choices`, { languages: false })
    const { place: then } = without.json as ImportPreview
    expect([then.languages, then.lacking]).toEqual([[], ['fr']])
  })

  test('are none for an export, which brings the languages of its place', async () => {
    const world = await setUpDocs(db())
    await world.make({ name: 'About' })
    const zip = await exported(world.owner)
    const other = await emptyInstall(db())
    const shown = await sent(other, other.owner, zip)
    expect([shown.place.languages, shown.place.lacking]).toEqual([['fr', 'de'], []])
  })
})
