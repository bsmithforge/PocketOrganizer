// Taking a board back without losing what was written, and boards whose field of lanes was removed or deleted.

import { expect, test } from 'vitest'
import { readJson } from '../../src/server/data/tables.ts'
import type { Entry } from '../../src/shared/entries.ts'
import type { EntryType } from '../../src/shared/types.ts'
import { type Board, emptyShape, type Shape, type View } from '../../src/shared/views.ts'
import { type Browser, setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { longAgo } from './history-tools.ts'

const looks = { icon: 'star', color: 'green', private: false }
const choice = (name: string, options: string[]) => ({
  name,
  kind: 'choice',
  options: options.map(each => ({ name: each })),
})

async function make(who: Browser, input: object): Promise<EntryType> {
  const { status, json, codes } = await who.ask('POST', '/types', { ...looks, ...input })
  if (status !== 201) throw new Error(`Not made: ${codes}`)
  return json
}
async function add(who: Browser, type: EntryType, values: object): Promise<Entry> {
  const { status, json, codes } = await who.ask('POST', '/entries', { type: type.id, values })
  if (status !== 201) throw new Error(`Not added: ${codes}`)
  return json
}
const shaped = (shape: Partial<Shape>) => encodeURIComponent(JSON.stringify({ ...emptyShape, ...shape }))
async function board(who: Browser, type: EntryType, shape: Partial<Shape> = {}): Promise<Board> {
  const { status, json, codes } = await who.ask('GET', `/board?type=${type.id}&shape=${shaped(shape)}`)
  if (status !== 200) throw new Error(`Refused: ${status} ${codes}`)
  return json
}
const typeOf = async (who: Browser, type: EntryType): Promise<EntryType> =>
  (await who.ask('GET', `/types/${type.id}`)).json
/** Makes a board with a field of its own, called Stage. */
async function makeBoard(who: Browser, type: EntryType, name = 'Stage') {
  const made = await who.ask('POST', `/types/${type.id}/boards`, { name, lanes: ['Idea', 'Done'], view: 'Board' })
  if (made.status !== 201) throw new Error(`Not made: ${made.codes}`)
  const { type: after, view } = made.json as { type: EntryType; view: View }
  return { type: after, view, field: after.fields.at(-1)! }
}
const takeBack = async (who: Browser, type: EntryType, view: View) =>
  (await who.ask('DELETE', `/types/${type.id}/boards/${view.id}`)).status
/** Shows or hides a field of a type. */
async function hide(who: Browser, type: EntryType, field: string, hidden = true) {
  const now = await typeOf(who, type)
  const fields = now.fields.map(each => (each.id === field ? { ...each, hidden } : each))
  const changed = await who.ask('PATCH', `/types/${type.id}`, { marker: now.marker, fields })
  if (changed.status !== 200) throw new Error(`Not changed: ${changed.codes}`)
  return changed.json as EntryType
}

onBothEngines('boards taken back', db => {
  async function sanctuary() {
    const install = await setUpInstall(db())
    const type = await make(install.owner, {
      ...{ name: 'Animal', plural: 'Animals' },
      fields: [
        { name: 'Name', kind: 'text', title: true },
        choice('Pen', ['Barn', 'Field']),
        choice('Health', ['Needs care', 'Healthy']),
      ],
    })
    const idOf = (key: string) => type.fields.find(each => each.key === key)!.id
    return { ...install, type, idOf }
  }

  test('keep their field, hidden, when an earlier version still holds a value in it', async () => {
    const { owner, type } = await sanctuary()
    const juniper = await add(owner, type, { name: 'Juniper' })
    const { view, field } = await makeBoard(owner, type)
    const set = async (value: string | null) => {
      const { marker } = (await owner.ask('GET', `/entries/${juniper.id}`)).json
      const changed = await owner.ask('PATCH', `/entries/${juniper.id}`, { marker, values: { [field.key]: value } })
      expect(changed.status).toBe(200)
    }
    const done = field.options!.at(-1)!.id
    await set(done)
    await longAgo(db(), juniper.id)
    await set(null)
    // Nothing holds a value in it now, but the version before does, and only a purge may delete it.
    expect(await takeBack(owner, type, view)).toBe(204)
    expect((await typeOf(owner, type)).fields.find(each => each.id === field.id)).toMatchObject({ hidden: true })
    const versions = await db().selectFrom('revisions').select('before').where('entry_id', '=', juniper.id).execute()
    const held = versions.flatMap(({ before }) => (before ? [readJson<{ values: object }>(before).values] : []))
    expect(held).toContainEqual(expect.objectContaining({ [field.id]: done }))
  })

  test('take the new field for their lanes, even when an older field has its key', async () => {
    const { owner } = await sanctuary()
    const jobs = await make(owner, {
      ...{ name: 'Job', plural: 'Jobs' },
      fields: [{ name: 'Name', kind: 'text', title: true }, choice('Stage', ['Old', 'New'])],
    })
    const old = jobs.fields[1]!
    const fields = jobs.fields.map(each => (each.id === old.id ? { ...each, name: 'Phase' } : each))
    const renamed = await owner.ask('PATCH', `/types/${jobs.id}`, { marker: jobs.marker, fields })
    expect(renamed.json.fields[1]).toMatchObject({ name: 'Phase', key: 'stage' })
    const { type, field } = await makeBoard(owner, jobs, 'stage')
    expect(field.name).toBe('stage')
    expect(type.lanes).toBe(field.id)
    expect((await typeOf(owner, jobs)).lanes).toBe(field.id)
    expect((await board(owner, jobs)).field).toBe(field.id)
  })

  test('give the type back lanes only of a field that still shows, or else its default', async () => {
    const { owner, type, idOf } = await sanctuary()
    const health = idOf('health')
    const chose = await owner.ask('PATCH', `/types/${type.id}`, { marker: type.marker, lanes: 'health' })
    expect(chose.json.lanes).toBe(health)

    // Nothing was written in the new field, so it goes.
    const first = await makeBoard(owner, type)
    await hide(owner, type, health)
    expect(await takeBack(owner, type, first.view)).toBe(204)
    let after = await typeOf(owner, type)
    expect(after.fields.some(each => each.id === first.field.id)).toBe(false)
    expect(after.lanes).toBe(undefined)
    expect((await board(owner, type)).field).toBe(idOf('pen'))

    // Something was, so it stays hidden.
    await hide(owner, type, health, false)
    const back = await owner.ask('PATCH', `/types/${type.id}`, {
      marker: (await typeOf(owner, type)).marker,
      lanes: health,
    })
    expect(back.json.lanes).toBe(health)
    const second = await makeBoard(owner, type)
    await add(owner, type, { name: 'Pepper', [second.field.key]: second.field.options![0]!.id })
    await hide(owner, type, health)
    expect(await takeBack(owner, type, second.view)).toBe(204)
    after = await typeOf(owner, type)
    expect(after.fields.find(each => each.id === second.field.id)).toMatchObject({ hidden: true })
    expect(after.lanes).toBe(undefined)
  })

  test('kept by someone fall back to the lanes of the type when their field goes, and those sent are checked', async () => {
    const { owner, add: addPerson, type, idOf } = await sanctuary()
    const kim = await addPerson('Kim')
    const keep = async (name: string, lanes: string) => {
      const kept = await kim.ask('POST', '/views', { type: type.id, name, shape: { display: 'board', lanes } })
      expect([kept.status, kept.json.shape?.lanes]).toEqual([201, lanes])
    }
    const mine = async (name: string): Promise<View> =>
      (await kim.ask('GET', `/views?type=${type.id}`)).json.items.find((each: View) => each.name === name)

    // A field that is hidden gives its lanes back when it shows again.
    await keep('By health', idOf('health'))
    await hide(owner, type, idOf('health'))
    expect((await mine('By health')).shape.lanes).toBe(undefined)
    expect((await board(kim, type, (await mine('By health')).shape)).field).toBe(idOf('pen'))
    await hide(owner, type, idOf('health'), false)
    expect((await mine('By health')).shape.lanes).toBe(idOf('health'))

    // A field that is gone for good.
    const { view, field } = await makeBoard(owner, type)
    await keep('By stage', field.id)
    expect(await takeBack(owner, type, view)).toBe(204)
    const kept = await mine('By stage')
    expect(kept.shape.lanes).toBe(undefined)
    expect((await board(kim, type, kept.shape)).field).toBe(idOf('pen'))
    expect((await kim.ask('GET', `/entries?type=${type.id}&shape=${shaped(kept.shape)}`)).status).toBe(200)

    // What someone sends is still checked.
    const sent = { display: 'board' as const, lanes: field.id }
    expect((await kim.ask('GET', `/board?type=${type.id}&shape=${shaped(sent)}`)).codes).toEqual(['unknown_name lanes'])
    expect((await kim.ask('GET', `/entries?type=${type.id}&shape=${shaped(sent)}`)).codes).toEqual([
      'unknown_name lanes',
    ])
    const again = await kim.ask('POST', '/views', { type: type.id, name: 'Again', shape: sent })
    expect(again.codes).toEqual(['unknown_name lanes'])
  })

  test('go back to the default when the field of the type was deleted for good', async () => {
    const { owner, type, idOf } = await sanctuary()
    const health = idOf('health')
    const chose = await owner.ask('PATCH', `/types/${type.id}`, { marker: type.marker, lanes: 'health' })
    expect(chose.json.lanes).toBe(health)
    const hidden = await hide(owner, type, health)
    expect(hidden.lanes).toBe(health)
    expect((await owner.ask('DELETE', `/types/${type.id}/fields/${health}?marker=${hidden.marker}`)).status).toBe(204)
    expect((await typeOf(owner, type)).lanes).toBe(undefined)
    const row = await db().selectFrom('types').select('lanes').where('id', '=', type.id).executeTakeFirstOrThrow()
    expect(row.lanes).toBe(null)
  })
})
