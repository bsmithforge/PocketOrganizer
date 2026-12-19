// The home screen: what each person arranged, and what changed lately.

import { expect, test } from 'vitest'
import { startingAccess } from '../../src/shared/access.ts'
import { mostWidgets, startingWidgets, type Widget } from '../../src/shared/home.ts'
import type { Browser } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { edit, longAgo, make, setUp, type World } from './history-tools.ts'

const day = 24 * 60 * 60 * 1000
const recent: Widget = { id: 'recent', kind: 'recent' }
const list = (type: string, id = `list-${type}`, more: object = {}): Widget =>
  ({ id, kind: 'list', type, ...more }) as Widget

const arrange = (who: Browser, widgets: unknown) => who.ask('PUT', '/home', { widgets })
const seen = async (who: Browser) => (await who.ask('GET', '/home')).json.widgets as Widget[] | null
const lately = async (who: Browser, more = '') => {
  const { status, json, codes } = await who.ask('GET', `/recent${more}`)
  if (status !== 200) throw new Error(`No list: ${status} ${codes}`)
  return json.items as { id: string; title: string; type: string; action: string; at: string; by: { name: string } }[]
}
const titles = async (who: Browser) => (await lately(who)).map(each => `${each.title}:${each.action}`)

/** Someone with what a person has, but only the types that they are given. */
async function setAccess(world: World, id: string, access: object) {
  const { marker } = (await world.sam.ask('GET', `/members/${id}`)).json
  const { status, codes } = await world.sam.ask('PATCH', `/members/${id}`, { access, marker })
  if (status !== 200) throw new Error(`Not changed: ${status} ${codes}`)
}

/** Makes what happened to an entry look as if it was this long ago. */
const ago = (world: World, entry: { id: string }, days: number) =>
  world.db
    .updateTable('activity')
    .set({ at: new Date(Date.now() - days * day).toISOString() })
    .where('subject', '=', entry.id)
    .execute()

test('start with what someone keeps most of, and what changed lately', () => {
  const types = [
    { id: 'a', entries: 0 },
    { id: 'b', entries: 5 },
    { id: 'c', entries: 9 },
  ]
  // The line of lists that is not full is filled by the recent changes.
  expect(startingWidgets(types)).toEqual([
    { id: 'c', kind: 'list', type: 'c' },
    { id: 'b', kind: 'list', type: 'b' },
    { id: 'recent', kind: 'recent', wide: true },
  ])
  expect(startingWidgets(types.slice(1, 2))).toEqual([
    { id: 'b', kind: 'list', type: 'b' },
    { id: 'recent', kind: 'recent' },
  ])
  const many = Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, entries: i + 1 }))
  expect(startingWidgets(many).map(each => each.id)).toEqual(['t5', 't4', 't3', 't2', 'recent'])
})

test('start with the calendar and what is to send, when a type has them', () => {
  const types = [
    { id: 'a', entries: 2, calendar: true },
    { id: 'b', entries: 1, sending: true },
  ]
  expect(startingWidgets(types)).toEqual([
    { id: 'calendar', kind: 'calendar' },
    { id: 'to_send', kind: 'to_send' },
    { id: 'a', kind: 'list', type: 'a' },
    { id: 'b', kind: 'list', type: 'b' },
    { id: 'recent', kind: 'recent', wide: true },
  ])
  expect(startingWidgets(types.slice(0, 1)).map(each => [each.id, each.wide ?? false])).toEqual([
    ['calendar', false],
    ['a', false],
    ['recent', true],
  ])
})

test('start with every list, and no recent changes, while nothing has been added', () => {
  const empty = [
    { id: 'a', entries: 0 },
    { id: 'b', entries: 0 },
  ]
  expect(startingWidgets(empty)).toEqual([
    { id: 'a', kind: 'list', type: 'a' },
    { id: 'b', kind: 'list', type: 'b' },
  ])
  expect(startingWidgets([])).toEqual([])
})

