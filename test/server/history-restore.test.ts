// Going back to an earlier version, what was given up in a conflict, and removing the oldest versions.

import { expect, test } from 'vitest'
import { trimHistory } from '../../src/server/actions/history.ts'
import type { Database } from '../../src/server/data/database.ts'
import { newId } from '../../src/server/data/ids.ts'
import { startingAccess } from '../../src/shared/access.ts'
import { versionsKept } from '../../src/shared/brand.ts'
import { most } from '../../src/shared/types.ts'
import type { Browser } from './browser.ts'
import { onBothEngines } from './engines.ts'
import {
  changed,
  edit,
  field,
  history,
  kindsOf,
  longAgo,
  look,
  make,
  opens,
  option,
  put,
  restore,
  setField,
  setUp,
  tryRestore,
  version,
} from './history-tools.ts'

const mostVersions = versionsKept.usual

const actions = async (db: Database) =>
  (await db.selectFrom('activity').select(['action', 'details']).orderBy('id').execute()).filter(each =>
    ['entry_changed', 'version_restored'].includes(each.action),
  )
/** Gives up something, without changing anything else. */
const giveUp = (who: Browser, entry: { id: string }, values: object, extra: object[] = [], id = newId()) =>
  edit(who, entry, {}, { asides: [{ id, values, extra }] })

