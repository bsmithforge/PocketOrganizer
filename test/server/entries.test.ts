import { readdirSync, readFileSync } from 'node:fs'
import { expect, test, vi } from 'vitest'
import { emptyTrash } from '../../src/server/actions/trash.ts'
import type { Database } from '../../src/server/data/database.ts'
import { openFolder } from '../../src/server/data/folder.ts'
import { newId } from '../../src/server/data/ids.ts'
import { startingAccess } from '../../src/shared/access.ts'
import type { Entry } from '../../src/shared/entries.ts'
import { type EntryType, kinds } from '../../src/shared/types.ts'
import { type Browser, setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { temporaryFolder } from './temporary.ts'

const { editor, viewer } = startingAccess
const name = { name: 'Name', kind: 'text', title: true }
const nothing = newId()

async function makeType(who: Browser, input: object = {}): Promise<EntryType> {
  const song = { name: 'Song', plural: 'Songs', icon: 'music', color: 'purple', private: false, fields: [name] }
  const { status, json, codes } = await who.ask('POST', '/types', { ...song, ...input })
  if (status !== 201) throw new Error(`Not made: ${codes}`)
  return json
}
const makePlaces = (who: Browser, input: object = {}) =>
  makeType(who, { name: 'Place', plural: 'Places', key: 'place', ...input })
async function add(who: Browser, type: EntryType, values: object, more: object = {}): Promise<Entry> {
  const { status, json, codes } = await who.ask('POST', '/entries', { type: type.id, values, ...more })
  if (status !== 201) throw new Error(`Not added: ${codes}`)
  return json
}
const look = async (who: Browser, { id }: { id: string }): Promise<Entry> =>
  (await who.ask('GET', `/entries/${id}`)).json
const change = (who: Browser, { id, marker }: Entry, input: object) =>
  who.ask('PATCH', `/entries/${id}`, { marker, ...input })
const edit = async (who: Browser, entry: Entry, input: object): Promise<Entry> => {
  const { status, json, codes } = await change(who, entry, input)
  if (status !== 200) throw new Error(`Not changed: ${codes}`)
  return json
}
const trash = (who: Browser, { id }: Entry) => who.ask('DELETE', `/entries/${id}`)
const deleteForGood = (who: Browser, { id }: Entry) => who.ask('POST', `/entries/${id}/delete-for-good`)
const list = async (who: Browser, type: EntryType, more = '') =>
  (await who.ask('GET', `/entries?type=${type.id}${more}`)).json
const titles = async (who: Browser, type: EntryType, more = '') =>
  (await list(who, type, more)).items.map((each: Entry) => each.title)
const search = async (who: Browser, text: string, more = '') =>
  (await who.ask('GET', `/search?title=true&text=${encodeURIComponent(text)}${more}`)).json.items.map(
    (each: Entry) => each.title,
  )
const linkedFrom = async (who: Browser, { id }: Entry) =>
  (await who.ask('GET', `/entries/${id}/linked-from`)).json.items
const actions = async (db: Database) =>
  (await db.selectFrom('activity').select('action').where('action', 'like', 'entry%').orderBy('id').execute()).map(
    each => each.action,
  )
/** Makes it look as if the last change was this many minutes ago. */
const age = (db: Database, { id }: Entry, minutes: number) =>
  db
    .updateTable('entries')
    .set({ changed_at: new Date(Date.now() - minutes * 60_000).toISOString() })
    .where('id', '=', id)
    .execute()

onBothEngines('entries', db => {
  test('keep every kind of value, in one standard form', async () => {
    const { owner } = await setUpInstall(db())
    const place = await makePlaces(owner)
    const harbour = await add(owner, place, { name: 'Harbour' })
    const options = [{ name: 'Easy' }, { name: 'Hard' }]
    const fields = kinds
      .filter(kind => kind !== 'file')
      .map(kind => ({ name: kind, kind, ...(kind.startsWith('choice') ? { options } : {}) }))
    const type = await makeType(owner, { fields: [name, ...fields] })
    const option = (key: string, i: number) => type.fields.find(each => each.key === key)!.options![i]!.id
    const given = {
      name: '  Élan ',
      text: 'one line',
      long_text: 'two\r\nlines',
      rich_text: '**bold** "quotes" and \\ slashes',
      number: 13.1,
      toggle: false,
      date: '2026-02-28',
      date_time: '2026-12-15T14:00:00+01:00',
      choice: 'hard',
      choices: ['Easy', option('choices', 1)],
      tags: ['loud', ' loud ', 'new'],
      link: [harbour.id],
      url: 'example.com',
      email: 'al@example.com',
      phone: '+33 1 23 45 67 89',
    }
    const entry = await add(owner, type, given)
    expect(entry).toMatchObject({ type: type.id, key: 'elan', title: 'Élan', extra: [] })
    expect(entry.values).toEqual({
      ...given,
      name: 'Élan',
      long_text: 'two\nlines',
      date_time: { at: '2026-12-15T13:00:00.000Z', zone: 'Europe/Paris' },
      choice: option('choice', 1),
      choices: [option('choices', 0), option('choices', 1)],
      tags: ['loud', 'new'],
      url: 'https://example.com',
    })
    expect(entry.linked).toEqual([{ id: harbour.id, type: place.id, title: 'Harbour', trashed: false }])
    expect(entry.added).toEqual({ at: expect.any(String), by: { id: expect.any(String), name: 'Sam' } })
    expect(entry.changed).toEqual(entry.added)
    expect(await look(owner, entry)).toEqual(entry)
    // Long texts would make lists slow.
    const { rich_text: _, ...short } = entry.values
    expect((await list(owner, type)).items).toEqual([{ ...entry, values: short }])

    // Names can change, so IDs work too. What isn't mentioned stays, and null empties a field.
    const number = type.fields.find(each => each.key === 'number')!
    const empty = { text: '', rich_text: null, tags: [], link: null, toggle: null }
    const after = await edit(owner, entry, { values: { [number.id]: 14, ...empty } })
    const { text, rich_text, tags, link, toggle, ...left } = entry.values
    expect(after.values).toEqual({ ...left, number: 14 })
    expect(after.linked).toEqual([])
    expect(await db().selectFrom('texts').selectAll().execute()).toEqual([])
    // What lists sort by has no capitals or accents.
    const { sort } = await db()
      .selectFrom('versions')
      .select('sort')
      .where('entry_id', '=', entry.id)
      .executeTakeFirstOrThrow()
    expect(JSON.stringify(sort)).toContain('elan')
  })

  test('are refused with everything that is wrong at once, and nothing is stored', async () => {
    const { owner } = await setUpInstall(db())
    const options = [{ name: 'Easy' }, { name: 'Hard' }]
    const type = await makeType(owner, {
      fields: [
        name,
        { name: 'Size', kind: 'number' },
        { name: 'Level', kind: 'choice', options },
        { name: 'Old', kind: 'text', hidden: true },
        { name: 'Photo', kind: 'file' },
      ],
    })
    const codes = async (body: object) => (await owner.ask('POST', '/entries', { type: type.id, ...body })).codes
    expect(await codes({})).toEqual(['required values.name'])
    expect(await codes({ values: { name: '  ' } })).toEqual(['required values.name'])
    expect(await codes({ values: { name: 'x\ny', size: 'big', level: 'x', old: 'x', photo: ['x'], nope: 1 } })).toEqual(
      [
        'invalid_value values.name',
        'invalid_value values.size',
        'invalid_value values.level',
        'unknown_name values.old',
        'invalid_value values.photo',
        'unknown_name values.nope',
      ],
    )
    expect(await codes({ values: { name: 'A', [type.fields[0]!.id]: 'B' } })).toEqual([
      `invalid_value values.${type.fields[0]!.id}`,
    ])
    expect(await codes({ values: { name: 'A' }, key: 'Not a key' })).toEqual(['invalid_value key'])
    expect(await codes({ values: { name: 'A' }, title: 'A' })).toEqual(['unknown_name title'])
    expect((await owner.ask('POST', '/entries', { type: nothing, values: { name: 'A' } })).status).toBe(404)
    expect((await list(owner, type)).items).toEqual([])
    // Other required fields are only pointed out, because half an entry is better than none.
    const fields = [name, { name: 'Size', kind: 'number', required: true }]
    const strict = await makeType(owner, { plural: 'Others', fields })
    const entry = await add(owner, strict, { name: 'A' })
    expect((await change(owner, entry, { values: { name: null } })).codes).toEqual(['required values.name'])
  })

  test('start with the defaults, apart from what was sent', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T23:30:45Z') })
    try {
      const { owner } = await setUpInstall(db())
      const type = await makeType(owner, {
        fields: [
          name,
          { name: 'Day', kind: 'date', default: 'now' },
          { name: 'Moment', kind: 'date_time', default: 'now' },
          { name: 'Word', kind: 'text', default: 'now' },
          { name: 'Size', kind: 'number', default: 3 },
          { name: 'Level', kind: 'choice', options: [{ name: 'Easy' }, { name: 'Hard' }], default: 'Easy' },
          { name: 'Old', kind: 'text', default: 'x', hidden: true },
        ],
      })
      const level = type.fields[5]!
      const entry = await add(owner, type, { name: 'A', size: null })
      expect(entry.values).toEqual({
        name: 'A',
        day: '2026-12-16',
        moment: { at: '2026-12-15T23:30:00.000Z', zone: 'Europe/Paris' },
        word: 'now',
        level: level.options![0]!.id,
      })
      // Nobody can pick an option that was removed, not even by leaving it out.
      const fields = type.fields.map(each =>
        each.id === level.id ? { ...each, options: level.options!.map(one => ({ ...one, hidden: true })) } : each,
      )
      await owner.ask('PATCH', `/types/${type.id}`, { marker: type.marker, fields })
      expect((await add(owner, type, { name: 'B' })).values).not.toHaveProperty('level')
      expect((await change(owner, entry, { values: { level: level.options![1]!.id } })).codes).toEqual([
        'invalid_value values.level',
      ])
      // An entry that has it can keep it.
      await edit(owner, entry, { values: { level: level.options![0]!.id } })
    } finally {
      vi.useRealTimers()
    }
  })

  test('have a key that follows the title for the first session of writing', async () => {
    const { owner, add: invite } = await setUpInstall(db())
    const type = await makeType(owner)
    const first = await add(owner, type, { name: 'Summer' })
    expect(first.key).toBe('summer')
    expect((await add(owner, type, { name: 'Summer' })).key).toBe('summer-2')
    expect((await add(owner, type, { name: '99 balloons' })).key).toBe('99-balloons')
    expect((await add(owner, type, { name: '名前' })).key).toBe('song')
    expect((await add(owner, type, { name: 'Other' }, { key: 'mine' })).key).toBe('mine')

    let entry = await edit(owner, first, { values: { name: 'Summer rain' } })
    expect(entry.key).toBe('summer-rain')
    entry = await edit(owner, entry, { values: { name: 'Summer' } })
    expect(entry.key).toBe('summer')
    await age(db(), entry, 31)
    entry = await edit(owner, entry, { values: { name: 'Winter' } })
    expect([entry.title, entry.key]).toEqual(['Winter', 'summer'])
    // Coming back soon after doesn't make it follow again.
    expect((await edit(owner, entry, { values: { name: 'Autumn' } })).key).toBe('summer')

    const jo = await invite('Jo', editor)
    const shared = await add(owner, type, { name: 'Moon' })
    expect((await edit(jo, shared, { values: { name: 'Sun' } })).key).toBe('moon')

    const own = await add(owner, type, { name: 'Sea' })
    expect((await change(owner, own, { key: 'moon' })).codes).toEqual(['already_exists key'])
    expect((await change(owner, own, { key: '' })).codes).toEqual(['invalid_value key'])
    const chosen = await edit(owner, own, { key: 'my-sea' })
    expect((await edit(owner, chosen, { values: { name: 'Ocean' } })).key).toBe('my-sea')
    // The same key is fine in another type.
    expect((await add(owner, await makePlaces(owner), { name: 'Moon' })).key).toBe('moon')
  })

  test('are added once, even if the answer got lost and the request is sent again', async () => {
    const { owner, add: invite } = await setUpInstall(db())
    const type = await makeType(owner)
    const once = newId()
    const entry = await add(owner, type, { name: 'A' }, { once })
    expect(await add(owner, type, { name: 'A' }, { once })).toEqual(entry)
    expect(await titles(owner, type)).toEqual(['A'])
    expect(await actions(db())).toEqual(['entry_added'])
    // Nobody can look up the entry of someone else this way.
    const jo = await invite('Jo', editor)
    const refused = await jo.ask('POST', '/entries', { type: type.id, values: { name: 'A' }, once })
    expect([refused.status, refused.codes]).toEqual([409, ['already_exists once']])
    expect(await titles(owner, type)).toEqual(['A'])
  })

  test('can be changed by two people, who never undo what the other one did', async () => {
    const { owner, add: invite } = await setUpInstall(db())
    const jo = await invite('Jo', editor)
    const fields = [name, { name: 'Size', kind: 'number' }, { name: 'Story', kind: 'rich_text' }]
    const type = await makeType(owner, { fields: [...fields, { name: 'Words', kind: 'long_text' }] })
    const entry = await add(owner, type, { name: 'A', size: 1, story: 'one', words: 'one' })

    for (const [mine, theirs] of [
      [{ size: 2 }, { size: 3 }],
      [{ story: 'two' }, { story: 'three' }],
      [{ size: 4 }, { words: 'four' }],
      [{ words: 'five' }, { story: 'five' }],
    ]) {
      const open = await look(owner, entry)
      const saved = await edit(jo, open, { values: theirs })
      expect(saved.marker).not.toBe(open.marker)
      const late = await change(owner, open, { values: mine })
      expect([late.status, late.codes]).toEqual([409, ['changed']])
      expect(await look(owner, entry)).toEqual(saved)
      expect(saved.changed.by.name).toBe('Jo')
      const again = await edit(owner, saved, { values: mine })
      expect(again.values).toEqual({ ...saved.values, ...mine })
    }
    expect((await change(owner, entry, { values: {}, marker: 'x' })).codes).toEqual(['changed'])
    expect((await change(owner, entry, { values: {}, marker: undefined })).codes).toEqual(['required marker'])
  })

  test('only count as changed when something did, and are recorded once for each session', async () => {
    const { owner, add: invite } = await setUpInstall(db())
    const type = await makeType(owner, { fields: [name, { name: 'When', kind: 'date_time' }] })
    let entry = await add(
      owner,
      type,
      { name: 'A', when: '2026-12-15T14:00:00Z' },
      { extra: [{ name: 'B', kind: 'text' }] },
    )
    const same = await edit(owner, entry, { values: entry.values, key: 'a', extra: entry.extra })
    expect(same).toEqual(entry)
    entry = await edit(owner, entry, { values: { name: 'B' } })
    entry = await edit(owner, entry, { values: { name: 'C' } })
    expect(await actions(db())).toEqual(['entry_added'])
    await age(db(), entry, 31)
    entry = await edit(owner, entry, { values: { name: 'D' } })
    entry = await edit(owner, entry, { values: { name: 'E' } })
    await edit(await invite('Jo', editor), entry, { values: { name: 'F' } })
    expect(await actions(db())).toEqual(['entry_added', 'entry_changed', 'entry_changed'])
    const details = await db().selectFrom('activity').select('details').execute()
    expect(JSON.stringify(details)).not.toMatch(/"[A-F]"/)
  })

  test('can have fields of their own', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner, { fields: [name, { name: 'Size', kind: 'number' }] })
    const other = await add(owner, type, { name: 'Other' })
    const id = newId()
    const entry = await add(
      owner,
      type,
      { name: 'A' },
      {
        extra: [
          { id, name: 'Weight', kind: 'number', unit: 'kg', value: 3 },
          { name: 'Keeper', kind: 'link', value: [other.id] },
          { name: 'Notes', kind: 'long_text' },
        ],
      },
    )
    const [weight, keeper, notes] = entry.extra
    expect(entry.extra).toEqual([
      { id, name: 'Weight', kind: 'number', unit: 'kg', value: 3 },
      { id: expect.any(String), name: 'Keeper', kind: 'link', value: [other.id] },
      { id: expect.any(String), name: 'Notes', kind: 'long_text' },
    ])
    expect(entry.linked.map(each => each.title)).toEqual(['Other'])
    expect(await linkedFrom(owner, other)).toMatchObject([{ id: entry.id, fields: ['Keeper'] }])

    const after = await edit(owner, entry, {
      extra: [
        { id, value: 4 },
        { id: keeper!.id, remove: true },
        { id: notes!.id, name: 'Story', value: 'x' },
      ],
    })
    expect(after.extra).toEqual([
      { ...weight, value: 4 },
      { ...notes, name: 'Story', value: 'x' },
    ])
    expect(await linkedFrom(owner, other)).toEqual([])
    expect((await edit(owner, after, { extra: [{ id, value: null }] })).extra[0]).not.toHaveProperty('value')

    const codes = async (...extra: object[]) => (await change(owner, await look(owner, entry), { extra })).codes
    expect(await codes({ kind: 'text', value: 'x' })).toEqual(['required extra.0.name'])
    expect(await codes({ name: 'x' })).toEqual(['required extra.0.kind'])
    expect(await codes({ name: 'x', kind: 'choice' })).toEqual(['invalid_value extra.0.kind'])
    expect(await codes({ name: 'x', kind: 'text', unit: 'kg' })).toEqual(['unknown_name extra.0.unit'])
    expect(await codes({ id, kind: 'text' })).toEqual(['invalid_value extra.0.kind'])
    expect(await codes({ id, value: 'big' })).toEqual(['invalid_value extra.0.value'])
    // Nothing of one given twice is used.
    expect(await codes({ id, value: 5 }, { id, value: 'big' })).toEqual(['invalid_value extra.1.id'])
    expect(await codes({ name: 'SIZE', kind: 'text' }, { name: 'story', kind: 'text' })).toEqual([
      'already_exists extra.0.name',
      'already_exists extra.1.name',
    ])
    expect(await codes({ name: 'x', kind: 'text' }, { name: 'X', kind: 'text' })).toEqual([
      'already_exists extra.0.name',
      'already_exists extra.1.name',
    ])
    expect(await codes({ id: type.fields[1]!.id, name: 'x', kind: 'text' })).toEqual(['invalid_value extra.0.id'])
    const many = Array.from({ length: 49 }, (_, i) => ({ name: `n${i}`, kind: 'text' }))
    expect(await codes(...many)).toEqual(['invalid_value extra'])
  })
})

