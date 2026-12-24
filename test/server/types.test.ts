import { expect, test } from 'vitest'
import type { Database } from '../../src/server/data/database.ts'
import { newId } from '../../src/server/data/ids.ts'
import { type Access, startingAccess } from '../../src/shared/access.ts'
import { type EntryType, type Field, kinds } from '../../src/shared/types.ts'
import { type Browser, setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'

const { admin, editor, viewer } = startingAccess
const name = { name: 'Name', kind: 'text', title: true }
const song = { name: 'Song', plural: 'Songs', icon: 'music', color: 'purple', private: false }

const make = async (who: Browser, input: object = {}): Promise<EntryType> => {
  const { status, json, codes } = await who.ask('POST', '/types', { ...song, fields: [name], ...input })
  if (status !== 201) throw new Error(`Not made: ${codes}`)
  return json
}
const look = async (who: Browser, { id }: { id: string }): Promise<EntryType> =>
  (await who.ask('GET', `/types/${id}`)).json
const change = (who: Browser, { id, marker }: EntryType, input: object) =>
  who.ask('PATCH', `/types/${id}`, { marker, ...input })
const field = (type: EntryType, key: string) => type.fields.find(each => each.key === key)!
/** The fields of a type with one of them changed. */
const withField = (type: EntryType, key: string, input: object) =>
  type.fields.map(each => (each.key === key ? { ...each, ...input } : each))

/** Puts an entry straight into the database, with its values by the key of each field. */
async function put(db: Database, type: EntryType, values: Record<string, unknown>, trashed = false) {
  const { created_by, brand_id } = await db
    .selectFrom('types')
    .select(['created_by', 'brand_id'])
    .where('id', '=', type.id)
    .executeTakeFirstOrThrow()
  const id = newId()
  const at = new Date().toISOString()
  const inVersion = (each: Field) => each.title || each.kind === 'long_text'
  const pick = (which: (each: Field) => boolean) =>
    JSON.stringify(
      Object.fromEntries(
        type.fields.filter(each => which(each) && each.key in values).map(each => [each.id, values[each.key]]),
      ),
    )
  const by = { created_by, created_at: at, changed_by: created_by, changed_at: at }
  const shared = pick(each => !inVersion(each) && each.kind !== 'rich_text')
  await db
    .insertInto('entries')
    .values({
      id,
      brand_id,
      type_id: type.id,
      key: id,
      values: shared,
      sort: '{}',
      marker: 1,
      ...by,
      trashed_at: trashed ? at : null,
    })
    .execute()
  await db
    .insertInto('versions')
    .values({ brand_id, entry_id: id, language: 'main', values: pick(inVersion), sort: '{}', marker: 1 })
    .execute()
  for (const each of type.fields.filter(each => each.kind === 'rich_text' && each.key in values))
    await db
      .insertInto('texts')
      .values({ entry_id: id, language: 'main', field_id: each.id, text: values[each.key] as string })
      .execute()
  return id
}

/** Everything stored about entries, exactly as it is. */
const stored = async (db: Database) =>
  [
    await db.selectFrom('entries').selectAll().orderBy('id').execute(),
    await db.selectFrom('versions').selectAll().orderBy('entry_id').execute(),
    await db.selectFrom('texts').selectAll().orderBy('entry_id').execute(),
  ] as const

/** The values of every entry by the key of each field, wherever they are kept. */
async function values(db: Database, type: EntryType) {
  const read = (text: unknown) => (typeof text === 'string' ? JSON.parse(text) : text) as Record<string, unknown>
  const [entries, versions, texts] = await stored(db)
  return entries.map(({ id, values }) => {
    const all = {
      ...read(values),
      ...read(versions.find(each => each.entry_id === id)!.values),
      ...Object.fromEntries(texts.filter(each => each.entry_id === id).map(each => [each.field_id, each.text])),
    }
    return Object.fromEntries(
      Object.entries(all).map(([key, value]) => [type.fields.find(each => each.id === key)?.key ?? key, value]),
    )
  })
}

onBothEngines('types', db => {
  test('only one visible single choice can show steps, and only when chosen', async () => {
    const { owner } = await setUpInstall(db())
    const choice = { kind: 'choice', options: [{ name: 'First' }, { name: 'Second' }] }
    const made = await make(owner, {
      fields: [name, { ...choice, name: 'Stage' }, { ...choice, name: 'Path', steps: true }],
    })
    expect(field(await look(owner, made), 'path').steps).toBe(true)
    expect(field(made, 'stage').steps).toBeUndefined()
    for (const key of ['name', 'stage']) {
      const result = await change(owner, made, { fields: withField(made, key, { steps: true }) })
      expect(result.codes.some((code: string) => code.startsWith('invalid_value'))).toBe(true)
    }
    const many = await change(owner, made, { fields: withField(made, 'path', { kind: 'choices' }) })
    expect(many.codes.some((code: string) => code.startsWith('invalid_value'))).toBe(true)
    await change(owner, made, { fields: withField(made, 'path', { steps: false }) })
    expect(field(await look(owner, made), 'path').steps).toBeUndefined()
  })

  test('can be anything, with keys and settings filled in', async () => {
    const { owner } = await setUpInstall(db())
    const made = await make(owner, {
      fields: [
        name,
        { name: 'Élan vital', kind: 'number', unit: 'kg', default: 3 },
        { name: 'Élan-vital?', kind: 'toggle' },
        { name: 'ID', kind: 'text' },
        { name: '名前', kind: 'choice', options: [{ name: 'Yes' }, { name: 'No' }], default: 'no' },
        { name: 'Covers', kind: 'link', to: ['self'], many: true },
      ],
    })
    expect(made).toMatchObject({ ...song, key: 'song', guidance: '', marker: 1, level: 'edit', entries: 0 })
    expect(made.fields.map(each => each.key)).toEqual(['name', 'elan_vital', 'elan_vital_2', 'id_2', 'field', 'covers'])
    expect(made.fields[0]).toMatchObject({ title: true, required: true, inList: true, hidden: false, help: '' })
    // The title is the one field that always has its own text in each language.
    expect(made.fields[0]).toMatchObject({ perLanguage: true })
    expect(made).toMatchObject({ languages: false, language: 'en' })
    expect(made.fields[1]).toMatchObject({ perLanguage: false })
    expect(made.fields[1]).toMatchObject({ unit: 'kg', default: 3 })
    expect(made.fields[4]!.default).toBe(made.fields[4]!.options![1]!.id)
    expect(made.fields[5]).toMatchObject({ to: [made.id], many: true })
    expect(await look(owner, made)).toEqual(made)
    expect((await owner.ask('GET', '/types')).json).toEqual({ items: [made], next: null })
    expect((await make(owner, { name: 'Song', plural: 'More songs', icon: '🦜' })).key).toBe('song-2')
    expect((await make(owner, { name: '歌', plural: '歌' })).key).toBe('type')
  })

  test('can have every kind of field', async () => {
    const { owner } = await setUpInstall(db())
    const made = await make(owner, { fields: [name, ...kinds.map(kind => ({ name: kind, kind }))] })
    expect(made.fields.map(each => each.kind)).toEqual(['text', ...kinds])
  })

  test('are refused with everything that is wrong at once', async () => {
    const { owner } = await setUpInstall(db())
    await make(owner)
    const refused = async (input: object) =>
      (await owner.ask('POST', '/types', { ...song, plural: 'Others', fields: [name], ...input })).codes.sort()
    const fields = (...more: object[]) => refused({ fields: [name, ...more] })

    expect(await refused({ name: ' ', icon: 'nope', color: 'nope', size: 1 })).toEqual([
      'invalid_value color',
      'invalid_value icon',
      'required name',
      'unknown_name size',
    ])
    expect(await refused({ plural: 'SONGS', key: 'song' })).toEqual(['already_exists key', 'already_exists plural'])
    expect(await refused({ key: 'My song' })).toEqual(['invalid_value key'])
    expect(await refused({ fields: [] })).toEqual(['invalid_value fields'])
    expect(await refused({ fields: [{ name: 'Name', kind: 'text' }] })).toEqual(['invalid_value fields'])
    expect(await refused({ fields: [name, { ...name, name: 'Other' }] })).toEqual(['invalid_value fields'])
    expect(await refused({ fields: [{ ...name, kind: 'number' }] })).toEqual(['invalid_value fields.0.title'])
    expect(await refused({ fields: [{ ...name, hidden: true }] })).toEqual(['invalid_value fields.0.title'])
    expect(await fields({ name: 'A', kind: 'nope' })).toEqual(['invalid_value fields.1.kind'])
    expect(await fields({ name: 'A', kind: 'text', id: 'x' })).toEqual(['invalid_value fields.1.id'])
    expect(await fields({ name: 'A', kind: 'text', key: 'language' })).toEqual(['invalid_value fields.1.key'])
    expect(await fields({ name: 'name', kind: 'text', key: 'name' })).toEqual([
      'already_exists fields.1.key',
      'already_exists fields.1.name',
    ])
    expect(await fields({ name: 'A', kind: 'text', unit: 'kg', options: [], to: [], many: true })).toEqual([
      'unknown_name fields.1.many',
      'unknown_name fields.1.options',
      'unknown_name fields.1.to',
      'unknown_name fields.1.unit',
    ])
    expect(await fields({ name: 'A', kind: 'number', default: 'many' })).toEqual(['invalid_value fields.1.default'])
    expect(await fields({ name: 'A', kind: 'date', default: '2026-01-01' })).toEqual(['invalid_value fields.1.default'])
    expect(await fields({ name: 'A', kind: 'choice', options: [{ name: 'A' }, { name: 'a' }] })).toEqual([
      'already_exists fields.1.options.1.name',
    ])
    expect(await fields({ name: 'A', kind: 'link', to: [newId(), 'other'] })).toEqual([
      'invalid_value fields.1.to.0',
      'invalid_value fields.1.to.1',
    ])
    expect((await owner.ask('GET', '/types')).json.items).toHaveLength(1)
  })

  test('renaming fields and options changes no entries', async () => {
    const { owner } = await setUpInstall(db())
    const made = await make(owner, {
      fields: [
        name,
        { name: 'Mood', kind: 'choice', options: [{ name: 'Calm' }, { name: 'Loud' }, { name: 'Odd' }] },
        { name: 'Words', kind: 'rich_text' },
        { name: 'Year', kind: 'number' },
      ],
    })
    const [calm, loud, odd] = field(made, 'mood').options!
    await put(db(), made, { name: 'One', mood: calm!.id, words: '**la**', year: 1999 })
    await put(db(), made, { name: 'Two', mood: odd!.id }, true)
    const before = await stored(db())

    const fields = [
      { ...field(made, 'year'), name: 'Released', key: 'released' },
      {
        ...field(made, 'mood'),
        name: 'Feeling',
        options: [
          { ...loud, name: 'Very loud' },
          { ...calm, name: 'Quiet' },
        ],
      },
      { ...field(made, 'name'), name: 'Title' },
      { ...field(made, 'words'), hidden: true },
    ]
    const { json: after } = await change(owner, made, { name: 'Tune', plural: 'Tunes', fields })
    expect(await stored(db())).toEqual(before)
    expect(after).toMatchObject({ name: 'Tune', key: 'song', marker: 2, entries: 1 })
    expect(after.fields.map((each: Field) => [each.id, each.key, each.name, each.hidden])).toEqual([
      [field(made, 'year').id, 'released', 'Released', false],
      [field(made, 'mood').id, 'mood', 'Feeling', false],
      [field(made, 'name').id, 'name', 'Title', false],
      [field(made, 'words').id, 'words', 'Words', true],
    ])
    // One that was left out, but that an entry in the trash still uses, is only hidden.
    expect(field(after, 'mood').options).toEqual([
      { id: loud!.id, name: 'Very loud', hidden: false },
      { id: calm!.id, name: 'Quiet', hidden: false },
      { id: odd!.id, name: 'Odd', hidden: true },
    ])

    // An unused one is gone, and adding a hidden one again brings it back.
    const options = [{ name: 'odd' }, field(after, 'mood').options![1]]
    const { json: again } = await change(owner, after, { fields: withField(after, 'mood', { options }) })
    expect(field(again, 'mood').options).toEqual([
      { id: odd!.id, name: 'odd', hidden: false },
      { id: calm!.id, name: 'Quiet', hidden: false },
    ])
    expect(await stored(db())).toEqual(before)
  })

  test('fields are only removed on purpose, and changes are never overwritten unseen', async () => {
    const { owner } = await setUpInstall(db())
    const made = await make(owner, { fields: [name, { name: 'Year', kind: 'number' }] })
    expect((await change(owner, made, { fields: [made.fields[0]] })).codes).toEqual(['required fields'])
    const other = await change(owner, made, { fields: withField(made, 'year', { kind: 'text' }) })
    expect(other.codes).toEqual(['invalid_value fields.1.kind'])
    expect((await change(owner, made, { guidance: 'Be kind.' })).json).toMatchObject({
      marker: 2,
      guidance: 'Be kind.',
      fields: made.fields,
    })
    const late = await change(owner, made, { guidance: 'Be quick.' })
    expect([late.status, late.codes]).toEqual([409, ['changed']])
    expect((await look(owner, made)).guidance).toBe('Be kind.')
  })

  test('can be deleted once they are empty', async () => {
    const { owner } = await setUpInstall(db())
    const made = await make(owner)
    const other = await make(owner, {
      name: 'Album',
      plural: 'Albums',
      fields: [name, { name: 'Songs', kind: 'link', to: [made.id, 'self'] }],
    })
    await put(db(), made, { name: 'One' }, true)
    const refused = await owner.ask('DELETE', `/types/${made.id}`)
    expect([refused.status, refused.codes]).toEqual([409, ['not_empty']])
    await db().deleteFrom('entries').execute()
    expect((await owner.ask('DELETE', `/types/${made.id}`)).status).toBe(204)
    expect((await owner.ask('GET', `/types/${made.id}`)).status).toBe(404)
    expect(field(await look(owner, other), 'songs').to).toEqual([other.id])
  })

  test('say how many are in the trash only to those who may change the type and empty its trash', async () => {
    const { owner, add } = await setUpInstall(db())
    const made = await make(owner)
    await put(db(), made, { name: 'One' })
    await put(db(), made, { name: 'Two' }, true)
    await put(db(), made, { name: 'Three' }, true)
    expect(await look(owner, made)).toMatchObject({ entries: 1, trashed: 2 })
    const listed = (await owner.ask('GET', '/types')).json.items.find((each: EntryType) => each.id === made.id)
    expect(listed).toMatchObject({ entries: 1, trashed: 2 })
    expect((await look(await add('Kim', admin), made)).trashed).toBe(2)
    for (const [label, access] of [
      ['Ed', editor],
      ['Vi', viewer],
      ['Lou', { ...admin, types: { [made.id]: 'view' } }],
    ] as const) {
      const who = await add(label, access)
      const seen = await look(who, made)
      expect([label, seen.entries, 'trashed' in seen]).toEqual([label, 1, false])
      expect(JSON.stringify((await who.ask('GET', '/types')).json)).not.toContain('"trashed"')
    }
  })
})

onBothEngines('changing the kind of a field', db => {
  const convert = (who: Browser, type: EntryType, key: string, kind: string, apply: boolean, more: object = {}) =>
    who.ask('POST', `/types/${type.id}/fields/${field(type, key).id}/convert`, {
      kind,
      apply,
      marker: type.marker,
      ...more,
    })

  test('shows what would happen first, and loses nothing', async () => {
    const { owner } = await setUpInstall(db())
    const made = await make(owner, { fields: [name, { name: 'Year', kind: 'text', required: true, default: '1990' }] })
    await put(db(), made, { name: 'One', year: '1999' })
    await put(db(), made, { name: 'Two', year: 'long ago' })
    await put(db(), made, { name: 'Three' })
    const before = await stored(db())

    const conversion = {
      fits: 1,
      loses: 0,
      fails: 1,
      examples: [{ entry: 'Two', value: 'long ago', loses: false }],
    }
    const preview = await convert(owner, made, 'year', 'number', false)
    expect([preview.status, preview.json]).toEqual([200, { conversion, type: await look(owner, made) }])
    expect(await stored(db())).toEqual(before)
    expect(preview.json.type).toEqual({ ...made, entries: 3 })

    const { json } = await convert(owner, made, 'year', 'number', true, { unit: 'AD' })
    expect(json.conversion).toEqual(conversion)
    expect(json.type.marker).toBe(2)
    expect(field(json.type, 'year')).toEqual({ ...field(made, 'year'), kind: 'number', unit: 'AD', default: 1990 })
    expect(field(json.type, 'year_before')).toMatchObject({
      name: 'Year (before)',
      kind: 'text',
      hidden: true,
      required: false,
    })
    expect(await values(db(), json.type)).toEqual([
      { name: 'One', year: 1999 },
      { name: 'Two', year_before: 'long ago' },
      { name: 'Three' },
    ])
    const markers = await db().selectFrom('entries').select('marker').orderBy('id').execute()
    expect(markers.map(each => each.marker > 1)).toEqual([true, true, false])

    const late = await convert(owner, made, 'year', 'text', true)
    expect([late.status, late.codes]).toEqual([409, ['changed']])
    expect(await values(db(), json.type)).toHaveLength(3)
  })

  test('works between every place that values are kept', async () => {
    const { owner } = await setUpInstall(db())
    let type = await make(owner, { fields: [name, { name: 'Note', kind: 'text' }] })
    await put(db(), type, { name: 'One', note: 'Two words' })
    const path: [string, unknown][] = [
      ['rich_text', 'Two words'],
      ['text', 'Two words'],
      ['long_text', 'Two words'],
      ['tags', ['Two words']],
      ['choices', [expect.any(String)]],
      ['choice', expect.any(String)],
      ['rich_text', 'Two words'],
      ['tags', ['Two words']],
    ]
    for (const [kind, value] of path) {
      const { json } = await convert(owner, type, 'note', kind, true)
      type = json.type
      expect([kind, json.conversion.fits, await values(db(), type)]).toEqual([kind, 1, [{ name: 'One', note: value }]])
    }
  })

  test('formatting that gets lost is kept apart', async () => {
    const { owner } = await setUpInstall(db())
    const made = await make(owner, { fields: [name, { name: 'Words', kind: 'rich_text' }] })
    await put(db(), made, { name: 'One', words: 'Some **bold** words' })
    const { json } = await convert(owner, made, 'words', 'long_text', true)
    expect(json.conversion).toMatchObject({ fits: 0, loses: 1, fails: 0 })
    expect(await values(db(), json.type)).toEqual([
      { name: 'One', words: 'Some bold words', words_before: 'Some **bold** words' },
    ])
  })

  test('a choice gets an option for every different value', async () => {
    const { owner } = await setUpInstall(db())
    const made = await make(owner, { fields: [name, { name: 'Mood', kind: 'text' }] })
    for (const mood of ['Calm', 'loud', 'CALM', 'Loud']) await put(db(), made, { name: mood, mood })
    const { json } = await convert(owner, made, 'mood', 'choice', true)
    const [calm, loud, ...more] = field(json.type, 'mood').options!
    expect([calm!.name, loud!.name, more]).toEqual(['Calm', 'loud', []])
    expect((await values(db(), json.type)).map(each => each.mood)).toEqual([calm!.id, loud!.id, calm!.id, loud!.id])
  })

  test('is refused where it makes no sense', async () => {
    const { owner } = await setUpInstall(db())
    const made = await make(owner, {
      fields: [
        name,
        { name: 'Other', kind: 'link' },
        { name: 'Photo', kind: 'file' },
        { name: 'Year', kind: 'number' },
      ],
    })
    for (const [key, kind] of [
      ['name', 'long_text'],
      ['other', 'text'],
      ['photo', 'url'],
      ['year', 'link'],
      ['year', 'number'],
    ] as const)
      expect([key, (await convert(owner, made, key, kind, true)).codes]).toEqual([key, ['invalid_value kind']])
  })

  test('deleting a field for good leaves nothing of it', async () => {
    const { owner, add } = await setUpInstall(db())
    const made = await make(owner, {
      fields: [
        name,
        { name: 'Secret', kind: 'text' },
        { name: 'Essay', kind: 'rich_text' },
        { name: 'Story', kind: 'long_text' },
      ],
    })
    await put(db(), made, { name: 'One', secret: 'xyzzy', essay: 'xyzzy', story: 'xyzzy' })
    const remove = (who: Browser, type: EntryType, key: string) =>
      who.ask('DELETE', `/types/${type.id}/fields/${field(type, key).id}?marker=${type.marker}`)
    const shown = await remove(owner, made, 'secret')
    expect([shown.status, shown.codes]).toEqual([409, ['not_hidden']])

    const fields = made.fields.map(each => ({ ...each, hidden: !each.title }))
    let type: EntryType = (await change(owner, made, { fields })).json
    const jo = await add('Jo', { ...admin, permissions: ['types'] })
    expect((await remove(jo, type, 'secret')).codes).toEqual(['not_allowed'])
    for (const key of ['secret', 'essay', 'story']) {
      expect((await remove(owner, type, key)).status).toBe(204)
      type = await look(owner, type)
    }
    expect(type.fields.map(each => each.key)).toEqual(['name'])
    expect(JSON.stringify(await stored(db()))).not.toContain('xyzzy')
    expect(await values(db(), type)).toEqual([{ name: 'One' }])
  })
})

onBothEngines('who can see and change a type', db => {
  test('a private one does not exist for anyone else', async () => {
    const { owner, add } = await setUpInstall(db())
    const open = await make(owner)
    const hidden = await make(owner, { name: 'Person', plural: 'People', private: true })
    const linked = await make(owner, {
      name: 'Show',
      plural: 'Shows',
      fields: [name, { name: 'Who', kind: 'link', to: [hidden.id, open.id] }],
    })
    const jo = await add('Jo', admin)
    const al = await add('Al', { ...viewer, types: { [hidden.id]: 'view' } })

    const seen = await jo.ask('GET', '/types')
    expect(seen.json.items.map((each: EntryType) => each.key)).toEqual(['song', 'show'])
    expect(JSON.stringify([seen.json, (await jo.ask('GET', '/members')).json])).not.toContain(hidden.id)
    const missing = await jo.ask('GET', `/types/${newId()}`)
    for (const [method, path, body] of [
      ['GET', ''],
      ['PATCH', '', { name: 'Mine', marker: 1 }],
      ['DELETE', ''],
      ['POST', `/fields/${hidden.fields[0]!.id}/convert`, { kind: 'number', marker: 1, apply: false }],
      ['DELETE', `/fields/${hidden.fields[0]!.id}?marker=1`],
    ] as [string, string, object?][]) {
      const answer = await jo.ask(method, `/types/${hidden.id}${path}`, body)
      expect([method, path, answer.status, answer.json]).toEqual([method, path, 404, missing.json])
    }

    // A link to it is kept, without saying what it is.
    const mine = await look(jo, linked)
    expect(field(mine, 'who').to).toEqual([open.id, 'other'])
    expect((await change(jo, mine, { fields: mine.fields })).status).toBe(200)
    expect(field(await look(owner, linked), 'who').to!.toSorted()).toEqual([hidden.id, open.id].sort())
    const guess = [name, { name: 'Who', kind: 'link', to: [hidden.id] }]
    expect((await jo.ask('POST', '/types', { ...song, plural: 'X', fields: guess })).codes).toEqual([
      'invalid_value fields.1.to.0',
    ])

    // Someone who was picked sees it, but has no more than that.
    expect(await look(al, hidden)).toMatchObject({ key: 'person', level: 'view' })
    expect((await al.ask('GET', '/session')).json.access.types).toEqual({ [hidden.id]: 'view' })
  })

  test('levels apply to one type at a time, and changing one needs to be able to edit it', async () => {
    const { owner, add } = await setUpInstall(db())
    const [a, b, c] = [
      await make(owner),
      await make(owner, { name: 'Show', plural: 'Shows', fields: [name, { name: 'Old', kind: 'text', hidden: true }] }),
      await make(owner, { name: 'Venue', plural: 'Venues' }),
    ]
    const jo = await add('Jo', { ...editor, permissions: ['types'], types: { [b.id]: 'view', [c.id]: 'none' } })
    const levels = (await jo.ask('GET', '/types')).json.items.map((each: EntryType) => [each.key, each.level])
    expect(levels).toEqual([
      ['song', 'edit'],
      ['show', 'view'],
    ])
    expect((await change(jo, a, { name: 'Tune' })).status).toBe(200)
    expect((await change(jo, b, { name: 'Gig' })).codes).toEqual(['not_allowed'])
    expect((await change(jo, c, { name: 'Place' })).codes).toEqual(['not_found'])

    // Removed fields are only for those who can bring them back.
    const al = await add('Al', editor)
    expect((await look(jo, b)).fields).toHaveLength(2)
    expect((await look(al, b)).fields).toHaveLength(1)
  })

  test('whoever makes a private type, or makes one private, keeps it', async () => {
    const { owner, add } = await setUpInstall(db())
    const jo = await add('Jo', { ...viewer, permissions: ['types'] })
    const al = await add('Al', editor)
    const own = await make(jo, { private: true })
    expect(own.level).toBe('edit')
    expect((await al.ask('GET', `/types/${own.id}`)).status).toBe(404)
    expect((await look(owner, own)).level).toBe('edit')

    const { json: opened } = await change(jo, own, { private: false })
    expect((await look(al, own)).level).toBe('edit')
    const kim = await add('Kim', { ...editor, permissions: ['types'] })
    const { json: closed } = await change(kim, opened, { private: true })
    expect(closed).toMatchObject({ private: true, level: 'edit' })
    expect((await al.ask('GET', `/types/${own.id}`)).status).toBe(404)
  })

  test('nobody can give away a type they do not have', async () => {
    const { owner, add } = await setUpInstall(db())
    const secret = await make(owner, { private: true })
    const open = await make(owner, { name: 'Show', plural: 'Shows' })
    const access = (more: Partial<Access>) => ({ ...viewer, ...more })
    const jo = await add('Jo', access({ role: 'admin', permissions: ['people'], types: { [open.id]: 'none' } }))
    const al = await add('Al')
    const kim = await add('Kim', access({ types: { [secret.id]: 'edit' } }))
    const give = async (id: string, types: Access['types']) => {
      const { marker } = (await owner.ask('GET', `/members/${id}`)).json
      return (await jo.ask('PATCH', `/members/${id}`, { access: access({ types }), marker })).codes
    }
    // Al can see a type that Jo can't, so Jo can't change Al at all. Nor can Jo learn why.
    expect(await give(al.id, {})).toEqual(['more_than_you_have'])
    const list = (await jo.ask('GET', '/members')).json.items
    expect(list.map((each: { name: string; canChange: boolean }) => [each.name, each.canChange])).toEqual([
      ['Sam', false],
      ['Jo', false],
      ['Al', false],
      ['Kim', false],
    ])
    expect(JSON.stringify(list)).not.toContain(secret.id)
    expect((await kim.ask('GET', '/session')).json.access.types).toEqual({ [secret.id]: 'edit' })

    // Whoever Jo invites gets no more than Jo has, also where Jo can't see that anything is missing.
    const lee = await add('Lee', access({}), jo)
    expect((await lee.ask('GET', '/types')).json.items).toEqual([])
    expect((await owner.ask('GET', `/members/${lee.id}`)).json.access.types).toEqual({ [open.id]: 'none' })
    for (const { id } of [secret, open])
      expect(await give(lee.id, { [id]: 'view' })).toEqual([`invalid_value access.types.${id}`])
    const { json } = await jo.ask('GET', `/members/${lee.id}`)
    expect(json).toMatchObject({ canChange: true, access: { types: {} } })
    expect((await jo.ask('PATCH', `/members/${lee.id}`, { access: json.access, marker: json.marker })).status).toBe(200)
    expect((await owner.ask('GET', `/members/${lee.id}`)).json.access.types).toEqual({ [open.id]: 'none' })
  })
})
