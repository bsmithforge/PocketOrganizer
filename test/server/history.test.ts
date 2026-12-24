// Earlier versions of entries: when one starts, what each says has changed, and who sees what of it.

import { expect, test } from 'vitest'
import { newId } from '../../src/server/data/ids.ts'
import type { Change } from '../../src/shared/history.ts'
import { onBothEngines } from './engines.ts'
import { send } from './file-tools.ts'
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

onBothEngines('a version', db => {
  test('is everything that one person writes until they stop for a while', async () => {
    const world = await setUp(db())
    const { ed, jo, goats } = world
    const entry = await make(ed, goats, { nick: 'a' })
    await edit(ed, entry, { nick: 'ab' })
    await edit(ed, entry, { nick: 'abc' })
    const { items, ...rest } = await history(ed, entry)
    expect(rest).toEqual({ title: 'One', type: goats.id, next: null, most: 50, isCut: false, linked: [] })
    expect(items).toEqual([
      {
        id: expect.any(String),
        kind: 'added',
        by: { id: ed.id, name: 'Ed' },
        since: expect.any(String),
        at: expect.any(String),
        changes: [],
      },
    ])
    expect(items[0]!.at >= items[0]!.since).toBe(true)

    // Someone else starts another, and so does the first one after them.
    await edit(jo, entry, { nick: 'b' })
    await edit(jo, entry, { nick: 'bc' })
    await edit(ed, entry, { nick: 'c' })
    expect((await history(ed, entry)).items.map(each => [each.kind, each.by.name])).toEqual([
      ['changed', 'Ed'],
      ['changed', 'Jo'],
      ['added', 'Ed'],
    ])

    // So does a pause of more than 30 minutes, but a shorter one doesn't.
    await longAgo(db(), entry.id, 29)
    await edit(ed, entry, { nick: 'cd' })
    expect(await kindsOf(ed, entry)).toHaveLength(3)
    await longAgo(db(), entry.id, 31)
    await edit(ed, entry, { nick: 'd' })
    const now = await history(ed, entry)
    expect(now.items).toHaveLength(4)
    expect(now.items.map(each => each.changes)).toEqual(
      [
        ['cd', 'd'],
        ['bc', 'cd'],
        ['abc', 'bc'],
      ]
        .map(([was, now]) => [{ id: field(goats, 'Nick').id, name: 'Nick', kind: 'text', how: 'changed', was, now }])
        .concat([[]]),
    )
  })

  test('is started anew after going back to one', async () => {
    const world = await setUp(db())
    const { ed, jo, goats } = world
    const entry = await make(ed, goats, { nick: 'a' })
    await edit(jo, entry, { nick: 'b' })
    await restore(jo, entry, 1)
    await edit(jo, entry, { nick: 'c' })
    expect(await kindsOf(ed, entry)).toEqual(['changed', 'restored', 'changed', 'added'])
    expect(await changed(ed, entry)).toMatchObject([{ was: 'a', now: 'c' }])
  })

  test('is not made by the log, by a new key, or by saving the same again', async () => {
    const world = await setUp(db())
    const { ed, jo, goats } = world
    const friend = await make(ed, goats, { name: 'Friend' })
    const photo = await put(world, ed)
    const given = { nick: 'a', body: 'x', weight: 1, words: ['a'], friends: [friend.id], photos: [photo], mood: 'shy' }
    const extra = [{ name: 'Horn', kind: 'number', value: 2 }]
    const entry = await make(ed, goats, given, { extra })

    const items = [{ text: 'A note' }, { field: 'mood', value: 'bold' }]
    for (const item of items) expect((await jo.ask('POST', `/entries/${entry.id}/log`, item)).status).toBe(201)
    expect((await look(jo, entry)).values.mood).toBe('bold')
    expect((await edit(jo, entry, {}, { key: 'other' })).key).toBe('other')
    const { mood: _, ...same } = given
    await edit(jo, entry, same, { extra: [{ id: entry.extra[0]!.id, value: 2 }] })
    expect(await kindsOf(ed, entry)).toEqual(['added'])

    // What was added to the log doesn't make it go on either.
    await longAgo(db(), entry.id)
    const before = (await history(ed, entry)).items[0]!.at
    await ed.ask('POST', `/entries/${entry.id}/log`, { text: 'Another' })
    await edit(ed, entry, {}, { key: 'third' })
    expect((await history(ed, entry)).items).toMatchObject([{ kind: 'added', at: before }])
    await edit(ed, entry, { nick: 'b' })
    expect(await changed(ed, entry)).toMatchObject([{ name: 'Nick', was: 'a', now: 'b' }])
  })

  test('is left alone by the trash', async () => {
    const world = await setUp(db())
    const { ed, vi, goats } = world
    const entry = await make(ed, goats, {})
    await ed.ask('DELETE', `/entries/${entry.id}`)
    expect(await version(ed, entry, 0)).toMatchObject({ isNow: true, mayRestore: false })
    expect((await vi.ask('GET', `/entries/${entry.id}/history`)).status).toBe(404)
    await ed.ask('POST', `/entries/${entry.id}/restore`)
    expect(await kindsOf(vi, entry)).toEqual(['added'])
  })
})