onBothEngines('going back to a version', db => {
  test('brings everything back, and can be undone the same way', async () => {
    const world = await setUp(db())
    const { ed, jo, vi, goats } = world
    const [a, b] = [await make(ed, goats, { name: 'A' }), await make(ed, goats, { name: 'B' })]
    const photo = await put(world, ed)
    const entry = await make(
      ed,
      goats,
      {
        ...{
          nick: 'x',
          story: 'one\ntwo',
          body: `**b** ![p](file:${photo}) [a](entry:${a.id})`,
          weight: 2,
          fed: false,
        },
        ...{ born: '2026-02-28', seen: '2026-12-15T13:00:00Z', words: ['b', 'a'], friends: [b.id, a.id], home: a.id },
        ...{ status: 'wild', colors: ['White', 'Black'], photos: [photo], site: 'https://a.example' },
        ...{ mail: 'a@example.com', call: '+33 1 23 45 67 89' },
      },
      {
        extra: [
          { name: 'Horn', kind: 'number', unit: 'cm', value: 3 },
          { name: 'Mates', kind: 'link', value: [b.id] },
          { name: 'Empty', kind: 'text' },
        ],
      },
    )
    const all = { ...entry.values }
    const nulls = Object.fromEntries(Object.keys(all).map(each => [each, null]))
    const gone = entry.extra.map(({ id }) => ({ id, remove: true }))
    const emptied = await edit(jo, entry, { ...nulls, name: 'Nothing' }, { extra: gone, key: 'mine' })
    expect([emptied.values, emptied.extra]).toEqual([{ name: 'Nothing' }, []])
    const { items } = await history(ed, entry)

    const back = await restore(ed, entry, 1)
    expect([back.values, back.extra, back.title]).toEqual([entry.values, entry.extra, 'One'])
    expect(back.linked.map(each => each.title).sort()).toEqual(['A', 'B'])
    expect(back.files.map(each => each.id)).toEqual([photo])
    // Addresses stay as they are, also when the title is another one again.
    expect(back.key).toBe('mine')
    expect(await opens(vi, photo)).toBe(true)
    const [newest, ...older] = (await history(ed, entry)).items
    expect(older).toEqual(items)
    expect(newest).toMatchObject({ kind: 'restored', from: items[1]!.at, by: { name: 'Ed' } })
    expect((await actions(db())).at(-1)).toMatchObject({ action: 'version_restored' })

    // What it said until then is a version as well, so that can be brought back too.
    const undone = await restore(jo, entry, 1)
    expect([undone.values, undone.extra]).toEqual([{ name: 'Nothing' }, []])
    const again = await restore(ed, entry, 1)
    expect([again.values, again.extra]).toEqual([entry.values, entry.extra])
    const now = await history(ed, entry)
    expect(now.items.map(each => each.kind)).toEqual(['restored', 'restored', 'restored', 'changed', 'added'])
    expect(now.items[0]!.from).toBe(now.items[2]!.at)
    expect((await ed.ask('GET', `/search?text=${'two'}`)).json.items).toMatchObject([{ id: entry.id }])
  })

  test('keeps the address from following the title afterwards', async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    const entry = await make(ed, goats, { name: 'First' })
    await longAgo(db(), entry.id)
    await edit(ed, entry, { name: 'Second' })
    const back = await restore(ed, entry, 1)
    expect((await edit(ed, entry, { name: 'Third' })).key).toBe(back.key)
  })

  test('to what it says already changes nothing', async () => {
    const world = await setUp(db())
    const { ed, jo, goats } = world
    const entry = await make(ed, goats, { nick: 'a' })
    await edit(jo, entry, { nick: 'b' })
    await edit(ed, entry, { nick: 'a' })
    const before = await look(ed, entry)
    const said = await history(ed, entry)
    for (const at of [0, 2]) expect((await restore(ed, entry, at)).marker).toBe(before.marker)
    expect(await history(ed, entry)).toEqual(said)
    expect((await actions(db())).some(each => each.action === 'version_restored')).toBe(false)
  })

  test('is only offered while that would change something', async () => {
    const world = await setUp(db())
    const { ed, jo, goats } = world
    const [same, other] = [
      { isNow: true, mayRestore: false },
      { isNow: false, mayRestore: true },
    ]
    const extra = [{ name: 'Horn', kind: 'text', value: 'x' }]
    const entry = await make(ed, goats, { nick: 'a', weight: 1 }, { extra })
    const horn = (value: string) => ({ extra: [{ id: entry.extra[0]!.id, value }] })
    await edit(jo, entry, { nick: 'b' })
    const [second, first] = (await history(ed, entry)).items.map(each => each.id)
    const says = async (id: string) => version(ed, entry, id)
    expect(await says(first!)).toMatchObject(other)
    expect(await says(second!)).toMatchObject(same)
    await restore(ed, entry, first!)
    expect(await says(first!)).toMatchObject(same)
    expect(await says(second!)).toMatchObject(other)

    const id = newId()
    await giveUp(jo, entry, { nick: 'mine' }, [], id)
    expect(await says(id)).toMatchObject(other)
    await restore(jo, entry, id)
    expect(await says(id)).toMatchObject(same)
    // Only what was given up counts, whatever else is changed.
    await edit(ed, entry, { weight: 2 })
    expect(await says(id)).toMatchObject(same)
    expect(await says(first!)).toMatchObject(other)
    await edit(ed, entry, { nick: 'c' })
    expect(await says(id)).toMatchObject(other)

    // The same goes for a field of its own.
    const now = (await history(ed, entry)).items[0]!.id
    const given = newId()
    await giveUp(ed, entry, {}, horn('mine').extra, given)
    expect(await says(given)).toMatchObject(other)
    expect(await says(now)).toMatchObject(same)
    await edit(jo, entry, {}, horn('mine'))
    expect(await says(given)).toMatchObject(same)
    expect(await says(now)).toMatchObject(other)
  })

  test('is not offered again after it brought back a field of its own', async () => {
    const world = await setUp(db())
    const { ed, jo, goats } = world
    const extra = ['Horn', 'Tail'].map(name => ({ name, kind: 'text', value: name }))
    const entry = await make(ed, goats, {}, { extra })
    await edit(jo, entry, {}, { extra: [{ id: entry.extra[0]!.id, remove: true }] })
    const old = (await history(ed, entry)).items[1]!.id
    const { marker } = await restore(ed, entry, old)
    expect((await restore(ed, entry, old)).marker).toBe(marker)
    expect(await version(ed, entry, old)).toMatchObject({ isNow: true, mayRestore: false })
  })

  test('is not offered again after it was done, if it left a field alone', async () => {
    const world = await setUp(db())
    const { ed, jo, goats } = world
    const entry = await make(ed, goats, { mood: 'shy', nick: 'a' })
    await edit(jo, entry, { nick: 'b' })
    await edit(ed, entry, { nick: 'c' })
    await setField(world, goats, 'Mood', { running: false })
    const old = (await history(ed, entry)).items[1]!.id
    const { marker } = await restore(ed, entry, old)
    expect((await restore(ed, entry, old)).marker).toBe(marker)
    expect(await version(ed, entry, old)).toMatchObject({ isNow: true, mayRestore: false })
  })

  test('is refused when someone else changed the entry, and in the trash', async () => {
    const world = await setUp(db())
    const { ed, jo, goats } = world
    const entry = await make(ed, goats, { nick: 'a' })
    const old = await edit(jo, entry, { nick: 'b' })
    const { id } = (await history(ed, entry)).items[1]!
    await edit(jo, entry, { nick: 'c' })
    expect(await tryRestore(ed, entry, id, old.marker)).toMatchObject({ status: 409, codes: ['changed'] })
    expect((await look(ed, entry)).values.nick).toBe('c')
    expect((await ed.ask('POST', `/entries/${entry.id}/history/${id}/restore`, {})).status).toBe(400)
    const more = { marker: old.marker, more: true }
    expect((await ed.ask('POST', `/entries/${entry.id}/history/${id}/restore`, more)).status).toBe(400)
    await ed.ask('DELETE', `/entries/${entry.id}`)
    expect((await tryRestore(ed, entry, id)).codes).toEqual(['in_trash'])
    expect(await version(ed, entry, 1)).toMatchObject({ isNow: false, mayRestore: false })
    await ed.ask('POST', `/entries/${entry.id}/restore`)
    expect((await restore(ed, entry, 1)).values.nick).toBe('a')

    // Of two at the same moment, one is told.
    await edit(jo, entry, { nick: 'd' })
    const { marker } = await look(ed, entry)
    const both = await Promise.all([tryRestore(ed, entry, id, marker), tryRestore(jo, entry, id, marker)])
    expect(both.map(each => each.status).sort()).toEqual([200, 409])
  })

  test('brings back links to what someone can not see, and options that were removed', async () => {
    const world = await setUp(db())
    const { sam, keeper, ed, goats, vault } = world
    const [gold, silver] = [await make(sam, vault, { name: 'Gold' }), await make(sam, vault, { name: 'Silver' })]
    const friend = await make(sam, goats, { name: 'Friend' })
    const values = {
      ...{ friends: [gold.id, friend.id], home: gold.id, status: 'wild', colors: ['Black', 'White'] },
      body: `[x](entry:${gold.id})`,
    }
    const entry = await make(sam, goats, values, { extra: [{ name: 'Mates', kind: 'link', value: [gold.id] }] })
    const extra = [{ id: entry.extra[0]!.id, remove: true }]
    await edit(
      keeper,
      entry,
      { friends: [silver.id], home: null, status: 'calm', colors: ['Brown'], body: null },
      { extra },
    )
    // Another goat still uses them, so they are hidden and not dropped.
    await make(sam, goats, { name: 'Two', status: 'wild', colors: ['Black', 'White'] })
    const left = (name: string, gone: string[]) => ({
      options: field(goats, name).options!.filter(each => !gone.includes(each.name)),
    })
    await setField(world, goats, 'Status', left('Status', ['Wild']))
    await setField(world, goats, 'Colors', left('Colors', ['Black']))

    const back = await restore(ed, entry, 1)
    expect(back.values.friends).toEqual([friend.id])
    expect(back.values).not.toHaveProperty('home')
    expect(back.values.status).toBe(option(goats, 'Status', 'Wild'))
    expect(back.values.colors).toEqual([option(goats, 'Colors', 'Black'), option(goats, 'Colors', 'White')])
    expect(back.extra[0]).toMatchObject({ name: 'Mates' })
    expect(back.extra[0]).not.toHaveProperty('value')
    // Going back is exact, also for what Ed can't see: Silver came after.
    const seen = await look(keeper, entry)
    expect(seen.values).toMatchObject({ friends: [gold.id, friend.id], home: [gold.id] })
    const links = (await keeper.ask('GET', `/entries/${gold.id}/linked-from`)).json.items
    expect(links[0].fields).toEqual(expect.arrayContaining(['Friends', 'Home', 'Mates']))
  })

  test('counts what a text links to again, also if whoever brings it back can not see that', async () => {
    const world = await setUp(db())
    const { sam, keeper, ed, goats, vault } = world
    const gold = await make(sam, vault, { name: 'Gold' })
    const entry = await make(sam, goats, { body: `[x](entry:${gold.id})` })
    const linkedFrom = async () => (await keeper.ask('GET', `/entries/${gold.id}/linked-from`)).json.items
    expect(await linkedFrom()).toMatchObject([{ fields: ['Body'] }])
    await edit(keeper, entry, { body: null })
    expect(await linkedFrom()).toEqual([])
    // Ed is given only its words, and the link comes back all the same.
    expect((await restore(ed, entry, 1)).values.body).toBe('x')
    expect(await linkedFrom()).toMatchObject([{ fields: ['Body'] }])
    expect((await look(keeper, entry)).values.body).toBe(entry.values.body)
  })

  test('leaves out what is gone, and goes by what the type is like now', async () => {
    const world = await setUp(db())
    const { sam, ed, jo, goats, boss } = world
    const [lost, sunk, kept] = [
      await make(ed, goats, { name: 'Lost' }),
      await make(ed, goats, { name: 'Sunk' }),
      await make(ed, goats, { name: 'Kept' }),
    ]
    const [one, two, three] = [
      await put(world, ed, '1.txt'),
      await put(world, ed, '2.txt'),
      await put(world, ed, '3.txt'),
    ]
    const entry = await make(ed, goats, {
      ...{ friends: [lost.id, sunk.id, kept.id], photos: [one, two, three], status: 'wild', nick: 'a', weight: 1 },
    })
    await edit(jo, entry, { friends: null, photos: null, status: null, nick: null, weight: 5 })
    await ed.ask('DELETE', `/entries/${lost.id}`)
    await boss.ask('POST', `/entries/${lost.id}/delete-for-good`)
    await ed.ask('DELETE', `/entries/${sunk.id}`)
    expect((await sam.ask('POST', `/files/${one}/delete-for-good`)).status).toBe(204)
    // One field is needed from now on, one has no room for several, one is gone, and one is in the log.
    await setField(world, goats, 'Nick', { required: true })
    await setField(world, goats, 'Photos', { many: false })
    await setField(world, goats, 'Status', { hidden: true })
    await setField(world, goats, 'Weight', { running: true })

    const back = await restore(jo, entry, 1)
    expect(back.values).toEqual({ name: 'One', nick: 'a', friends: [sunk.id, kept.id], photos: [two], weight: 5 })
    // A field that is needed can be empty in a version, and then it is empty again.
    expect((await restore(jo, entry, 1)).values).toEqual({ name: 'One', weight: 5 })
    await setField(world, goats, 'Status', { hidden: false })
    expect((await look(ed, entry)).values.status).toBeUndefined()
  })

  test('keeps fields of its own that run, and finds a name for those whose name is taken', async () => {
    const world = await setUp(db())
    const { sam, ed, jo, goats } = world
    const long = 'L'.repeat(most.name)
    const entry = await make(
      ed,
      goats,
      {},
      {
        extra: [
          { name: 'Horn', kind: 'text', value: 'short' },
          { name: 'Doses', kind: 'text', value: '5 ml', running: true },
          { name: long, kind: 'text', value: 'x' },
          { name: 'Size', kind: 'number', value: 1 },
        ],
      },
    )
    const [horn, doses, tall, size] = entry.extra
    const extra = [
      { id: horn!.id, remove: true },
      { id: tall!.id, remove: true },
      { id: size!.id, running: true },
      { name: 'New', kind: 'text', value: 'n' },
      { name: 'Runs', kind: 'text', running: true, value: 'r' },
    ]
    await edit(jo, entry, {}, { extra })
    await ed.ask('POST', `/entries/${entry.id}/log`, { field: doses!.id, value: '9 ml' })
    const { marker, fields } = (await sam.ask('GET', `/types/${goats.id}`)).json
    const more = [...fields, { name: 'horn', kind: 'number' }, { name: long, kind: 'text' }]
    const sent = await sam.ask('PATCH', `/types/${goats.id}`, { marker, fields: more })
    expect([sent.status, sent.codes]).toEqual([200, []])

    const back = await restore(ed, entry, 1)
    const named = Object.fromEntries(back.extra.map(each => [each.name, each]))
    const tallName = `${'L'.repeat(most.name - 4)} 2`
    expect(Object.keys(named).sort()).toEqual(['Doses', 'Horn 2', tallName, 'Runs', 'Size'].sort())
    expect(named['Horn 2']).toMatchObject({ id: horn!.id, value: 'short' })
    expect(named.Doses).toMatchObject({ running: true, value: '9 ml', last: { count: 2 } })
    expect(named.Size).toMatchObject({ running: true, value: 1 })
    expect(named.Runs).toMatchObject({ running: true, value: 'r' })
  })

  test('finds another name also if the next one is taken in the same version', async () => {
    const world = await setUp(db())
    const { sam, ed, jo, goats } = world
    const extra = ['Horn', 'Horn 2'].map(name => ({ name, kind: 'text', value: name }))
    const entry = await make(ed, goats, {}, { extra })
    await edit(jo, entry, {}, { extra: entry.extra.map(({ id }) => ({ id, remove: true })) })
    const { marker, fields } = (await sam.ask('GET', `/types/${goats.id}`)).json
    await sam.ask('PATCH', `/types/${goats.id}`, { marker, fields: [...fields, { name: 'Horn', kind: 'text' }] })
    const back = await restore(ed, entry, 1)
    // The one whose name is still free keeps it.
    expect(back.extra.map(each => [each.name, each.value]).sort()).toEqual([
      ['Horn 2', 'Horn 2'],
      ['Horn 3', 'Horn'],
    ])
  })
})

