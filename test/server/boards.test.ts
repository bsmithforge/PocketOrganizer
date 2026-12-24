// Boards: lanes of a single choice field, the counts in them, moving a card, and making a board from nothing.

import { expect, test } from 'vitest'
import { readJson } from '../../src/server/data/tables.ts'
import { startingAccess } from '../../src/shared/access.ts'
import type { Entry } from '../../src/shared/entries.ts'
import type { EntryType } from '../../src/shared/types.ts'
import { type Board, emptyShape, type Shape, type View } from '../../src/shared/views.ts'
import { type Browser, setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { longAgo } from './history-tools.ts'

const health = {
  name: 'Health',
  kind: 'choice',
  options: ['Needs care', 'Vet booked', 'Healthy'].map(name => ({ name })),
}
const pen = { name: 'Pen', kind: 'choice', options: ['Barn', 'Field'].map(name => ({ name })) }
const animal = (more: object = {}) => ({
  ...{ name: 'Animal', plural: 'Animals', icon: 'paw-print', color: 'green', private: false },
  fields: [{ name: 'Name', kind: 'text', title: true }, { name: 'Age', kind: 'number' }, pen, health],
  ...more,
})

async function make(who: Browser, input: object): Promise<EntryType> {
  const { status, json, codes } = await who.ask('POST', '/types', input)
  if (status !== 201) throw new Error(`Not made: ${codes}`)
  return json
}
async function add(who: Browser, type: EntryType, values: object): Promise<Entry> {
  const { status, json, codes } = await who.ask('POST', '/entries', { type: type.id, values })
  if (status !== 201) throw new Error(`Not added: ${codes}`)
  return json
}
const address = (type: EntryType, shape: Partial<Shape> = {}, more = '') =>
  `/board?type=${type.id}&shape=${encodeURIComponent(JSON.stringify({ ...emptyShape, ...shape }))}${more}`
async function board(who: Browser, type: EntryType, shape: Partial<Shape> = {}, more = ''): Promise<Board> {
  const { status, json, codes } = await who.ask('GET', address(type, shape, more))
  if (status !== 200) throw new Error(`Refused: ${status} ${codes}`)
  return json
}
const optionOf = (type: EntryType, field: string, name: string) =>
  type.fields.find(each => each.key === field)!.options!.find(each => each.name === name)!.id
/** Each lane by the name of its option, with how many it holds and the names of those shown. */
const read = (type: EntryType, { field, lanes }: Board) => {
  const options = type.fields.find(each => each.id === field)!.options!
  return lanes.map(
    each =>
      `${options.find(one => one.id === each.value)?.name ?? 'none'} ${each.entries}: ${each.items.map(item => item.title).join(', ')}`,
  )
}

onBothEngines('boards', db => {
  async function sanctuary() {
    const install = await setUpInstall(db())
    const { owner } = install
    const type = await make(owner, animal())
    const is = (name: string) => optionOf(type, 'health', name)
    const say = async (name: string, value: string | null, age = 1) =>
      add(owner, type, { name, age, ...(value ? { health: is(value) } : {}) })
    const juniper = await say('Juniper', 'Needs care', 3)
    const clover = await say('Clover', 'Healthy', 5)
    const basil = await say('Basil', null, 2)
    const pepper = await say('Pepper', 'Needs care', 7)
    return { ...install, type, is, juniper, clover, basil, pepper }
  }

  test('has a lane for each option in order, after the entries without one, and quiet empty lanes', async () => {
    const { owner, type } = await sanctuary()
    const found = await board(owner, type, { lanes: 'health', sort: [{ field: 'name' }] })
    expect(found.field).toBe(type.fields.find(each => each.key === 'health')!.id)
    expect(read(type, found)).toEqual([
      'none 1: Basil',
      'Needs care 2: Juniper, Pepper',
      'Vet booked 0: ',
      'Healthy 1: Clover',
    ])
    expect(found.lanes.every(each => each.next === null)).toBe(true)
  })

  test('takes the field that shows as steps, or else the first single choice, and says which it took', async () => {
    const { owner, type } = await sanctuary()
    const first = await board(owner, type)
    expect(type.fields.find(each => each.id === first.field)!.key).toBe('pen')
    const changed = await owner.ask('PATCH', `/types/${type.id}`, {
      marker: type.marker,
      fields: type.fields.map(each => (each.key === 'health' ? { ...each, steps: true } : each)),
    })
    expect(changed.status, String(changed.codes)).toBe(200)
    const steps = await board(owner, changed.json)
    expect(changed.json.fields.find((each: { id: string }) => each.id === steps.field).key).toBe('health')
  })

  test('refuses lanes of anything but a single choice, and a type without one', async () => {
    const { owner, type } = await sanctuary()
    for (const [lanes, code] of [
      ['age', 'invalid_value lanes'],
      ['name', 'invalid_value lanes'],
      ['nothing', 'unknown_name lanes'],
    ])
      expect((await owner.ask('GET', address(type, { lanes }))).codes).toEqual([code])
    const plain = await make(owner, { ...animal(), name: 'Plant', plural: 'Plants', fields: [animal().fields[0]] })
    const none = await owner.ask('GET', address(plain))
    expect([none.status, none.codes]).toEqual([400, ['invalid_value shape.lanes']])
  })

  test('gives more of one lane, in the same order, and refuses places that are not of it', async () => {
    const { owner, type, is } = await sanctuary()
    for (const name of ['Rosemary', 'Thyme', 'Sage', 'Mint']) await add(owner, type, { name, health: is('Needs care') })
    const sort = [{ field: 'name' }]
    const first = await board(owner, type, { lanes: 'health', sort }, '&limit=2')
    const care = first.lanes[1]!
    expect([care.entries, care.items.map(each => each.title), Boolean(care.next)]).toEqual([
      6,
      ['Juniper', 'Mint'],
      true,
    ])
    expect(first.lanes[3]!.next).toBe(null)
    const titles: string[] = care.items.map(each => each.title)
    let after = care.next
    while (after) {
      const more = await board(
        owner,
        type,
        { lanes: 'health', sort },
        `&limit=2&lane=${is('Needs care')}&after=${after}`,
      )
      expect(more.lanes.map(each => [each.value, each.entries])).toEqual([[is('Needs care'), 6]])
      titles.push(...more.lanes[0]!.items.map(each => each.title))
      after = more.lanes[0]!.next
    }
    expect(titles).toEqual(['Juniper', 'Mint', 'Pepper', 'Rosemary', 'Sage', 'Thyme'])
    const unassigned = await board(owner, type, { lanes: 'health' }, '&lane=none')
    expect(read(type, unassigned)).toEqual(['none 1: Basil'])

    const wrong = [
      `&after=${care.next}`,
      `&lane=nothing`,
      `&lane=${is('Healthy')}&after=bm90IGEgcGxhY2U`,
      `&lane=${is('Healthy')}&after=${Buffer.from(JSON.stringify(['a', 'b', 'c'])).toString('base64url')}`,
    ]
    for (const more of wrong)
      expect([more, (await owner.ask('GET', address(type, { lanes: 'health', sort }, more))).status]).toEqual([
        more,
        400,
      ])
  })

  test('follow the filters and the words of the list', async () => {
    const { owner, type } = await sanctuary()
    const older = { conditions: [{ field: 'age', is: 'above' as const, value: 2 }], lanes: 'health' }
    expect(read(type, await board(owner, type, { ...older, sort: [{ field: 'name' }] }))).toEqual([
      'none 0: ',
      'Needs care 2: Juniper, Pepper',
      'Vet booked 0: ',
      'Healthy 1: Clover',
    ])
    expect(read(type, await board(owner, type, { lanes: 'health' }, '&text=pepp'))).toEqual([
      'none 0: ',
      'Needs care 1: Pepper',
      'Vet booked 0: ',
      'Healthy 0: ',
    ])
  })

  test('put a value whose option was removed with the entries without one', async () => {
    const { owner, type, clover } = await sanctuary()
    const options = type.fields.find(each => each.key === 'health')!.options!.filter(each => each.name !== 'Healthy')
    const changed = await owner.ask('PATCH', `/types/${type.id}`, {
      marker: type.marker,
      fields: type.fields.map(each => (each.key === 'health' ? { ...each, options } : each)),
    })
    expect(changed.status, String(changed.codes)).toBe(200)
    const found = await board(owner, changed.json, { lanes: 'health', sort: [{ field: 'name' }] })
    expect(read(changed.json, found)).toEqual([
      'none 2: Basil, Clover',
      'Needs care 2: Juniper, Pepper',
      'Vet booked 0: ',
    ])
    // Clover still says what it was, as everywhere else.
    expect(found.lanes[0]!.items.find(each => each.id === clover.id)!.values.health).toBe(clover.values.health)
  })

  test('move a card the usual way, with its marker, its history and the warning when someone changed it', async () => {
    const { owner, type, is, juniper } = await sanctuary()
    await longAgo(db(), juniper.id)
    const moved = await owner.ask('PATCH', `/entries/${juniper.id}`, {
      marker: juniper.marker,
      values: { health: is('Vet booked') },
    })
    expect(moved.status, String(moved.codes)).toBe(200)
    expect(read(type, await board(owner, type, { lanes: 'health' }))[2]).toBe('Vet booked 1: Juniper')
    // Someone who still has the card as it was gets the warning, and nothing changes.
    const late = await owner.ask('PATCH', `/entries/${juniper.id}`, {
      marker: juniper.marker,
      values: { health: null },
    })
    expect([late.status, late.codes]).toEqual([409, ['changed']])
    expect((await owner.ask('GET', `/entries/${juniper.id}`)).json.values.health).toBe(is('Vet booked'))
    const history = (await owner.ask('GET', `/entries/${juniper.id}/history`)).json.items
    expect(history.length).toBe(2)
    // Undo is a move back.
    const back = await owner.ask('PATCH', `/entries/${juniper.id}`, {
      marker: moved.json.marker,
      values: { health: is('Needs care') },
    })
    expect(back.status).toBe(200)
    expect(read(type, await board(owner, type, { lanes: 'health' }))[2]).toBe('Vet booked 0: ')
  })

  test('count only what someone may see, and say nothing of a type they may not', async () => {
    const { owner, add: addPerson, type, pepper } = await sanctuary()
    const kim = await addPerson('Kim')
    const secret = await make(owner, animal({ name: 'Client', plural: 'Clients', private: true }))
    await add(owner, secret, { name: 'Acme', health: optionOf(secret, 'health', 'Healthy') })
    expect((await owner.ask('DELETE', `/entries/${pepper.id}`)).status).toBe(204)

    const seen = await board(kim, type, { lanes: 'health', sort: [{ field: 'name' }] })
    expect(read(type, seen)).toEqual(['none 1: Basil', 'Needs care 1: Juniper', 'Vet booked 0: ', 'Healthy 1: Clover'])
    // The same as for a type that isn't there.
    const hidden = await kim.ask('GET', address(secret))
    const missing = await kim.ask('GET', address({ ...secret, id: '0193f5d2-0000-7000-8000-000000000000' }))
    expect([hidden.status, hidden.codes]).toEqual([404, ['not_found']])
    expect([missing.status, missing.codes]).toEqual([hidden.status, hidden.codes])
  })

  test('save as a view, shared with everyone who can see the type', async () => {
    const { owner, add: addPerson, type } = await sanctuary()
    const kim = await addPerson('Kim')
    const shape = { ...emptyShape, display: 'board', lanes: 'health' }
    const saved = await owner.ask('POST', '/views', { type: type.id, name: 'Health board', shared: true, shape })
    expect(saved.status, String(saved.codes)).toBe(201)
    const health = type.fields.find(each => each.key === 'health')!.id
    expect(saved.json.shape).toMatchObject({ display: 'board', lanes: health })
    const [view] = (await kim.ask('GET', `/views?type=${type.id}`)).json.items as View[]
    expect(view!.shape.lanes).toBe(health)
    expect(read(type, await board(kim, type, view!.shape)).map(each => each.split(':')[0])).toEqual([
      'none 1',
      'Needs care 2',
      'Vet booked 0',
      'Healthy 1',
    ])
    // A board that doesn't choose its field follows the type.
    const plain = await owner.ask('POST', '/views', { type: type.id, name: 'Board', shape: { display: 'board' } })
    expect(plain.json.shape.lanes).toBe(undefined)
    const table = await owner.ask('POST', '/views', { type: type.id, name: 'Table', shape: {} })
    expect(table.json.shape.lanes).toBe(undefined)
    for (const wrong of [{ lanes: 'age' }, { display: 'wall' }, { lanes: 3 }])
      expect((await owner.ask('POST', '/views', { type: type.id, name: 'Wrong', shape: wrong })).status).toBe(400)
  })

  test('can be on the home screen, unless its type can no longer be seen', async () => {
    const { owner, add: addPerson, type } = await sanctuary()
    const jo = await addPerson('Jo', startingAccess.editor)
    const view = (await jo.ask('POST', '/views', { type: type.id, name: 'Mine', shape: { display: 'board' } })).json
    const widget = { id: 'b', kind: 'board', type: type.id, view: view.id }
    const arranged = await jo.ask('PUT', '/home', { widgets: [widget] })
    expect(arranged.status, String(arranged.codes)).toBe(200)
    expect((await jo.ask('GET', '/home')).json.widgets).toEqual([widget])
    expect((await jo.ask('PUT', '/home', { widgets: [{ ...widget, view: undefined }] })).status).toBe(400)
    const { marker } = (await owner.ask('GET', `/types/${type.id}`)).json
    expect((await owner.ask('PATCH', `/types/${type.id}`, { marker, private: true })).status).toBe(200)
    expect((await jo.ask('GET', '/home')).json.widgets).toEqual([])
    const refused = await jo.ask('PUT', '/home', { widgets: [widget] })
    expect([refused.status, refused.codes]).toEqual([404, ['not_found widgets.0.type']])
  })

  test('can be made with a field of its own, saved as a view at once, and taken back', async () => {
    const { owner } = await sanctuary()
    const craft = await make(owner, {
      ...{ name: 'Craft project', plural: 'Craft projects', icon: 'scissors', color: 'orange', private: false },
      fields: [{ name: 'Name', kind: 'text', title: true }],
    })
    const birdhouse = await add(owner, craft, { name: 'Birdhouse' })
    const body = { name: 'Stage', lanes: ['Idea', 'Making', 'Done'], view: 'Stage board' }
    const made = await owner.ask('POST', `/types/${craft.id}/boards`, body)
    expect(made.status, String(made.codes)).toBe(201)
    const { type, view } = made.json as { type: EntryType; view: View }
    const stage = type.fields.at(-1)!
    expect(stage).toMatchObject({ name: 'Stage', key: 'stage', kind: 'choice', inList: true, shared: false })
    expect(stage.options!.map(each => each.name)).toEqual(body.lanes)
    // Its lanes are the type's from now on, so the board follows the type.
    expect(type.lanes).toBe(stage.id)
    expect(view).toMatchObject({ name: 'Stage board', shared: false, shape: { display: 'board' } })
    expect(view.shape.lanes).toBe(undefined)
    expect(read(type, await board(owner, type, view.shape))).toEqual([
      'none 1: Birdhouse',
      'Idea 0: ',
      'Making 0: ',
      'Done 0: ',
    ])
    const recorded = await db()
      .selectFrom('activity')
      .select(['action', 'details'])
      .where('action', 'in', ['type_changed', 'view_added'])
      .orderBy('id')
      .execute()
    expect(recorded.map(each => [each.action, readJson(each.details)])).toEqual([
      ['type_changed', { changed: ['fields', 'lanes'] }],
      ['view_added', { type: craft.id, field: stage.id }],
    ])

    // Taken back, the field and the view are gone, as if it never happened.
    expect((await owner.ask('DELETE', `/types/${craft.id}/boards/${view.id}`)).status).toBe(204)
    const gone = (await owner.ask('GET', `/types/${craft.id}`)).json as EntryType
    expect(gone.fields.map(each => each.name)).toEqual(['Name'])
    expect(gone.lanes).toBe(undefined)
    expect((await owner.ask('GET', `/views?type=${craft.id}`)).json.items).toEqual([])
    const again = await owner.ask('DELETE', `/types/${craft.id}/boards/${view.id}`)
    expect([again.status, again.codes]).toEqual([404, ['not_found']])

    // Once a card has been moved, the field stays with its values, only hidden.
    const second = (await owner.ask('POST', `/types/${craft.id}/boards`, body)).json as { type: EntryType; view: View }
    const field = second.type.fields.at(-1)!
    expect(field.key).toBe('stage')
    const { marker } = (await owner.ask('GET', `/entries/${birdhouse.id}`)).json
    const done = field.options!.at(-1)!.id
    expect((await owner.ask('PATCH', `/entries/${birdhouse.id}`, { marker, values: { stage: done } })).status).toBe(200)
    expect((await owner.ask('DELETE', `/types/${craft.id}/boards/${second.view.id}`)).status).toBe(204)
    const after = (await owner.ask('GET', `/types/${craft.id}`)).json as EntryType
    expect(after.fields.find(each => each.id === field.id)).toMatchObject({ hidden: true })
    expect(after.lanes).toBe(undefined)
    expect((await owner.ask('GET', `/entries/${birdhouse.id}`)).json.values.stage).toBe(undefined)
  })

  test('take the lanes the type had back with the board that was made', async () => {
    const { owner, type } = await sanctuary()
    const health = type.fields.find(each => each.key === 'health')!.id
    const chose = await owner.ask('PATCH', `/types/${type.id}`, { marker: type.marker, lanes: 'health' })
    expect([chose.status, chose.json.lanes]).toEqual([200, health])
    const made = await owner.ask('POST', `/types/${type.id}/boards`, { name: 'Stage', lanes: ['A', 'B'], view: 'B' })
    expect(made.json.type.lanes).toBe(made.json.type.fields.at(-1).id)
    expect((await owner.ask('DELETE', `/types/${type.id}/boards/${made.json.view.id}`)).status).toBe(204)
    expect((await owner.ask('GET', `/types/${type.id}`)).json.lanes).toBe(health)
  })

  test('refuses to make a board without two lanes of different names, or by someone who may not', async () => {
    const { owner, add: addPerson, type } = await sanctuary()
    const make = (who: Browser, body: object) =>
      who.ask('POST', `/types/${type.id}/boards`, { name: 'Stage', lanes: ['Idea', 'Done'], view: 'Board', ...body })
    const problems = async (body: object) => {
      const { status, codes } = await make(owner, body)
      return [status, ...codes]
    }
    expect(await problems({ lanes: ['Idea'] })).toEqual([400, 'invalid_value lanes'])
    expect(await problems({ lanes: ['Idea', 'idea'] })).toEqual([409, 'already_exists lanes.1'])
    expect(await problems({ name: 'Health' })).toEqual([409, 'already_exists name'])
    const jo = await addPerson('Jo', startingAccess.editor)
    expect((await make(jo, {})).status).toBe(403)
    const view = (await owner.ask('POST', '/views', { type: type.id, name: 'Mine', shape: { display: 'board' } })).json
    // A board of a field that was there before can't take it away.
    const refused = await owner.ask('DELETE', `/types/${type.id}/boards/${view.id}`)
    expect([refused.status, refused.codes]).toEqual([400, ['invalid_value']])
    expect((await owner.ask('GET', `/types/${type.id}`)).json.fields.length).toBe(type.fields.length)
  })
  test('keep the order people put cards in, for every board of the type and everyone, with new ones first', async () => {
    const { owner, add: addPerson, type, is, juniper, pepper } = await sanctuary()
    const kim = await addPerson('Kim')
    await add(owner, type, { name: 'Rosemary', health: is('Needs care') })
    const thyme = await add(owner, type, { name: 'Thyme', health: is('Needs care') })
    const care = async (who = owner, shape: Partial<Shape> = {}) =>
      read(type, await board(who, type, { lanes: 'health', ...shape }))[1]
    const put = (entry: Entry, after: Entry | null) =>
      owner.ask('PUT', `/entries/${entry.id}/place`, { after: after?.id ?? null })
    // Until then, the newest first, as before.
    expect(await care()).toBe('Needs care 4: Thyme, Rosemary, Pepper, Juniper')
    expect((await put(juniper, null)).status).toBe(204)
    expect(await care()).toBe('Needs care 4: Juniper, Thyme, Rosemary, Pepper')
    expect((await put(thyme, pepper)).status).toBe(204)
    expect((await put(pepper, juniper)).status).toBe(204)
    expect(await care()).toBe('Needs care 4: Juniper, Pepper, Rosemary, Thyme')
    // Everyone sees it, on every board of the type. A filter only hides cards.
    expect(await care(kim)).toBe('Needs care 4: Juniper, Pepper, Rosemary, Thyme')
    const named = { conditions: [{ field: 'name', is: 'contains' as const, value: 'e' }], match: 'all' as const }
    expect(await care(kim, { ...named, conditions: [{ ...named.conditions[0]!, value: 'm' }] })).toBe(
      'Needs care 2: Rosemary, Thyme',
    )
    // A new one comes first, as new ones always did.
    await add(owner, type, { name: 'Sage', health: is('Needs care') })
    expect(await care()).toBe('Needs care 5: Sage, Juniper, Pepper, Rosemary, Thyme')
    // A board with a sort of its own follows the sort.
    expect(await care(owner, { sort: [{ field: 'name' }] })).toBe(
      'Needs care 5: Juniper, Pepper, Rosemary, Sage, Thyme',
    )
    // More of a lane goes on in the same order.
    const titles: string[] = []
    let after = ''
    do {
      const page = (await board(owner, type, { lanes: 'health' }, `&lane=${is('Needs care')}&limit=2${after}`))
        .lanes[0]!
      titles.push(...page.items.map(each => each.title))
      after = page.next ? `&after=${encodeURIComponent(page.next)}` : ''
    } while (after)
    expect(titles).toEqual(['Sage', 'Juniper', 'Pepper', 'Rosemary', 'Thyme'])
    // It arranges rather than changes: no version, no story and no activity.
    const now = (await owner.ask('GET', `/entries/${pepper.id}`)).json as Entry
    expect(now.marker).toBe(pepper.marker)
    expect((await owner.ask('GET', `/entries/${pepper.id}/history`)).json.items.length).toBe(1)
    const story = (await owner.ask('GET', `/entries/${pepper.id}/story`)).json.items
    expect(story.length).toBe(1)
    const recorded = await db().selectFrom('activity').select('action').where('subject', '=', pepper.id).execute()
    expect(recorded.map(each => each.action)).toEqual(['entry_added'])
  })

  test('move a card to a spot in another lane in one change, which a late marker leaves where it was', async () => {
    const { owner, type, is, juniper, clover, pepper } = await sanctuary()
    const lanes = async () => read(type, await board(owner, type, { lanes: 'health' })).slice(1)
    const moved = await owner.ask('PATCH', `/entries/${juniper.id}`, {
      marker: juniper.marker,
      values: { health: is('Healthy') },
      place: { after: clover.id },
    })
    expect(moved.status, String(moved.codes)).toBe(200)
    expect(await lanes()).toEqual(['Needs care 1: Pepper', 'Vet booked 0: ', 'Healthy 2: Clover, Juniper'])
    const late = await owner.ask('PATCH', `/entries/${pepper.id}`, {
      marker: '1-0',
      values: { health: is('Healthy') },
      place: { after: null },
    })
    expect([late.status, late.codes]).toEqual([409, ['changed']])
    expect(await lanes()).toEqual(['Needs care 1: Pepper', 'Vet booked 0: ', 'Healthy 2: Clover, Juniper'])
    // Undo puts back the lane and the spot.
    const back = await owner.ask('PATCH', `/entries/${juniper.id}`, {
      marker: moved.json.marker,
      values: { health: is('Needs care') },
      place: { after: pepper.id },
    })
    expect(back.status).toBe(200)
    expect(await lanes()).toEqual(['Needs care 2: Pepper, Juniper', 'Vet booked 0: ', 'Healthy 1: Clover'])
  })

  test('let only whoever may change an entry put it somewhere, after one of its own type', async () => {
    const { owner, add: addPerson, juniper, pepper, clover } = await sanctuary()
    const kim = await addPerson('Kim')
    const jo = await addPerson('Jo', startingAccess.editor)
    const looking = await kim.ask('PUT', `/entries/${juniper.id}/place`, { after: null })
    expect([looking.status, looking.codes]).toEqual([403, ['not_allowed']])
    expect((await jo.ask('PUT', `/entries/${juniper.id}/place`, { after: pepper.id })).status).toBe(204)
    const secret = await make(owner, animal({ name: 'Client', plural: 'Clients', private: true }))
    const acme = await add(owner, secret, { name: 'Acme' })
    const missing = '0193f5d2-0000-7000-8000-000000000000'
    // Another type, one that isn't there, and the entry itself all get the same answer.
    for (const after of [acme.id, missing, juniper.id]) {
      const refused = await jo.ask('PUT', `/entries/${juniper.id}/place`, { after })
      expect([refused.status, refused.codes]).toEqual([400, ['invalid_value place.after']])
    }
    const hidden = await jo.ask('PUT', `/entries/${acme.id}/place`, { after: null })
    const nowhere = await jo.ask('PUT', `/entries/${missing}/place`, { after: null })
    expect([hidden.status, hidden.codes]).toEqual([404, ['not_found']])
    expect([nowhere.status, nowhere.codes]).toEqual([hidden.status, hidden.codes])
    expect((await owner.ask('DELETE', `/entries/${clover.id}`)).status).toBe(204)
    const trashed = await jo.ask('PUT', `/entries/${clover.id}/place`, { after: null })
    expect([trashed.status, trashed.codes]).toEqual([409, ['in_trash']])
    const behind = await jo.ask('PUT', `/entries/${juniper.id}/place`, { after: clover.id })
    expect([behind.status, behind.codes]).toEqual([400, ['invalid_value place.after']])
    for (const wrong of [{}, { after: 3 }, { after: null, more: true }])
      expect((await jo.ask('PUT', `/entries/${juniper.id}/place`, wrong)).status).toBe(400)
  })

  test('take their lanes from the type, unless a board chose another', async () => {
    const { owner, add: addPerson, type } = await sanctuary()
    const kim = await addPerson('Kim')
    const idOf = (key: string) => type.fields.find(each => each.key === key)!.id
    const view = (await owner.ask('POST', '/views', { type: type.id, name: 'B', shape: { display: 'board' } })).json
    expect((await board(owner, type, view.shape)).field).toBe(idOf('pen'))
    const chose = await owner.ask('PATCH', `/types/${type.id}`, { marker: type.marker, lanes: 'health' })
    expect([chose.status, chose.json.lanes]).toEqual([200, idOf('health')])
    expect((await board(owner, type, view.shape)).field).toBe(idOf('health'))
    expect((await board(owner, type, { lanes: 'pen' })).field).toBe(idOf('pen'))
    for (const lanes of ['age', 'name', 'nothing', 3]) {
      const wrong = await owner.ask('PATCH', `/types/${type.id}`, { marker: chose.json.marker, lanes })
      expect(wrong.status).toBe(400)
    }
    // A field that is removed takes its lanes with it, for now, and brings them back when it is shown again.
    const fields = chose.json.fields.map((each: { key: string }) =>
      each.key === 'health' ? { ...each, hidden: true } : each,
    )
    const hid = await owner.ask('PATCH', `/types/${type.id}`, { marker: chose.json.marker, fields })
    expect([hid.status, hid.json.lanes]).toEqual([200, idOf('health')])
    expect((await board(owner, type, view.shape)).field).toBe(idOf('pen'))
    // Someone who can't see removed fields doesn't learn of it.
    expect((await kim.ask('GET', `/types/${type.id}`)).json.lanes).toBe(undefined)
    const cleared = await owner.ask('PATCH', `/types/${type.id}`, { marker: hid.json.marker, lanes: null })
    expect([cleared.status, cleared.json.lanes]).toEqual([200, undefined])
    // A new type can say it at once, of a new field by its name.
    const made = await make(owner, animal({ name: 'Goat', plural: 'Goats', lanes: 'Health' }))
    expect(made.lanes).toBe(made.fields.find(each => each.key === 'health')!.id)
  })
})
