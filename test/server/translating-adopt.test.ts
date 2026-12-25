// A field of an entry's own that becomes one of its type keeps what it said in other languages.

import { expect, test } from 'vitest'
import type { Entry } from '../../src/shared/entries.ts'
import type { EntryType } from '../../src/shared/types.ts'
import { onBothEngines } from './engines.ts'
import { setUp, type World } from './translating-tools.ts'

const add = async ({ owner, type }: World, name: string, extra: object[]) => {
  const { status, json } = await owner.ask('POST', '/entries', { type: type.id, values: { name }, extra })
  expect(status).toBe(201)
  return json as Entry
}

const adopt = async ({ owner, type }: World, ref: string) => {
  const { marker } = (await owner.ask('GET', `/types/${type.id}`)).json as EntryType
  const { status, json, codes } = await owner.ask('POST', `/types/${type.id}/extra-fields/adopt`, { ref, marker })
  expect([status, codes]).toEqual([200, []])
  return json.type as EntryType
}

onBothEngines('a field of its own that the type takes over', db => {
  test('keeps its text in other languages, each in its own version', async () => {
    const world = await setUp(db())
    const { read, save } = world
    const one = await add(world, 'One', [{ name: 'Memo', kind: 'text', value: 'Hello' }])
    const two = await add(world, 'Two', [{ name: 'Memo', kind: 'text', value: 'Bye' }])
    await save(one.id, {}, 'fr', { extra: [{ id: one.extra[0]!.id, value: 'Salut lanterne' }] })
    await save(one.id, {}, 'de', { extra: [{ id: one.extra[0]!.id, value: 'Hallo' }] })

    const type = await adopt(world, 'extra:text:memo')
    expect(type.fields.find(each => each.key === 'memo')).toMatchObject({ kind: 'text', perLanguage: true })
    expect(await read(one.id)).toMatchObject({ values: { memo: 'Hello' }, extra: [], translated: ['fr', 'de'] })
    expect((await read(one.id, 'fr')).values.memo).toBe('Salut lanterne')
    expect((await read(one.id, 'de')).values.memo).toBe('Hallo')
    // One that had none has nothing yet in the others.
    expect((await read(two.id)).values.memo).toBe('Bye')
    expect((await read(two.id, 'fr')).values).not.toHaveProperty('memo')

    // It is found in the language it is in.
    const { json } = await world.owner.ask('GET', '/search?text=lanterne')
    expect(json.items).toMatchObject([{ id: one.id, found: { field: 'Memo', language: 'fr' } }])
    // And it can be written there as any field that varies.
    await save(one.id, { memo: 'Salut' }, 'fr')
    expect((await read(one.id, 'fr')).values.memo).toBe('Salut')
    expect((await read(one.id)).values.memo).toBe('Hello')
  })

  test('joins what another language already had', async () => {
    const world = await setUp(db())
    const { read, save } = world
    const one = await add(world, 'One', [{ name: 'Memo', kind: 'text', value: 'Hello' }])
    await save(one.id, { blurb: 'Un' }, 'fr', { extra: [{ id: one.extra[0]!.id, value: 'Salut' }] })
    const before = await read(one.id, 'fr')
    await adopt(world, 'extra:text:memo')
    const after = await read(one.id, 'fr')
    expect(after.values).toMatchObject({ blurb: 'Un', memo: 'Salut' })
    // Whoever had it open sees that it changed.
    expect(after.marker).not.toBe(before.marker)
    await save(one.id, { memo: 'Coucou' }, 'fr')
    expect((await read(one.id, 'fr')).values).toMatchObject({ blurb: 'Un', memo: 'Coucou' })
  })

  test('keeps long text in other languages too', async () => {
    const world = await setUp(db())
    const { read, save } = world
    const one = await add(world, 'One', [{ name: 'Story', kind: 'long_text', value: 'Once' }])
    await save(one.id, {}, 'fr', { extra: [{ id: one.extra[0]!.id, value: 'Il était' }] })
    await adopt(world, 'extra:long_text:story')
    expect((await read(one.id)).values.story).toBe('Once')
    expect((await read(one.id, 'fr')).values.story).toBe('Il était')
  })

  test('is the same in every language when it had nothing in the others', async () => {
    const world = await setUp(db())
    const one = await add(world, 'One', [{ name: 'Memo', kind: 'text', value: 'Hello' }])
    const type = await adopt(world, 'extra:text:memo')
    expect(type.fields.find(each => each.key === 'memo')?.perLanguage).toBe(false)
    expect((await world.read(one.id, 'fr')).values.memo).toBe('Hello')
  })
})