onBothEngines('what was given up in a conflict', db => {
  test('is a version for those who can edit, kept once, and never counts as a change', async () => {
    const world = await setUp(db())
    const { ed, jo, vi, goats } = world
    const entry = await make(ed, goats, { nick: 'a', weight: 1 }, { extra: [{ name: 'Horn', kind: 'text' }] })
    await edit(jo, entry, { nick: 'theirs' })
    const { marker } = await look(ed, entry)
    const id = newId()
    const horn = { id: entry.extra[0]!.id, value: 'mine' }
    const asides = [{ id, values: { nick: 'mine', weight: 1 }, extra: [horn] }]
    const after = await edit(ed, entry, {}, { asides })
    expect(after.marker).toBe(marker)
    expect(after.values).toEqual({ name: 'One', nick: 'theirs', weight: 1 })
    expect((await edit(ed, entry, { weight: 2 }, { asides })).values.weight).toBe(2)
    await edit(ed, entry, {}, { asides: [...asides, ...asides] })

    // It was never part of the entry, so the versions beside it say the same with and without it.
    expect(await kindsOf(ed, entry)).toEqual(['changed', 'aside', 'changed', 'added'])
    const items = (await history(ed, entry)).items
    expect(items[1]).toMatchObject({ id, by: { name: 'Ed' } })
    expect(items[1]!.changes).toMatchObject([
      { name: 'Nick', how: 'changed', was: 'theirs', now: 'mine' },
      { name: 'Horn', how: 'added', now: 'mine', extra: true },
    ])
    expect(items[0]!.changes).toMatchObject([{ name: 'Weight', was: 1, now: 2 }])
    const opened = await version(ed, entry, 1)
    expect(opened).toMatchObject({ isNow: false, mayRestore: true, values: { nick: 'mine', weight: 1 } })

    expect((await history(vi, entry)).items).toEqual(items.filter(each => each.id !== id))
    expect((await vi.ask('GET', `/entries/${entry.id}/history/${id}`)).status).toBe(404)

    // Using it after all only changes what it has.
    const tail = { id: newId(), name: 'Tail', kind: 'text', value: 'long' }
    await edit(jo, entry, { weight: 7, story: 'new' }, { extra: [tail] })
    const back = await restore(ed, entry, 2)
    expect(back.values).toEqual({ name: 'One', nick: 'mine', weight: 7, story: 'new' })
    expect(back.extra.map(each => [each.name, each.value])).toEqual([
      ['Horn', 'mine'],
      ['Tail', 'long'],
    ])
    expect((await history(ed, entry)).items[0]).toMatchObject({ kind: 'restored', from: items[1]!.at })
  })

  test('goes on with a version, even if something was given up after it', async () => {
    const world = await setUp(db())
    const { ed, jo, goats } = world
    const entry = await make(ed, goats, { nick: 'a' })
    await giveUp(jo, entry, { nick: 'b' })
    await edit(ed, entry, { nick: 'c' })
    expect(await kindsOf(ed, entry)).toEqual(['aside', 'added'])
    expect(await version(ed, entry, 1)).toMatchObject({ isNow: true, values: { nick: 'c' } })
  })

  test('never stops a save, whatever is wrong with it', async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    const entry = await make(ed, goats, { nick: 'a', mood: 'shy' })
    const wrong = {
      ...{ weight: 'heavy', status: 'Odd', name: '', nothing: 1, mood: 'bold', friends: [newId()], photos: [newId()] },
      ...{ body: 12, home: {}, words: 'x', nick: 'good' },
    }
    const extra = [
      { id: newId(), name: 'Nick', kind: 'text', value: 'same name' },
      { id: newId(), name: 'Odd', kind: 'choice', value: 'x' },
      { id: newId(), value: 'no name' },
      { id: newId(), name: 'Fine', kind: 'number', value: 3 },
      { id: newId(), name: 'Not', kind: 'number', value: 'three' },
    ]
    const asides = [
      { id: newId(), values: wrong, extra },
      { id: newId(), values: { weight: 'x' }, extra: [] },
    ]
    const saved = await edit(ed, entry, { nick: 'now' }, { asides })
    expect(saved.values).toEqual({ name: 'One', nick: 'now', mood: 'shy' })
    expect(saved.extra).toEqual([])
    const { items } = await history(ed, entry)
    expect(items.map(each => each.kind)).toEqual(['aside', 'added'])
    const { values, extra: own } = await version(ed, entry, 0)
    expect([values.nick, own.map(each => each.name)]).toEqual(['good', ['Fine']])
    expect(values.name).toBe('One')
  })

  test('keeps its files, for those who can edit', async () => {
    const world = await setUp(db())
    const { ed, jo, vi, goats } = world
    const entry = await make(ed, goats, {})
    const [photo, drawn] = [await put(world, jo, '1.txt'), await put(world, jo, '2.txt')]
    await giveUp(jo, entry, { photos: [photo], body: `![x](file:${drawn})` })
    for (const each of [photo, drawn]) {
      expect(await opens(ed, each)).toBe(true)
      expect(await opens(vi, each)).toBe(false)
    }
    const rows = await db().selectFrom('files').select('remove_at').execute()
    expect(rows).toEqual([{ remove_at: null }, { remove_at: null }])
    expect((await version(ed, entry, 0)).files).toHaveLength(2)
    expect((await restore(ed, entry, 0)).values.photos).toEqual([photo])
    expect(await opens(vi, photo)).toBe(true)
  })

  test('arrives from several people at once without stopping any', async () => {
    const world = await setUp(db())
    const { ed, jo, boss, keeper, goats } = world
    const entry = await make(ed, goats, { nick: 'a' })
    for (let round = 0; round < 5; round++) {
      const { marker } = await look(ed, entry)
      const answers = await Promise.all(
        [ed, jo, boss, keeper].map((who, i) =>
          who.ask('PATCH', `/entries/${entry.id}`, {
            marker,
            asides: [{ id: newId(), values: { nick: `${round} ${i}` } }],
          }),
        ),
      )
      expect(answers.map(each => [each.status, each.codes])).toEqual(Array(4).fill([200, []]))
    }
    expect(await kindsOf(ed, entry)).toHaveLength(21)
  })
})