onBothEngines('links', db => {
  test('work in both directions, and only to what they may link to', async () => {
    const { owner } = await setUpInstall(db())
    const place = await makePlaces(owner)
    const other = await makeType(owner, { name: 'Other', plural: 'Others' })
    const type = await makeType(owner, {
      fields: [
        name,
        { name: 'Home', kind: 'link', to: [place.id] },
        { name: 'See also', kind: 'link', many: true },
        { name: 'Old', kind: 'link', many: true },
      ],
    })
    const [a, b, c] = [
      await add(owner, place, { name: 'A' }),
      await add(owner, place, { name: 'B' }),
      await add(owner, other, { name: 'C' }),
    ]
    const entry = await add(owner, type, { name: 'X', home: [a.id], see_also: [c.id, a.id, c.id], old: [b.id] })
    expect(entry.values).toMatchObject({ home: [a.id], see_also: [c.id, a.id] })
    expect(await linkedFrom(owner, a)).toEqual([
      { id: entry.id, type: type.id, title: 'X', trashed: false, fields: ['Home', 'See also'] },
    ])
    // One ID is as good as a list of one.
    expect((await edit(owner, entry, { values: { home: b.id } })).values.home).toEqual([b.id])

    const codes = async (values: object) => (await change(owner, await look(owner, entry), { values })).codes
    const wrong = ['invalid_value values.home']
    expect(await codes({ home: [nothing] })).toEqual(wrong)
    expect(await codes({ home: 'other' })).toEqual(wrong)
    expect(await codes({ home: 5 })).toEqual(wrong)
    expect(await codes({ home: [c.id] })).toEqual(wrong)
    expect(await codes({ home: [a.id, b.id] })).toEqual(wrong)
    expect(await codes({ see_also: [entry.id] })).toEqual(['invalid_value values.see_also'])
    await trash(owner, b)
    expect(await codes({ see_also: [b.id] })).toEqual(['invalid_value values.see_also'])
    await edit(owner, await look(owner, entry), { values: { home: a.id } })

    // Hidden fields no longer show anything, in either direction.
    const fields = type.fields.map(each => (each.key === 'old' ? { ...each, hidden: true } : each))
    await owner.ask('PATCH', `/types/${type.id}`, { marker: type.marker, fields })
    const now = await look(owner, entry)
    expect(now.values).not.toHaveProperty('old')
    expect(now.linked.map(each => each.title).sort()).toEqual(['A', 'C'])
    expect(await linkedFrom(owner, b)).toEqual([])
  })

  test('stay when their target is in the trash, and end when it is deleted for good', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner, { fields: [name, { name: 'See', kind: 'link', to: ['self'], many: true }] })
    const [a, b] = [await add(owner, type, { name: 'A' }), await add(owner, type, { name: 'B' })]
    const entry = await add(owner, type, { name: 'X', see: [a.id, b.id] })
    await trash(owner, a)
    const during = await look(owner, entry)
    expect(during.linked.find(each => each.id === a.id)).toMatchObject({ title: 'A', trashed: true })
    // The link was there already, so saving it again is fine.
    expect((await edit(owner, during, { values: { see: [b.id, a.id] } })).values.see).toEqual([b.id, a.id])
    const open = await look(owner, entry)
    await deleteForGood(owner, a)
    expect(await look(owner, entry)).toMatchObject({ values: { see: [b.id] }, linked: [{ title: 'B' }] })
    // Whoever had it open learns about that first.
    expect((await change(owner, open, { values: { name: 'Y' } })).codes).toEqual(['changed'])
    await trash(owner, entry)
    expect(await linkedFrom(owner, b)).toEqual([])
  })

  test('are found by the words in a title', async () => {
    const { owner } = await setUpInstall(db())
    const place = await makePlaces(owner)
    const type = await makeType(owner)
    for (const title of ['Élan Vital', '100% sure', 'a_b', 'acb', 'a\\b']) await add(owner, type, { name: title })
    await add(owner, place, { name: 'Elan café' })
    expect(await search(owner, '')).toHaveLength(6)
    expect(await search(owner, 'elan')).toEqual(['Elan café', 'Élan Vital'])
    expect(await search(owner, ' VITAL  él ')).toEqual(['Élan Vital'])
    expect(await search(owner, '%')).toEqual(['100% sure'])
    expect(await search(owner, 'a_b')).toEqual(['a_b'])
    expect(await search(owner, '\\')).toEqual(['a\\b'])
    expect(await search(owner, 'elan', `&types=${place.id},${nothing}`)).toEqual(['Elan café'])
    expect(await search(owner, 'elan', '&limit=1')).toEqual(['Elan café'])
    await trash(owner, (await list(owner, place)).items[0])
    expect(await search(owner, 'elan')).toEqual(['Élan Vital'])
  })
})