onBothEngines('what a version says has changed', db => {
  test('for every kind of field', async () => {
    const world = await setUp(db())
    const { ed, jo, goats } = world
    const [a, b] = [await make(ed, goats, { name: 'A' }), await make(ed, goats, { name: 'B' })]
    const [one, two] = [await put(world, jo, '1.txt'), await put(world, ed, '2.txt')]
    const values: [string, unknown, unknown, unknown?, unknown?][] = [
      ['Nick', 'x', 'y'],
      ['Weight', 1.5, 2],
      ['Fed', false, true],
      ['Born', '2026-02-28', '2026-03-01'],
      [
        'Seen',
        '2026-12-15T13:00:00Z',
        '2026-12-15T14:00:00Z',
        { at: '2026-12-15T13:00:00.000Z', zone: 'Europe/Paris' },
        { at: '2026-12-15T14:00:00.000Z', zone: 'Europe/Paris' },
      ],
      ['Status', option(goats, 'Status', 'Wild'), option(goats, 'Status', 'Calm')],
      [
        'Colors',
        [option(goats, 'Colors', 'Black')],
        [option(goats, 'Colors', 'White'), option(goats, 'Colors', 'Brown')],
      ],
      ['Words', ['a', 'b'], ['b', 'a']],
      ['Friends', [a.id], [b.id, a.id]],
      ['Home', [a.id], [b.id]],
      ['Photos', [one], [two]],
      ['Site', 'https://a.example', 'https://b.example'],
      ['Mail', 'a@example.com', 'b@example.com'],
      ['Call', '+33 1 23 45 67 89', '+33 1 23 45 67 80'],
    ]
    const long: [string, string, string][] = [
      ['Story', 'one\ntwo', 'one\nthree'],
      ['Body', '**one**', 'one'],
    ]
    const all = [...values, ...long]
    const given = (at: 1 | 2) => Object.fromEntries(all.map(each => [field(goats, each[0]).id, each[at]]))
    const inOrder = (changes: Change[]) =>
      changes.toSorted(
        (x, y) => goats.fields.findIndex(each => each.id === x.id) - goats.fields.findIndex(each => each.id === y.id),
      )
    const about = (name: string) => {
      const { id, kind, unit } = field(goats, name)
      return { id, name, kind, ...(unit ? { unit } : {}) }
    }
    const entry = await make(ed, goats, {})
    const expected = (how: Change['how'], was: 0 | 1 | 2, now: 0 | 1 | 2) =>
      inOrder([
        ...values.map(each => {
          const said = (at: 0 | 1 | 2) => (at ? { value: each[at + 2] ?? each[at] } : {})
          const [x, y] = [said(was), said(now)]
          return {
            ...about(each[0]),
            how,
            ...('value' in x ? { was: x.value } : {}),
            ...('value' in y ? { now: y.value } : {}),
          }
        }),
        // Long texts are left out, because they are only compared when someone opens the version.
        ...long.map(each => ({ ...about(each[0]), how })),
      ])

    await edit(jo, entry, given(1))
    expect(await changed(ed, entry)).toEqual(expected('added', 0, 1))
    await edit(ed, entry, given(2))
    expect(await changed(ed, entry)).toEqual(expected('changed', 1, 2))
    const opened = await version(ed, entry, 0)
    const now = await look(ed, entry)
    expect(opened.values).toEqual(now.values)
    expect(opened.was!.values).toMatchObject({ story: 'one\ntwo', body: '**one**', photos: [one] })
    expect(opened).toMatchObject({ title: 'One', type: goats.id, isNow: true, mayRestore: false, marker: now.marker })
    expect(opened.linked.map(each => each.title).sort()).toEqual(['A', 'B'])
    expect(opened.files.map(each => each.id).sort()).toEqual([one, two].sort())

    await edit(jo, entry, Object.fromEntries(all.map(each => [field(goats, each[0]).id, null])))
    expect(await changed(ed, entry)).toEqual(expected('removed', 2, 0))
    expect((await version(ed, entry, 0)).values).toEqual({ name: 'One' })
    const older = await version(ed, entry, 1)
    expect(older).toMatchObject({ isNow: false, mayRestore: true })
    expect(older.values).toEqual(now.values)
    const first = await version(ed, entry, 3)
    expect(first).toMatchObject({ kind: 'added', values: { name: 'One' }, changes: [] })
    expect(first).not.toHaveProperty('was')
  })

  test('for fields that only this entry has', async () => {
    const world = await setUp(db())
    const { ed, jo, goats } = world
    const friend = await make(ed, goats, { name: 'Friend' })
    const photo = await put(world, jo)
    const entry = await make(ed, goats, {})
    const ids = Array.from({ length: 5 }, newId)
    const [horn, tale, mates, pics, blank] = ids
    await edit(
      jo,
      entry,
      {},
      {
        extra: [
          { id: horn, name: 'Horn', kind: 'number', unit: 'cm', value: 4 },
          { id: tale, name: 'Tale', kind: 'long_text', value: 'Once' },
          { id: mates, name: 'Mates', kind: 'link', value: [friend.id] },
          { id: pics, name: 'Pics', kind: 'file', value: [photo] },
          { id: blank, name: 'Blank', kind: 'text' },
        ],
      },
    )
    const about = { extra: true, how: 'added' }
    expect(await changed(ed, entry)).toEqual([
      { ...about, id: horn, name: 'Horn', kind: 'number', unit: 'cm', now: 4 },
      { ...about, id: tale, name: 'Tale', kind: 'long_text' },
      { ...about, id: mates, name: 'Mates', kind: 'link', now: [friend.id] },
      { ...about, id: pics, name: 'Pics', kind: 'file', now: [photo] },
      { ...about, id: blank, name: 'Blank', kind: 'text' },
    ])
    expect((await history(ed, entry)).linked).toMatchObject([{ title: 'Friend' }])
    expect((await version(ed, entry, 0)).files).toMatchObject([{ id: photo }])

    // One is renamed, one changes both, one only says something else, and the others are removed.
    await edit(
      ed,
      entry,
      {},
      {
        extra: [
          { id: horn, name: 'Horns', value: 5 },
          { id: tale, value: 'Twice' },
          { id: blank, name: 'Empty' },
          { id: mates, remove: true },
          { id: pics, remove: true },
        ],
      },
    )
    expect(await changed(ed, entry)).toEqual([
      { id: horn, name: 'Horns', kind: 'number', unit: 'cm', extra: true, how: 'renamed', was: 'Horn' },
      { id: horn, name: 'Horns', kind: 'number', unit: 'cm', extra: true, how: 'changed', was: 4, now: 5 },
      { id: tale, name: 'Tale', kind: 'long_text', extra: true, how: 'changed' },
      { id: blank, name: 'Empty', kind: 'text', extra: true, how: 'renamed', was: 'Blank' },
      { id: mates, name: 'Mates', kind: 'link', extra: true, how: 'removed', was: [friend.id] },
      { id: pics, name: 'Pics', kind: 'file', extra: true, how: 'removed', was: [photo] },
    ])
    const { was } = await version(ed, entry, 0)
    expect(was!.extra.map(each => [each.name, each.value])).toEqual([
      ['Horn', 4],
      ['Tale', 'Once'],
      ['Mates', [friend.id]],
      ['Pics', [photo]],
      ['Blank', undefined],
    ])
  })

  test('without fields that are hidden or that keep every value in the log', async () => {
    const world = await setUp(db())
    const { ed, jo, goats, vi } = world
    const entry = await make(ed, goats, { nick: 'secret one', weight: 1, mood: 'shy', story: 'a' })
    await edit(jo, entry, { nick: 'secret two', weight: 2, story: 'b' })
    await setField(world, goats, 'Nick', { hidden: true })
    await setField(world, goats, 'Weight', { running: true })
    for (const who of [ed, vi]) {
      expect((await changed(who, entry)).map(each => each.name)).toEqual(['Story'])
      for (const at of [0, 1]) {
        const answer = JSON.stringify([await history(who, entry), await version(who, entry, at)])
        for (const word of ['secret', 'shy', 'Nick', '"nick"', 'weight']) expect(answer).not.toContain(word)
      }
    }
    // Back again, they are there as before.
    await setField(world, goats, 'Nick', { hidden: false })
    expect((await changed(vi, entry)).map(each => each.name)).toEqual(['Nick', 'Story'])
  })

  test('names nothing that someone can not see', async () => {
    const world = await setUp(db())
    const { sam, keeper, ed, goats, vault } = world
    const [gold, silver] = [await make(sam, vault, { name: 'Gold' }), await make(sam, vault, { name: 'Silver' })]
    const friend = await make(sam, goats, { name: 'Friend' })
    const entry = await make(sam, goats, {}, { extra: [{ name: 'Mates', kind: 'link', value: [gold.id] }] })
    const text = `[x](entry:${gold.id})`
    await edit(keeper, entry, { friends: [friend.id, gold.id, silver.id], home: gold.id, body: text })
    await edit(sam, entry, { home: silver.id, friends: [silver.id] })

    expect(await changed(keeper, entry)).toMatchObject([
      { name: 'Friends', was: [friend.id, gold.id, silver.id], now: [silver.id] },
      { name: 'Home', was: [gold.id], now: [silver.id] },
    ])
    expect((await history(keeper, entry)).linked.map(each => each.title).sort()).toEqual(['Friend', 'Gold', 'Silver'])
    // One secret for another looks the same from outside, so nothing is said about it. Nor about a secret alone.
    const [only, ...more] = await changed(ed, entry)
    expect(more).toEqual([])
    expect(only).toMatchObject({ name: 'Friends', how: 'removed', was: [friend.id] })
    expect(only!.now).toBeUndefined()
    for (const at of [0, 1, 2]) {
      const opened = await version(ed, entry, at)
      expect(opened.linked.every(each => each.title === 'Friend')).toBe(true)
      expect(opened.extra[0]).not.toHaveProperty('value')
      expect(opened.values).not.toHaveProperty('home')
      const { body: _, ...values } = opened.values
      const { body: __, ...before } = opened.was?.values ?? {}
      const answer = JSON.stringify([await history(ed, entry), { ...opened, values, was: before }])
      for (const word of ['Gold', 'Silver', gold.id, silver.id]) expect(answer).not.toContain(word)
    }
  })
})