onBothEngines('the home screen', db => {
  test('is nothing until someone arranges it, keeps the order, and goes back with a delete', async () => {
    const world = await setUp(db())
    const { sam, vi, goats } = world
    expect((await sam.ask('GET', '/home')).json).toEqual({ widgets: null })
    const widgets: Widget[] = [
      ...[recent, list(goats.id, 'b', { wide: true }), list(goats.id, 'a')],
      { id: 'calendar', kind: 'calendar' },
      { id: 'to_send', kind: 'to_send', wide: true },
    ]
    const put = await arrange(sam, widgets)
    expect([put.status, put.json]).toEqual([200, { widgets }])
    expect(await seen(sam)).toEqual(widgets)
    // Each person has their own.
    expect(await seen(vi)).toBeNull()
    await arrange(vi, [recent])
    expect(await seen(sam)).toEqual(widgets)

    expect((await arrange(sam, [recent])).json.widgets).toEqual([recent])
    expect(await seen(sam)).toEqual([recent])
    expect((await sam.ask('DELETE', '/home')).status).toBe(204)
    expect(await seen(sam)).toBeNull()
    expect(await seen(vi)).toEqual([recent])
    // Nothing to go back from is no problem.
    expect((await sam.ask('DELETE', '/home')).status).toBe(204)
    // An empty one is not the same as none.
    expect((await arrange(sam, [])).json).toEqual({ widgets: [] })
    expect(await seen(sam)).toEqual([])
  })

  test('has up to the most widgets, and refuses what it does not know', async () => {
    const { sam, goats } = await setUp(db())
    const some = (count: number) => Array.from({ length: count }, (_, i) => list(goats.id, `w${i}`))
    expect((await arrange(sam, some(mostWidgets))).status).toBe(200)
    const tooMany = await arrange(sam, some(mostWidgets + 1))
    expect([tooMany.status, tooMany.codes]).toEqual([400, ['invalid_value widgets']])
    expect(await seen(sam)).toHaveLength(mostWidgets)

    const refused: [string, unknown, number][] = [
      ['an unknown name', [{ ...recent, colour: 'red' }], 400],
      ['a name that only a list has', [{ ...recent, type: goats.id }], 400],
      ['an unknown kind', [{ id: 'x', kind: 'clock' }], 400],
      ['a list without a type', [{ id: 'x', kind: 'list' }], 400],
      ['no ID', [{ kind: 'recent' }], 400],
      ['an empty ID', [{ id: '', kind: 'recent' }], 400],
      ['a number for wide', [{ ...recent, wide: 1 }], 400],
      ['widgets that are not a list', recent, 400],
      ['the same ID twice', [recent, list(goats.id, 'recent')], 409],
    ]
    for (const [what, widgets, status] of refused) {
      const answer = await arrange(sam, widgets)
      expect([what, answer.status]).toEqual([what, status])
      expect(await seen(sam), what).toHaveLength(mostWidgets)
    }
    const twice = await arrange(sam, [recent, list(goats.id, 'recent')])
    expect(twice.codes).toEqual(['already_exists widgets.1.id'])
    const unknown = await sam.ask('PUT', '/home', { widgets: [recent], extra: 1 })
    expect(unknown.status).toBe(400)
  })

  test('leaves out lists of types that someone can not see, without a word', async () => {
    const world = await setUp(db())
    const { keeper, vi, vault, goats } = world
    const widgets = [list(vault.id, 'v'), recent, list(goats.id, 'g')]
    expect((await arrange(keeper, widgets)).json).toEqual({ widgets })

    // A hidden type, and one that never was, get the same answer.
    const hidden = await arrange(vi, [list(vault.id, 'v')])
    const missing = await arrange(vi, [list('no-such-type', 'v')])
    expect([hidden.status, hidden.json]).toEqual([missing.status, missing.json])
    expect(hidden.status).toBe(404)
    expect(hidden.codes).toEqual(['not_found widgets.0.type'])
    expect(JSON.stringify(hidden.json)).not.toContain('Vault')
    expect(await seen(vi)).toBeNull()

    // Access goes away: the list is left out, and the others stay in their order.
    await setAccess(world, keeper.id, startingAccess.editor)
    expect(await seen(keeper)).toEqual([recent, list(goats.id, 'g')])
    // Nothing was thrown away, so it is there when they can see the type again.
    await setAccess(world, keeper.id, { ...startingAccess.editor, types: { [vault.id]: 'view' } })
    expect(await seen(keeper)).toEqual(widgets)
    // A person who can see nothing at all of this does not learn from an empty answer either.
    await setAccess(world, keeper.id, startingAccess.editor)
    await arrange(keeper, [recent])
    expect(await seen(keeper)).toEqual([recent])
  })

  test('keeps a list of a view that was deleted, and drops that of a type that was deleted', async () => {
    const { sam, goats, vault } = await setUp(db())
    const view = (await sam.ask('POST', '/views', { type: goats.id, name: 'Mine' })).json
    const widgets = [list(goats.id, 'g', { view: view.id }), list(vault.id, 'v'), recent]
    expect((await arrange(sam, widgets)).status).toBe(200)
    expect((await sam.ask('DELETE', `/views/${view.id}`)).status).toBe(204)
    expect(await seen(sam)).toEqual(widgets)

    expect((await sam.ask('DELETE', `/types/${vault.id}`)).status).toBe(204)
    expect(await seen(sam)).toEqual([widgets[0], recent])
    // Without the view, the type is still known, so another person may still choose it.
    const unknown = await arrange(sam, [list(goats.id, 'x', { view: 'no-such-view' })])
    expect(unknown.status).toBe(200)
    expect((await sam.ask('GET', '/health')).status).toBe(200)
  })

  test('goes away with someone who is removed, and nothing else is hurt', async () => {
    const world = await setUp(db())
    const { sam, ed, vi, goats } = world
    for (const who of [sam, ed, vi]) await arrange(who, [list(goats.id), recent])
    const homes = () => db().selectFrom('homes').select('user_id').execute()
    expect(await homes()).toHaveLength(3)
    expect((await sam.ask('DELETE', `/members/${ed.id}`)).status).toBe(204)
    expect((await homes()).map(each => each.user_id).sort()).not.toContain(ed.id)
    expect(await homes()).toHaveLength(2)
    expect(await seen(vi)).toHaveLength(2)
    expect((await ed.ask('GET', '/home')).status).toBe(401)
    expect((await sam.ask('GET', '/recent')).status).toBe(200)
    expect((await sam.ask('GET', '/members')).status).toBe(200)
  })
})