onBothEngines('someone with less access', db => {
  test('sees nothing of a type that is hidden from them, whatever they try', async () => {
    const { owner, add: invite } = await setUpInstall(db())
    const open = await makePlaces(owner)
    const secret = await makeType(owner, {
      name: 'Secret',
      plural: 'Secrets',
      private: true,
      fields: [name, { name: 'About', kind: 'link' }],
    })
    const type = await makeType(owner, {
      fields: [name, { name: 'See', kind: 'link', many: true }, { name: 'Size', kind: 'number' }],
    })
    const place = await add(owner, open, { name: 'Harbour' })
    const [one, two] = [
      await add(owner, secret, { name: 'Hush', about: place.id }),
      await add(owner, secret, { name: 'Whisper' }),
    ]
    const extra = [{ name: 'Own', kind: 'link', value: [one.id] }]
    const entry = await add(owner, type, { name: 'X', see: [one.id, place.id, two.id] }, { extra })

    const jo = await invite('Jo', editor)
    const seen = await look(jo, entry)
    // A link to what they can't see shows nothing, as an empty value does.
    expect(seen.values.see).toEqual([place.id])
    expect(seen.extra[0]).not.toHaveProperty('value')
    expect(seen.linked.map(each => each.title)).toEqual(['Harbour'])
    // Every answer is the same as for something that doesn't exist.
    const answer = async (method: string, path: string, body?: object) => {
      const { status, json } = await jo.ask(method, path, body)
      return [status, json]
    }
    const change = { marker: one.marker, values: { name: 'Found' } }
    for (const [method, path, body] of [
      ['GET', ''],
      ['PATCH', '', change],
      ['DELETE', ''],
      ['POST', '/restore'],
      ['GET', '/linked-from'],
    ] as [string, string, object?][])
      expect(await answer(method, `/entries/${one.id}${path}`, body)).toEqual(
        await answer(method, `/entries/${nothing}${path}`, body),
      )
    expect(await answer('GET', `/entries?type=${secret.id}`)).toEqual(await answer('GET', `/entries?type=${nothing}`))
    expect(await answer('POST', '/entries', { type: secret.id, values: { name: 'A' } })).toEqual(
      await answer('POST', '/entries', { type: nothing, values: { name: 'A' } }),
    )
    const linking = (id: string) => answer('POST', '/entries', { type: type.id, values: { name: 'A', see: [id] } })
    expect(await linking(one.id)).toEqual(await linking(nothing))
    expect(await search(jo, 'hush')).toEqual([])
    expect(await search(jo, '', `&types=${secret.id}`)).toEqual([])
    expect(await linkedFrom(jo, place)).toMatchObject([{ title: 'X' }])
    expect(await linkedFrom(owner, place)).toHaveLength(2)
    const everything = JSON.stringify([
      (await jo.ask('GET', `/entries?type=${type.id}`)).json,
      seen,
      (await jo.ask('GET', '/types')).json,
    ])
    expect(everything).not.toMatch(/hush|whisper|secret/i)
    for (const id of [one.id, two.id, secret.id]) expect(everything).not.toContain(id)

    // What they can't see is never lost, wherever they put it.
    const saved = await edit(jo, seen, { values: { see: [place.id], size: 1 } })
    expect(saved.values.see).toEqual([place.id])
    expect((await look(owner, entry)).values.see).toEqual([one.id, place.id, two.id])
    expect(await look(owner, one)).toEqual(one)
  })

  test('keep the links that they can not see, whatever they change around them', async () => {
    const { owner, add: invite } = await setUpInstall(db())
    const open = await makePlaces(owner)
    const secret = await makeType(owner, { name: 'Secret', plural: 'Secrets', private: true })
    const type = await makeType(owner, {
      fields: [
        name,
        { name: 'See', kind: 'link', many: true },
        { name: 'One', kind: 'link' },
        { name: 'Size', kind: 'number' },
      ],
    })
    const [a, b] = [await add(owner, open, { name: 'A' }), await add(owner, open, { name: 'B' })]
    const [x, y] = [await add(owner, secret, { name: 'X' }), await add(owner, secret, { name: 'Y' })]
    const extra = [{ name: 'Own', kind: 'link', value: [x.id, a.id] }]
    const entry = await add(owner, type, { name: 'E', see: [x.id, a.id, y.id], one: x.id }, { extra })
    const jo = await invite('Jo', editor)
    const stored = async () => {
      const { values, extra } = await look(owner, entry)
      return [values.see, values.one, extra[0]!.value]
    }

    // Something else, the same links, or nothing at all, leaves them as they were.
    let now = await edit(jo, await look(jo, entry), { values: { size: 1 } })
    expect([now.values.see, now.values.one, now.extra[0]!.value]).toEqual([[a.id], undefined, [a.id]])
    const own = now.extra[0]!.id
    now = await edit(jo, now, { values: { see: [a.id], one: null }, extra: [{ id: own, value: [] }] })
    expect(await stored()).toEqual([[x.id, a.id, y.id], [x.id], [x.id]])
    // Each stays after the link it came after, as links that they can see come and go.
    now = await edit(jo, now, { values: { see: [b.id, a.id] } })
    expect(await stored()).toEqual([[x.id, b.id, a.id, y.id], [x.id], [x.id]])
    now = await edit(jo, now, { values: { see: [b.id] } })
    expect(await stored()).toEqual([[x.id, b.id, y.id], [x.id], [x.id]])
    now = await edit(jo, now, { values: { see: null }, extra: [{ id: own, value: [b.id] }] })
    expect(await stored()).toEqual([[x.id, y.id], [x.id], [x.id, b.id]])
    expect(now.values).not.toHaveProperty('see')
    // A field that holds one link can only hold the one they chose.
    now = await edit(jo, now, { values: { one: a.id } })
    expect(now.values.one).toEqual([a.id])
    expect((await stored())[1]).toEqual([a.id])
    // So does changing several at once.
    const several = async (change: object) => {
      const { marker } = await look(jo, entry)
      const { status } = await jo.ask('POST', '/several/change', { entries: [{ id: entry.id, marker }], ...change })
      expect(status).toBe(200)
      return (await stored())[0]
    }
    expect(await several({ add: { see: [a.id, b.id] } })).toEqual([x.id, y.id, a.id, b.id])
    expect(await several({ remove: { see: [a.id] } })).toEqual([x.id, y.id, b.id])
    expect(await several({ values: { see: [a.id] } })).toEqual([x.id, y.id, a.id])
  })

  test('can look without changing anything, and not into the trash', async () => {
    const { owner, add: invite } = await setUpInstall(db())
    const al = await invite('Al', viewer)
    const type = await makeType(owner)
    const entry = await add(owner, type, { name: 'A' })
    const old = await add(owner, type, { name: 'B' })
    await trash(owner, old)
    expect(await look(al, entry)).toEqual(entry)
    expect(await titles(al, type)).toEqual(['A'])
    for (const [method, path, body] of [
      ['PATCH', `/entries/${entry.id}`, { marker: entry.marker, values: { name: 'C' } }],
      ['DELETE', `/entries/${entry.id}`],
      ['POST', '/entries', { type: type.id, values: { name: 'C' } }],
      ['GET', `/entries?type=${type.id}&trashed=true`],
    ] as [string, string, object?][]) {
      const { status, codes } = await al.ask(method, path, body)
      expect([method, path, status, codes]).toEqual([method, path, 403, ['not_allowed']])
    }
    for (const path of ['', '/linked-from']) expect((await al.ask('GET', `/entries/${old.id}${path}`)).status).toBe(404)
    expect(await titles(owner, type)).toEqual(['A'])
  })
})