onBothEngines('a version with nothing to say', db => {
  test('is left out of the list, and can still be opened', async () => {
    const world = await setUp(db())
    const { sam, ed, jo, vi, keeper, goats, vault } = world
    const [gold, silver] = [await make(sam, vault, { name: 'Gold' }), await make(sam, vault, { name: 'Silver' })]
    const entry = await make(sam, goats, { nick: 'a', home: gold.id })
    await edit(jo, entry, { nick: 'b' })
    await edit(keeper, entry, { home: silver.id })
    // Someone who wrote something and took it back has changed nothing in the end.
    await edit(ed, entry, { story: 'Hm' })
    expect((await changed(vi, entry)).map(each => each.name)).toEqual(['Story'])
    await edit(ed, entry, { story: null })

    const by = async (who: typeof ed) => (await history(who, entry)).items.map(each => each.by.name)
    expect(await by(keeper)).toEqual(['Keeper', 'Jo', 'Sam'])
    const [secret] = (await history(keeper, entry)).items
    for (const who of [ed, vi]) {
      expect(await by(who)).toEqual(['Jo', 'Sam'])
      const opened = await version(who, entry, secret!.id)
      expect(opened.changes).toEqual([])
      expect(opened.values).not.toHaveProperty('home')
    }
    await setField(world, goats, 'Nick', { hidden: true })
    expect(await by(vi)).toEqual(['Sam'])
    expect(await by(keeper)).toEqual(['Keeper', 'Sam'])
    expect(await history(vi, entry)).toMatchObject({ isCut: false })
    // Going back is always worth a line, and so is how it began.
    await setField(world, goats, 'Nick', { hidden: false })
    const jos = (await history(ed, entry)).items[0]!.id
    await edit(ed, entry, { nick: 'c' })
    await restore(ed, entry, jos)
    await setField(world, goats, 'Nick', { hidden: true })
    expect(await kindsOf(vi, entry)).toEqual(['restored', 'added'])
  })
})