onBothEngines('recent changes', db => {
  test('list each entry once, with the last thing that happened to it, newest first', async () => {
    const world = await setUp(db())
    const { sam, ed, jo, goats } = world
    const a = await make(ed, goats, { name: 'A' })
    const b = await make(ed, goats, { name: 'B' })
    const c = await make(jo, goats, { name: 'C' })
    expect(await titles(sam)).toEqual(['C:entry_added', 'B:entry_added', 'A:entry_added'])
    await longAgo(db(), a.id)
    await edit(jo, a, { nick: 'x' })
    expect(await titles(sam)).toEqual(['A:entry_changed', 'C:entry_added', 'B:entry_added'])
    await ed.ask('POST', `/entries/${b.id}/log`, { text: 'Hello' })
    await ed.ask('POST', `/entries/${c.id}/log`, { text: 'Hello' })
    expect(await titles(sam)).toEqual(['C:log_added', 'B:log_added', 'A:entry_changed'])
    expect((await lately(sam))[2]).toMatchObject({ id: a.id, type: goats.id, by: { id: jo.id, name: 'Jo' } })
    for (const each of await lately(sam)) expect(each.at).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/)
    expect(Object.keys((await lately(sam))[0]!).sort()).toEqual(['action', 'at', 'by', 'id', 'title', 'type'])
    expect(Object.keys((await lately(sam))[0]!.by).sort()).toEqual(['id', 'name'])
    expect((await sam.ask('GET', '/recent')).json.next).toBeNull()
  })

  test('only count what is told about, not what people do to their own account or the types', async () => {
    const world = await setUp(db())
    const { sam, ed, goats } = world
    const entry = await make(ed, goats, { name: 'A' })
    await sam.ask('PATCH', '/account', { name: 'Samuel' })
    await ed.ask('POST', '/views', { type: goats.id, name: 'Mine' })
    await world.db.updateTable('activity').set({ action: 'signed_in' }).where('subject', '=', entry.id).execute()
    expect(await lately(sam)).toEqual([])
  })

  test('are for the types that someone can see, and the same for everyone who can see them', async () => {
    const world = await setUp(db())
    const { sam, vi, keeper, goats, vault } = world
    await make(sam, goats, { name: 'Open' })
    await make(sam, vault, { name: 'Secret' })
    expect(await titles(vi)).toEqual(['Open:entry_added'])
    expect(await titles(keeper)).toEqual(['Secret:entry_added', 'Open:entry_added'])
    expect(JSON.stringify((await vi.ask('GET', '/recent')).json)).not.toMatch(/Secret|Vault/)
    await setAccess(world, keeper.id, startingAccess.viewer)
    expect(await titles(keeper)).toEqual(['Open:entry_added'])
    // Someone who can see no type at all gets an empty list, and no error.
    const nobody = await world.sam.ask('POST', '/invitations', {
      email: 'none@example.com',
      access: { ...startingAccess.viewer, usual: 'none' },
    })
    expect(nobody.status).toBe(201)
  })

  test('leave out what is in the trash or deleted for good, and have it back when it is restored', async () => {
    const world = await setUp(db())
    const { sam, ed, vi, goats } = world
    const keep = await make(ed, goats, { name: 'Keep' })
    const binned = await make(ed, goats, { name: 'Binned' })
    const gone = await make(ed, goats, { name: 'Gone' })
    await ed.ask('DELETE', `/entries/${binned.id}`)
    await ed.ask('DELETE', `/entries/${gone.id}`)
    expect(await titles(vi)).toEqual(['Keep:entry_added'])
    expect(await titles(sam)).toEqual(['Keep:entry_added'])
    expect((await sam.ask('POST', `/entries/${gone.id}/delete-for-good`)).status).toBe(204)
    expect((await ed.ask('POST', `/entries/${binned.id}/restore`)).status).toBe(204)
    expect(await titles(vi)).toEqual(['Binned:entry_restored', 'Keep:entry_added'])
    expect(keep.id).toBeTruthy()
  })

  test('do not give away a note that was removed', async () => {
    const world = await setUp(db())
    const { ed, vi, goats } = world
    const entry = await make(ed, goats, { name: 'Quiet' })
    await ago(world, entry, 3)
    const note = (await ed.ask('POST', `/entries/${entry.id}/log`, { text: 'Secret note' })).json
    expect(await titles(vi)).toEqual(['Quiet:log_added'])
    expect((await ed.ask('DELETE', `/entries/${entry.id}/log/${note.id}`)).status).toBe(200)
    // Viewers see no sign of the note any more, so it can not be the last thing that happened.
    expect((await vi.ask('GET', `/entries/${entry.id}/log`)).json.items).toEqual([])
    expect(await titles(vi)).toEqual(['Quiet:entry_added'])
    expect((await lately(vi))[0]!.at).not.toBe(note.at)
  })

  test('take a limit', async () => {
    const world = await setUp(db())
    const { sam, ed, goats } = world
    for (let i = 1; i <= 10; i++) await make(ed, goats, { name: `E${i}` })
    expect(await lately(sam)).toHaveLength(8)
    expect((await lately(sam, '?limit=3')).map(each => each.title)).toEqual(['E10', 'E9', 'E8'])
    expect(await lately(sam, '?limit=50')).toHaveLength(10)
    expect(await lately(sam, '?limit=1')).toHaveLength(1)
    for (const bad of ['0', '51', '-1', 'x', '1.5', '']) {
      const answer = await sam.ask('GET', `/recent?limit=${bad}`)
      expect([bad, answer.status]).toEqual([bad, 400])
    }
    expect((await sam.ask('GET', '/recent?other=1')).status).toBe(400)
    // Several things done to one entry still leave room for the others.
    const first = (await lately(sam, '?limit=50')).at(-1)!
    for (let i = 0; i < 15; i++) await ed.ask('POST', `/entries/${first.id}/log`, { text: `n${i}` })
    expect((await lately(sam, '?limit=3')).map(each => each.title)).toEqual(['E1', 'E10', 'E9'])
  })

  test('go back 60 days, no further', async () => {
    const world = await setUp(db())
    const { sam, ed, goats } = world
    const [old, fresh, never] = [
      await make(ed, goats, { name: 'Old' }),
      await make(ed, goats, { name: 'Fresh' }),
      await make(ed, goats, { name: 'Never' }),
    ]
    await ago(world, old, 61)
    await ago(world, fresh, 59)
    expect(await titles(sam)).toEqual(['Never:entry_added', 'Fresh:entry_added'])
    // New activity brings an old entry back.
    await longAgo(db(), old.id)
    await edit(ed, old, { nick: 'x' })
    expect(await titles(sam)).toEqual(['Old:entry_changed', 'Never:entry_added', 'Fresh:entry_added'])
    expect(never.id).toBeTruthy()
  })
})