onBothEngines('lists', db => {
  test('come in parts, the newest first', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner)
    for (const title of ['A', 'B', 'C', 'D', 'E']) await add(owner, type, { name: title })
    const first = await list(owner, type, '&limit=2')
    expect(first.items.map((each: Entry) => each.title)).toEqual(['E', 'D'])
    const second = await list(owner, type, `&limit=2&after=${first.next}`)
    expect(second.items.map((each: Entry) => each.title)).toEqual(['C', 'B'])
    expect(await list(owner, type, `&limit=2&after=${second.next}`)).toMatchObject({
      items: [{ title: 'A' }],
      next: null,
    })
    const target = await makePlaces(owner, { fields: [name, { name: 'See', kind: 'link' }] })
    const [entry] = first.items
    for (const title of ['F', 'G', 'H']) await add(owner, target, { name: title, see: entry.id })
    const back = (await owner.ask('GET', `/entries/${entry.id}/linked-from?limit=2`)).json
    expect(back.items.map((each: Entry) => each.title)).toEqual(['H', 'G'])
    const rest = (await owner.ask('GET', `/entries/${entry.id}/linked-from?limit=2&after=${back.next}`)).json
    expect(rest).toMatchObject({ items: [{ title: 'F' }], next: null })
  })
})

onBothEngines('the trash', db => {
  test('keeps an entry until it is restored', async () => {
    const { owner, add: invite } = await setUpInstall(db())
    const jo = await invite('Jo', editor)
    const type = await makeType(owner)
    const entry = await add(owner, type, { name: 'A' })
    expect((await jo.ask('POST', `/entries/${entry.id}/restore`)).codes).toEqual(['not_in_trash'])
    expect((await deleteForGood(owner, entry)).codes).toEqual(['not_in_trash'])
    expect((await trash(jo, entry)).status).toBe(204)
    expect((await trash(jo, entry)).codes).toEqual(['in_trash'])
    const during = await look(jo, entry)
    expect(during.trashed).toBeTruthy()
    expect((await change(jo, during, { values: { name: 'B' } })).codes).toEqual(['in_trash'])
    expect(await titles(jo, type)).toEqual([])
    expect(await titles(jo, type, '&trashed=true')).toEqual(['A'])
    // Nobody else can take its key in the meantime.
    expect((await add(owner, type, { name: 'A' })).key).toBe('a-2')
    expect((await jo.ask('POST', `/entries/${entry.id}/restore`)).status).toBe(204)
    expect(await look(jo, entry)).toEqual({ ...entry, marker: expect.any(String) })
    expect(await titles(jo, type, '&trashed=true')).toEqual([])
    expect(await actions(db())).toEqual(['entry_added', 'entry_trashed', 'entry_added', 'entry_restored'])
  })

  test('deleting for good needs permission, and leaves nothing behind except the activity record', async () => {
    const { owner, add: invite } = await setUpInstall(db())
    const jo = await invite('Jo', editor)
    const type = await makeType(owner, {
      fields: [
        name,
        { name: 'Story', kind: 'rich_text' },
        { name: 'See', kind: 'link' },
        { name: 'Tags', kind: 'tags' },
      ],
    })
    const other = await add(owner, type, { name: 'Other' })
    const values = { name: 'Traceable', story: 'Traceable', tags: ['Traceable'], see: other.id }
    const extra = [{ name: 'Traceable', kind: 'link', value: [other.id] }]
    const entry = await add(owner, type, values, { extra })
    await edit(owner, other, { values: { see: entry.id } })
    await trash(jo, entry)
    expect((await deleteForGood(jo, entry)).codes).toEqual(['not_allowed'])
    expect((await deleteForGood(owner, entry)).status).toBe(204)
    expect((await owner.ask('GET', `/entries/${entry.id}`)).status).toBe(404)

    const left: string[] = []
    for (const { name } of await db().introspection.getTables()) {
      const rows = await db()
        // biome-ignore lint/suspicious/noExplicitAny: looks at every table there is
        .selectFrom(name as any)
        .selectAll()
        .execute()
      if (JSON.stringify(rows).match(new RegExp(`traceable|${entry.id}`, 'i'))) left.push(name)
    }
    expect(left).toEqual(['activity'])
    const { details } = await db()
      .selectFrom('activity')
      .select('details')
      .where('action', '=', 'entry_deleted')
      .executeTakeFirstOrThrow()
    expect(JSON.stringify(details)).not.toMatch(/traceable/i)
    // Only then can the type go.
    await trash(owner, other)
    expect((await owner.ask('DELETE', `/types/${type.id}`)).codes).toEqual(['not_empty'])
    await deleteForGood(owner, other)
    expect((await owner.ask('DELETE', `/types/${type.id}`)).status).toBe(204)
  })

  test('is emptied of what has been there for 30 days', async () => {
    const { owner, tools } = await setUpInstall(db())
    const type = await makeType(owner)
    const [old, recent, never] = [
      await add(owner, type, { name: 'Old' }),
      await add(owner, type, { name: 'Recent' }),
      await add(owner, type, { name: 'Never' }),
    ]
    for (const [entry, days] of [
      [old, 31],
      [recent, 29],
    ] as const) {
      await trash(owner, entry)
      const trashed_at = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
      await db().updateTable('entries').set({ trashed_at }).where('id', '=', entry.id).execute()
    }
    await emptyTrash(tools.files).run(db(), {})
    const left = await db().selectFrom('entries').select('id').orderBy('id').execute()
    expect(left.map(each => each.id)).toEqual([recent.id, never.id])
    expect((await actions(db())).at(-1)).toBe('entry_deleted')
  })
})