onBothEngines('who sees a version', db => {
  test('are those who see the entry, and nobody else learns that there is one', async () => {
    const world = await setUp(db())
    const { sam, ed, vi, keeper, vault, goats } = world
    const gold = await make(sam, vault, { name: 'Gold' })
    const goat = await make(sam, goats, {})
    const { id } = (await history(sam, gold)).items[0]!
    const nothing = await ed.ask('GET', `/entries/${newId()}/history`)
    expect(nothing.status).toBe(404)
    const same = { status: 404, json: nothing.json }
    for (const who of [ed, vi])
      for (const path of ['', `/${id}`])
        expect(await who.ask('GET', `/entries/${gold.id}/history${path}`)).toMatchObject(same)
    expect(await tryRestore(ed, gold, id, '1-1')).toMatchObject(same)
    expect(await kindsOf(keeper, gold)).toEqual(['added'])
    // A version belongs to its own entry only, and one that never was isn't there either.
    for (const other of [id, newId(), 'x']) {
      expect(await sam.ask('GET', `/entries/${goat.id}/history/${other}`)).toMatchObject(same)
      expect(await tryRestore(sam, goat, other)).toMatchObject(same)
    }
    // Looking is enough to read it, but not to bring it back.
    expect(await version(vi, goat, 0)).toMatchObject({ kind: 'added', mayRestore: false })
    const mine = (await history(vi, goat)).items[0]!.id
    expect(await tryRestore(vi, goat, mine)).toMatchObject({ status: 403, codes: ['not_allowed'] })
  })

  test('is never someone from another brand', async () => {
    const world = await setUp(db())
    const { sam, goats } = world
    const entry = await make(sam, goats, {})
    const { id } = (await history(sam, entry)).items[0]!
    const { brand_id } = await db()
      .selectFrom('entries')
      .select('brand_id')
      .where('id', '=', entry.id)
      .executeTakeFirstOrThrow()
    const brand = await db().selectFrom('brands').selectAll().where('id', '=', brand_id).executeTakeFirstOrThrow()
    const other = newId()
    await db()
      .insertInto('brands')
      .values({ ...brand, id: other })
      .execute()
    // Everyone is in the other one from now on.
    await db().updateTable('members').set({ brand_id: other }).execute()
    expect((await sam.ask('GET', '/session')).status).toBe(200)
    for (const path of ['', `/${id}`])
      expect((await sam.ask('GET', `/entries/${entry.id}/history${path}`)).status).toBe(404)
    expect((await tryRestore(sam, entry, id, entry.marker)).status).toBe(404)
  })

  test('opens files that only a version has, if they could bring them back', async () => {
    const world = await setUp(db())
    const { ed, jo, vi, boss, goats } = world
    const [photo, drawn] = [await put(world, ed, 'photo.txt'), await put(world, ed, 'drawn.txt')]
    const body = `![x](file:${drawn})`
    const entry = await make(ed, goats, { photos: [photo], body })
    for (const each of [photo, drawn]) expect(await opens(vi, each)).toBe(true)
    await edit(jo, entry, { photos: null, body: null })
    for (const each of [photo, drawn]) {
      for (const who of [ed, jo, boss]) expect(await opens(who, each)).toBe(true)
      expect(await opens(vi, each)).toBe(false)
      expect((await send(world, vi, 'GET', `/files/${each}/content`)).status).toBe(404)
    }
    const names = async (who: typeof ed, at: number) =>
      (await version(who, entry, at)).files.map(each => each.name).sort()
    expect(await names(jo, 0)).toEqual(['drawn.txt', 'photo.txt'])
    expect(await names(jo, 1)).toEqual(['drawn.txt', 'photo.txt'])
    expect(await names(vi, 1)).toEqual([])

    // They are told where it was, without counting an entry that still has it as one from before.
    const { json } = await jo.ask('GET', `/files/${photo}`)
    expect(json).toMatchObject({ entries: 1, elsewhere: false, uses: [{ id: entry.id, isPast: true, fields: [] }] })
    const other = await make(jo, goats, { name: 'Two', photos: [photo] })
    const seen = (await vi.ask('GET', `/files/${photo}`)).json
    // That another entry had it once isn't a secret, because the history of that entry says so.
    expect(seen).toMatchObject({ entries: 1, elsewhere: false, uses: [{ id: other.id, isPast: false }] })
    expect((await jo.ask('GET', `/files/${photo}`)).json.uses).toHaveLength(2)
    // If the field is hidden, nobody opens it because of its versions.
    await edit(ed, other, { photos: null })
    await setField(world, goats, 'Photos', { hidden: true })
    for (const who of [jo, vi, boss]) expect(await opens(who, photo)).toBe(false)
    expect(await opens(jo, drawn)).toBe(true)
  })
})
