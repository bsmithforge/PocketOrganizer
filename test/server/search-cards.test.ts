// What a search result shows of an entry: the same as a list and the entry itself, and no more.

import { expect, test } from 'vitest'
import { startingAccess } from '../../src/shared/access.ts'
import type { Entry, SearchResult } from '../../src/shared/entries.ts'
import type { FileInfo } from '../../src/shared/files.ts'
import type { EntryType } from '../../src/shared/types.ts'
import { emptyShape } from '../../src/shared/views.ts'
import { type Browser, setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'
import * as sample from './file-samples.ts'
import { upload } from './file-tools.ts'

const { editor } = startingAccess
const name = { name: 'Name', kind: 'text', title: true }

async function must<T>(asked: Promise<{ status: number; json: T; codes: string[] }>): Promise<T> {
  const { status, json, codes } = await asked
  if (status >= 300) throw new Error(`Refused: ${status} ${codes}`)
  return json
}
const makeType = (who: Browser, input: object): Promise<EntryType> =>
  must(who.ask('POST', '/types', { icon: 'star', color: 'green', private: false, ...input }))
const add = (who: Browser, type: EntryType, values: object): Promise<Entry> =>
  must(who.ask('POST', '/entries', { type: type.id, values }))
const look = (who: Browser, { id }: { id: string }): Promise<Entry> => must(who.ask('GET', `/entries/${id}`))
const search = async (who: Browser, text: string, more = '') =>
  (await must(who.ask('GET', `/search?text=${encodeURIComponent(text)}${more}`))).items as SearchResult[]
const listed = async (who: Browser, type: EntryType) =>
  (await must(who.ask('GET', `/entries?type=${type.id}&shape=${encodeURIComponent(JSON.stringify(emptyShape))}`)))
    .items as Entry[]

onBothEngines('the cards of search results', db => {
  test('show the values, links and files of its fields', async () => {
    const world = await setUpInstall(db())
    const { owner } = world
    const place = await makeType(owner, { name: 'Place', plural: 'Places', fields: [name] })
    const type = await makeType(owner, {
      name: 'Boat',
      plural: 'Boats',
      fields: [
        name,
        { name: 'Size', kind: 'number' },
        { name: 'Home', kind: 'link', to: [place.id] },
        { name: 'Photos', kind: 'file', many: true },
      ],
    })
    const harbour = await add(owner, place, { name: 'Harbour' })
    const picture = await upload(world, owner, 'boat.png', sample.png())
    const entry = await add(owner, type, { name: 'Walrus', size: 7, home: [harbour.id], photos: [picture.id] })

    const [result] = await search(owner, 'walrus')
    expect(result!.id).toBe(entry.id)
    expect(result!.card).toBeDefined()
    expect(result!.card!.values).toMatchObject({ name: 'Walrus', size: 7, home: [harbour.id], photos: [picture.id] })
    expect(result!.card!.linked.map(each => each.title)).toEqual(['Harbour'])
    expect(result!.card!.files.map((each: FileInfo) => each.id)).toEqual([picture.id])
    expect(result!.card!.extra).toEqual([])
    // As much as the entry itself shows.
    const whole = await look(owner, entry)
    expect(result!.card!.values).toEqual(whole.values)
    expect(result!.card!.files).toEqual(whole.files)
  })

  test('show the links and files of fields that only the entry has', async () => {
    const world = await setUpInstall(db())
    const { owner } = world
    const type = await makeType(owner, { name: 'Boat', plural: 'Boats', fields: [name] })
    const dock = await add(owner, type, { name: 'Dock' })
    const picture = await upload(world, owner, 'own.png', sample.png())
    const extra = [
      { name: 'Own link', kind: 'link', value: [dock.id] },
      { name: 'Own file', kind: 'file', value: [picture.id] },
    ]
    const entry = await must<Entry>(owner.ask('POST', '/entries', { type: type.id, values: { name: 'Walrus' }, extra }))
    const [result] = await search(owner, 'walrus')
    expect(result!.id).toBe(entry.id)
    expect(result!.card!.extra.map(each => [each.name, each.value])).toEqual([
      ['Own link', [dock.id]],
      ['Own file', [picture.id]],
    ])
    expect(result!.card!.linked.map(each => each.id)).toEqual([dock.id])
    expect(result!.card!.files.map(each => each.id)).toEqual([picture.id])
    const whole = await look(owner, entry)
    expect(result!.card!.linked).toEqual(whole.linked)
    expect(result!.card!.files).toEqual(whole.files)
  })

  test('leave out a field that was removed', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner, {
      name: 'Boat',
      plural: 'Boats',
      fields: [name, { name: 'Old', kind: 'text' }],
    })
    await add(owner, type, { name: 'Walrus', old: 'secret words' })
    expect((await search(owner, 'walrus'))[0]!.card!.values).toHaveProperty('old', 'secret words')
    const fields = type.fields.map(each => (each.key === 'old' ? { ...each, hidden: true } : each))
    await must(owner.ask('PATCH', `/types/${type.id}`, { marker: type.marker, fields }))
    const [result] = await search(owner, 'walrus')
    expect(result!.card!.values).not.toHaveProperty('old')
    expect(JSON.stringify(result)).not.toContain('secret words')
    // Words that are only in a removed field find nothing.
    expect(await search(owner, 'secret')).toEqual([])
  })

  test('leave out formatted text, and the links and files only it has', async () => {
    const world = await setUpInstall(db())
    const { owner } = world
    const type = await makeType(owner, {
      name: 'Boat',
      plural: 'Boats',
      fields: [name, { name: 'Story', kind: 'rich_text' }, { name: 'Photos', kind: 'file', many: true }],
    })
    const other = await add(owner, type, { name: 'Dock' })
    const inText = await upload(world, owner, 'text.png', sample.png())
    const inField = await upload(world, owner, 'field.png', sample.png(4, 4))
    const story = `The harbour has a narwhal. [dock](entry:${other.id}) ![x](file:${inText.id})`
    const entry = await add(owner, type, { name: 'Walrus', story, photos: [inField.id] })

    const [result] = await search(owner, 'narwhal')
    expect(result!.id).toBe(entry.id)
    expect(result!.found?.field).toBe('Story')
    expect(result!.found?.text).toContain('narwhal')
    expect(result!.card!.values).not.toHaveProperty('story')
    expect(result!.card!.values).toHaveProperty('name', 'Walrus')
    expect(result!.card!.linked).toEqual([])
    expect(result!.card!.files.map((each: FileInfo) => each.id)).toEqual([inField.id])
    expect(JSON.stringify(result!.card)).not.toContain('narwhal')
    expect(JSON.stringify(result!.card)).not.toContain(inText.id)
    // The entry itself does have both files, and its link.
    const whole = await look(owner, entry)
    expect(whole.files.map(each => each.id).sort()).toEqual([inField.id, inText.id].sort())
    expect(whole.linked.map(each => each.id)).toEqual([other.id])
  })

  test('show a link to a type the reader cannot see as "other", and send no title of it', async () => {
    const { owner, add: invite } = await setUpInstall(db())
    const secret = await makeType(owner, {
      name: 'Secret',
      plural: 'Secrets',
      private: true,
      fields: [name],
    })
    const open = await makeType(owner, { name: 'Place', plural: 'Places', fields: [name] })
    const type = await makeType(owner, {
      name: 'Boat',
      plural: 'Boats',
      fields: [name, { name: 'Hush', kind: 'link' }, { name: 'See', kind: 'link', many: true }],
    })
    const hidden = await add(owner, secret, { name: 'Zebrafish' })
    const place = await add(owner, open, { name: 'Harbour' })
    const entry = await add(owner, type, { name: 'Walrus', hush: hidden.id, see: [hidden.id, place.id] })
    const extra = [{ name: 'Own', kind: 'link', value: [hidden.id] }]
    await must(owner.ask('PATCH', `/entries/${entry.id}`, { marker: entry.marker, values: {}, extra }))
    const jo = await invite('Jo', editor)

    const [result] = await search(jo, 'walrus')
    expect(result!.card!.values.hush).toEqual(['other'])
    expect(result!.card!.values.see).toEqual(['other', place.id])
    expect(result!.card!.extra[0]!.value).toEqual(['other'])
    expect(result!.card!.linked.map(each => each.title)).toEqual(['Harbour'])
    expect(JSON.stringify(result)).not.toContain('Zebrafish')
    expect(JSON.stringify(result)).not.toContain(hidden.id)

    // It reveals no more than the entry and the list do.
    const whole = await look(jo, entry)
    const [inList] = (await listed(jo, type)).filter(each => each.id === entry.id)
    const card = result!.card!
    expect(card.values).toEqual(whole.values)
    expect(card.linked).toEqual(whole.linked)
    expect(card.extra).toEqual(whole.extra)
    expect(card.values).toEqual(inList!.values)
    expect(card.linked).toEqual(inList!.linked)
    expect(card.extra).toEqual(inList!.extra)
  })

  test('are left out when only titles are looked at', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner, { name: 'Boat', plural: 'Boats', fields: [name] })
    await add(owner, type, { name: 'Walrus' })
    const found = await search(owner, 'walrus', '&title=true')
    expect(found).toHaveLength(1)
    expect(found[0]).not.toHaveProperty('card')
    expect(await search(owner, 'walrus')).toHaveLength(1)
  })

  test('are not there for an entry the reader cannot see', async () => {
    const { owner, add: invite } = await setUpInstall(db())
    const secret = await makeType(owner, { name: 'Secret', plural: 'Secrets', private: true, fields: [name] })
    await add(owner, secret, { name: 'Zebrafish' })
    const jo = await invite('Jo', editor)
    expect(await search(jo, 'zebrafish')).toEqual([])
    expect(await search(jo, 'zebrafish', `&types=${secret.id}`)).toEqual([])
    expect(await search(jo, 'nothingatall')).toEqual([])
    expect(await search(owner, 'zebrafish')).toHaveLength(1)
  })
})