onBothEngines('a type that changes', db => {
  test('keeps every title when another field becomes the title', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner, { fields: [name, { name: 'Nickname', kind: 'text' }] })
    const a = await add(owner, type, { name: 'Alexandra', nickname: 'Élan' })
    const b = await add(owner, type, { name: 'Bo' })
    const fields = type.fields.map(each => ({ ...each, title: each.key === 'nickname' }))
    expect((await owner.ask('PATCH', `/types/${type.id}`, { marker: type.marker, fields })).status).toBe(200)
    expect(await look(owner, a)).toMatchObject({ title: 'Élan', values: { name: 'Alexandra', nickname: 'Élan' } })
    expect(await search(owner, 'elan')).toEqual(['Élan'])
    // Without one, it can still be opened, changed and given one.
    const empty = await look(owner, b)
    expect(empty.title).toBe('')
    const named = await edit(owner, await edit(owner, empty, { values: { name: 'Beau' } }), {
      values: { nickname: 'B' },
    })
    expect(named).toMatchObject({ title: 'B', values: { name: 'Beau', nickname: 'B' } })
  })
})

test('nothing of an entry that was deleted for good is left in the files of the built-in database', async () => {
  const folder = temporaryFolder()
  const { db, close } = await openFolder(folder)
  const { owner } = await setUpInstall(db)
  const type = await makeType(owner, { fields: [name, { name: 'Story', kind: 'rich_text' }] })
  const found = (word: string) =>
    readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter(each => each.isFile())
      .filter(each => readFileSync(`${each.parentPath}/${each.name}`).includes(word))
      .map(each => each.name)
  // Long enough to fill pages of its own, and changed in between.
  const story = (word: string) => Array.from({ length: 2000 }, (_, i) => `${word}-${i}`).join(' ')
  let entry = await add(owner, type, { name: 'Xylophone', story: story('zebra') })
  entry = await edit(owner, entry, { values: { name: 'Yodelling', story: story('walrus') } })
  expect(found('walrus')).not.toEqual([])
  await trash(owner, entry)
  expect((await deleteForGood(owner, entry)).status).toBe(204)
  for (const word of ['Xylophone', 'xylophone', 'Yodelling', 'yodelling', 'zebra', 'walrus'])
    expect([word, found(word)]).toEqual([word, []])
  await close()
})
