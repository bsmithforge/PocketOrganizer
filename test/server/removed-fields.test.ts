// A removed field stays removed until someone brings it back, also the one that keeps what didn't fit a new kind, and
// an entry's file never holds a removed field.

import { expect, test } from 'vitest'
import type { Database } from '../../src/server/data/database.ts'
import type { EntryType, Field } from '../../src/shared/types.ts'
import { bringBack, download, withLine } from './as-file-tools.ts'
import { type Browser, setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'

const post = { name: 'Blog post', plural: 'Blog posts', icon: 'star', color: 'blue', private: false }
const title = { name: 'Title', kind: 'text', title: true }
const choice = { name: 'Category', kind: 'choice', options: [{ name: 'one' }, { name: 'two' }] }

/** A post whose Category was a choice, and became a number. "one" didn't fit, so it is kept in Category (before). */
async function setUp(db: Database) {
  const { owner } = await setUpInstall(db)
  const made: EntryType = (await owner.ask('POST', '/types', { ...post, fields: [title, choice] })).json
  const [, category] = made.fields
  const one = category!.options![0]!.id
  const entry = await owner.ask('POST', '/entries', { type: made.id, values: { title: 'Post!', category: one } })
  expect(entry.status).toBe(201)
  const { json } = await owner.ask('POST', `/types/${made.id}/fields/${category!.id}/convert`, {
    kind: 'number',
    apply: true,
    marker: made.marker,
  })
  expect(json.conversion).toMatchObject({ fits: 0, fails: 1 })
  return { owner, type: json.type as EntryType, entry: entry.json.id as string }
}

const fieldsOf = (type: EntryType) => type.fields.map(each => [each.name, each.kind, each.hidden])
const save = async (who: Browser, type: EntryType, fields: object[]): Promise<EntryType> => {
  const { status, json, codes } = await who.ask('PATCH', `/types/${type.id}`, { marker: type.marker, fields })
  if (status !== 200) throw new Error(`Not saved: ${status} ${codes}`)
  return json
}
const withHidden = (type: EntryType, name: string, hidden: boolean) =>
  type.fields.map(each => (each.name === name ? { ...each, hidden } : each))

onBothEngines('a removed field', db => {
  test('stays removed when the field whose kind changed is removed and brought back', async () => {
    const { owner, type, entry } = await setUp(db())
    expect(fieldsOf(type)).toEqual([
      ['Title', 'text', false],
      ['Category', 'number', false],
      ['Category (before)', 'choice', true],
    ])
    const removed = await save(owner, type, withHidden(type, 'Category', true))
    const back = await save(owner, removed, withHidden(removed, 'Category', false))
    expect(fieldsOf(back)).toEqual(fieldsOf(type))
    expect(await download(owner, entry)).not.toContain('category_before')
  })

  test('only comes back when it is asked to, not when a request leaves "hidden" out', async () => {
    const { owner, type, entry } = await setUp(db())
    const unsaid = type.fields.map(({ hidden: _, ...each }) => each)
    const left = await save(owner, type, unsaid)
    expect(fieldsOf(left)).toEqual(fieldsOf(type))
    expect(await download(owner, entry)).not.toContain('category_before')

    // Bringing it back on purpose still works, and its values come back with it.
    const back = await save(owner, left, withHidden(left, 'Category (before)', false))
    expect(fieldsOf(back).at(-1)).toEqual(['Category (before)', 'choice', false])
    expect(await download(owner, entry)).toContain('category_before: one')
    const again = await save(owner, back, withHidden(back, 'Category (before)', true))
    expect(await download(owner, entry)).not.toContain('category_before')

    // A new field that leaves it out shows.
    const added = await save(owner, again, [...again.fields, { name: 'Notes', kind: 'text' }])
    expect(fieldsOf(added).at(-1)).toEqual(['Notes', 'text', false])
  })

  test('keeps its values when the entry is saved from its file, which leaves it out', async () => {
    const { owner, type, entry } = await setUp(db())
    const file = await download(owner, entry)
    expect(file).not.toContain('category_before')
    // Its key in the file is only a name that the type doesn't know, which can be left out.
    const changed = withLine(withLine(file, 'title', 'title: Post, again'), 'category_before', 'category_before: two')
    const saved = await bringBack(owner, entry, changed, { unknown: { category_before: 'leave' } })
    expect([saved.status, saved.codes]).toEqual([200, []])

    const before = type.fields.find(each => each.name === 'Category (before)') as Field
    const shown = await save(owner, type, withHidden(type, 'Category (before)', false))
    const { json } = await owner.ask('GET', `/entries/${entry}`)
    expect([json.values.title, json.values[before.key]]).toEqual(['Post, again', before.options![0]!.id])
    expect(fieldsOf(shown).at(-1)).toEqual(['Category (before)', 'choice', false])
  })
})