onBothEngines('the oldest versions', db => {
  const trim = () => trimHistory.run(db(), undefined)
  const numbers = async (entry: { id: string }) =>
    (
      await db().selectFrom('revisions').select('number').where('entry_id', '=', entry.id).orderBy('number').execute()
    ).map(each => each.number)

  test('are removed once there are more than are kept, with their files', async () => {
    const world = await setUp(db())
    const { ed, jo, goats } = world
    const [lone, kept] = [await put(world, ed, 'lone.txt'), await put(world, ed, 'kept.txt')]
    const entry = await make(ed, goats, { nick: '1', photos: [lone, kept] })
    const other = await make(ed, goats, { name: 'Two' })
    // The last version that has the one, and the first that only has the other.
    await edit(jo, entry, { nick: '2', photos: [kept] })
    for (let i = 3; i <= mostVersions; i++) await edit(i % 2 ? ed : jo, entry, { nick: String(i) })
    await trim()
    expect(await numbers(entry)).toHaveLength(mostVersions)
    expect(await history(ed, entry)).toMatchObject({ isCut: false })
    expect((await history(ed, entry)).items.at(-1)!.kind).toBe('added')

    // Saving never removes any, but only the newest are shown.
    for (let i = 1; i <= 3; i++) await edit(i % 2 ? ed : jo, entry, { nick: String(mostVersions + i) })
    expect(await numbers(entry)).toHaveLength(mostVersions + 3)
    const before = await history(ed, entry)
    expect(before).toMatchObject({ isCut: true })
    expect(before.items).toHaveLength(mostVersions)
    const row = () => db().selectFrom('files').select('remove_at').where('id', '=', lone).executeTakeFirstOrThrow()
    expect((await row()).remove_at).toBeNull()

    await trim()
    expect(await history(ed, entry)).toEqual(before)
    expect(await numbers(entry)).toEqual(Array.from({ length: mostVersions }, (_, i) => i + 4))
    // The oldest still says what changed, because it has what was there before.
    expect(before.items.at(-1)).toMatchObject({ kind: 'changed', changes: [{ name: 'Nick', was: '3', now: '4' }] })
    expect((await row()).remove_at).not.toBeNull()
    expect(await opens(jo, kept)).toBe(true)
    expect(await kindsOf(ed, other)).toEqual(['added'])
    expect(await db().selectFrom('revision_files').selectAll().where('file_id', '=', lone).execute()).toEqual([])
  })

  test('are counted apart from what was given up, so neither pushes out the other', async () => {
    const world = await setUp(db())
    const { ed, jo, vi, goats } = world
    const entry = await make(ed, goats, { nick: 'a' })
    const asides = (from: number, count: number) =>
      Array.from({ length: count }, (_, i) => ({ id: newId(), values: { nick: `mine ${from + i}` } }))
    await edit(ed, entry, {}, { asides: asides(0, mostVersions + 2) })
    await trim()
    const kept = [1, ...Array.from({ length: mostVersions }, (_, i) => i + 4)]
    expect(await numbers(entry)).toEqual(kept)
    expect(await kindsOf(vi, entry)).toEqual(['added'])
    expect(await history(ed, entry)).toMatchObject({ isCut: false })

    // More of both in one save, and one more alone.
    const { marker } = await look(jo, entry)
    const body = { marker, values: { nick: 'b' }, asides: asides(100, 5) }
    const answer = await jo.ask('PATCH', `/entries/${entry.id}`, body)
    expect([answer.status, answer.codes]).toEqual([200, []])
    await edit(jo, entry, {}, { asides: asides(200, 1) })
    for (let i = 0; i < 2; i++) {
      const { items } = await history(vi, entry)
      expect(items).toMatchObject([{ kind: 'changed', changes: [{ was: 'a', now: 'b' }] }, { kind: 'added' }])
      await trim()
      expect(await numbers(entry)).toHaveLength(mostVersions + 2)
    }
    // Many versions leave what was given up where it is.
    for (let i = 0; i < mostVersions; i++) await edit(i % 2 ? jo : ed, entry, { nick: String(i) })
    await trim()
    expect((await kindsOf(ed, entry)).filter(each => each === 'aside')).toHaveLength(mostVersions)
    expect(await kindsOf(vi, entry)).toHaveLength(mostVersions)
    expect(await history(vi, entry)).toMatchObject({ isCut: true })
    await edit(jo, entry, {}, { asides: asides(300, 2) })
  })

  test('are there for everyone, also right after very much was given up at once', async () => {
    const world = await setUp(db())
    const { ed, vi, goats } = world
    const entry = await make(ed, goats, { nick: 'a' })
    const asides = Array.from({ length: 100 }, (_, i) => ({ id: newId(), values: { nick: `mine ${i}` } }))
    await edit(ed, entry, {}, { asides })
    expect.soft(await kindsOf(vi, entry)).toEqual(['added'])
    const opened = await ed.ask('GET', `/entries/${entry.id}/history/${asides[99]!.id}`)
    expect([opened.status, opened.codes]).toEqual([200, []])
  })
})

test('are removed every hour', () => expect(trimHistory.every).toBe(60 * 60 * 1000))

onBothEngines('an entry that changes its type of access', db => {
  test('shows its versions to whoever can see it by then', async () => {
    const world = await setUp(db())
    const { sam, ed, vi, goats } = world
    const entry = await make(ed, goats, { nick: 'a' })
    await giveUp(ed, entry, { nick: 'b' })
    await longAgo(db(), entry.id)
    const found = (await sam.ask('GET', `/members/${vi.id}`)).json
    const access = { ...startingAccess.viewer, types: { [goats.id]: 'edit' } }
    expect((await sam.ask('PATCH', `/members/${vi.id}`, { marker: found.marker, access })).status).toBe(200)
    expect(await kindsOf(vi, entry)).toEqual(['aside', 'added'])
    expect((await restore(vi, entry, 0)).values.nick).toBe('b')
    expect(await changed(vi, entry)).toMatchObject([{ was: 'a', now: 'b' }])
  })
})
