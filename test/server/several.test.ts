// Duplicating an entry, and doing the same to several at once.

import { expect, test } from 'vitest'
import type { Entry, Outcome } from '../../src/shared/entries.ts'
import type { Grid } from '../../src/shared/sending.ts'
import type { Browser } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { upload } from './file-tools.ts'
import { kindsOf, makeType } from './history-tools.ts'
import { editorWith, setUp, viewerWith } from './sends-tools.ts'

const chosen = (...entries: Entry[]) => entries.map(({ id, marker }) => ({ id, marker }))
const look = async (who: Browser, id: string, language?: string) =>
  (await who.ask('GET', `/entries/${id}${language ? `?language=${language}` : ''}`)).json as Entry
/** What failed, by ID, as codes. */
const failures = ({ failed }: Outcome) =>
  Object.fromEntries(failed.map(each => [each.id, each.problems.map(p => p.code)]))

onBothEngines('duplicating an entry', db => {
  test('copies every language, link and file, and none of its log, history or sends', async () => {
    const world = await setUp(db())
    const { owner, author, blog, social, make, write, mark, plan, option } = world
    const writer = await make({ name: 'Ada' }, author)
    const photo = await upload(world, owner, 'photo.json', '{}')
    const original = await make({
      name: 'Hello',
      summary: 'A summary about harbours',
      body: '<p>Some <strong>bold</strong> words</p>',
      code: 'EN-1',
      mood: option('Calm'),
      authors: [writer.id],
      photos: [photo.id],
    })
    await write(original.id, { code: 'FR-1' }, 'fr')
    await owner.ask('POST', `/entries/${original.id}/log`, { text: 'A note' })
    await mark(original.id, 'en', blog.id)
    expect((await plan(owner, original.id, 'fr', social.id, { planned: '2027-01-02' })).status).toBe(200)

    const answer = await owner.ask('POST', `/entries/${original.id}/duplicate`, {})
    expect(answer.status).toBe(201)
    const copy = answer.json as Entry
    const before = await look(owner, original.id)
    expect(copy.id).not.toBe(original.id)
    expect(copy.key).toBe('hello-2')
    expect(copy.values).toEqual(before.values)
    expect(copy.files.map(each => each.id)).toEqual([photo.id])
    expect(copy.linked.map(each => each.id)).toEqual([writer.id])
    expect(copy.translated).toEqual(['fr'])
    expect((await look(owner, copy.id, 'fr')).values.code).toBe('FR-1')

    expect(await kindsOf(owner, copy)).toEqual(['added'])
    expect((await owner.ask('GET', `/entries/${copy.id}/log`)).json.items).toEqual([])
    const grid = (await owner.ask('GET', `/entries/${copy.id}/releases`)).json as Grid
    expect(grid.releases).toEqual([])

    // Found, listed and linked like any other.
    const found = (await owner.ask('GET', '/search?text=harbours')).json.items.map((each: Entry) => each.id)
    expect(found.sort()).toEqual([original.id, copy.id].sort())
    const linking = (await owner.ask('GET', `/entries/${writer.id}/linked-from`)).json.items
    expect(linking.map((each: { id: string }) => each.id).sort()).toEqual([original.id, copy.id].sort())

    // Each goes its own way, and the copy keeps its files when the original is gone.
    await write(copy.id, { summary: 'Another summary' })
    expect((await look(owner, original.id)).values.summary).toBe('A summary about harbours')
    expect((await owner.ask('DELETE', `/entries/${original.id}`)).status).toBe(204)
    expect((await owner.ask('POST', `/entries/${original.id}/delete-for-good`)).status).toBe(204)
    expect((await owner.ask('GET', `/files/${photo.id}/content`)).status).toBe(200)
    expect((await look(owner, copy.id)).files.map(each => each.id)).toEqual([photo.id])
  })

  test('starts again at the first step of a field shown as steps, and keeps every other choice', async () => {
    const { owner } = await setUp(db())
    const post = await makeType(owner, {
      name: 'Letter',
      plural: 'Letters',
      fields: [
        { name: 'Name', kind: 'text', title: true },
        { name: 'Stage', kind: 'choice', steps: true, options: ['Idea', 'Writing', 'Out'].map(name => ({ name })) },
        { name: 'Tone', kind: 'choice', options: ['Warm', 'Dry'].map(name => ({ name })) },
      ],
    })
    const option = (key: string, name: string) =>
      post.fields.find(each => each.key === key)!.options!.find(each => each.name === name)!.id
    const values = { name: 'Late openings', stage: option('stage', 'Out'), tone: option('tone', 'Dry') }
    const { json: sent } = await owner.ask('POST', '/entries', { type: post.id, values })
    const { json: copy } = await owner.ask('POST', `/entries/${sent.id}/duplicate`, {})
    expect(copy.values).toEqual({ ...values, stage: option('stage', 'Idea') })
    expect((await look(owner, sent.id)).values.stage).toBe(option('stage', 'Out'))
    // Going back to the first step is part of making the copy, not a change of its own.
    expect(await kindsOf(owner, copy)).toEqual(['added'])
  })

  test('starts its running fields from what they say now, and adds one copy for each "once"', async () => {
    const { owner, add } = await setUp(db())
    const plant = await makeType(owner, {
      name: 'Plant',
      plural: 'Plants',
      fields: [
        { name: 'Name', kind: 'text', title: true },
        { name: 'Height', kind: 'number', running: true },
      ],
    })
    const { json: fern } = await owner.ask('POST', '/entries', { type: plant.id, values: { name: 'Fern', height: 3 } })
    await owner.ask('POST', `/entries/${fern.id}/log`, { field: 'height', value: 5 })
    const once = crypto.randomUUID()
    const first = await owner.ask('POST', `/entries/${fern.id}/duplicate`, { once })
    const again = await owner.ask('POST', `/entries/${fern.id}/duplicate`, { once })
    expect(again.json.id).toBe(first.json.id)
    expect(first.json.values.height).toBe(5)
    const log = (await owner.ask('GET', `/entries/${first.json.id}/log`)).json.items
    expect(log.map((each: { value: unknown }) => each.value)).toEqual([5])
    const list = (await owner.ask('GET', `/entries?type=${plant.id}`)).json.items
    expect(list).toHaveLength(2)

    // Only for those who may add entries, and nothing from the trash.
    const viewer = await add('Vi')
    expect((await viewer.ask('POST', `/entries/${fern.id}/duplicate`, {})).codes).toEqual(['not_allowed'])
    const secret = await makeType(owner, {
      name: 'Secret',
      plural: 'Secrets',
      private: true,
      fields: [{ name: 'Name', kind: 'text', title: true }],
    })
    const { json: hidden } = await owner.ask('POST', '/entries', { type: secret.id, values: { name: 'Shh' } })
    const editor = await add('Ed', editorWith([]))
    expect((await editor.ask('POST', `/entries/${hidden.id}/duplicate`, {})).codes).toEqual(['not_found'])
    await owner.ask('DELETE', `/entries/${fern.id}`)
    expect((await owner.ask('POST', `/entries/${fern.id}/duplicate`, {})).codes).toEqual(['in_trash'])
  })
})

onBothEngines('changing several entries', db => {
  test('changes each as if alone, and says exactly which stayed as they were', async () => {
    const { owner, add, mole, make, write, option } = await setUp(db())
    const [a, b, c] = [await make({ name: 'A' }), await make({ name: 'B' }), await make({ name: 'C' })]
    const hidden = await make({ name: 'Mole' }, mole)
    await write(b.id, { summary: 'Changed by someone else' })
    await owner.ask('DELETE', `/entries/${c.id}`)
    const trashed = await look(owner, c.id)
    const editor = await add('Ed', editorWith([]))
    const answer = await editor.ask('POST', '/several/change', {
      entries: [...chosen(a, b, trashed), { id: hidden.id, marker: hidden.marker }],
      values: { mood: 'Calm' },
    })
    expect(answer.status).toBe(200)
    expect(answer.json.done).toEqual([a.id])
    expect(failures(answer.json)).toEqual({ [b.id]: ['changed'], [c.id]: ['in_trash'], [hidden.id]: ['not_found'] })
    expect((await look(owner, a.id)).values.mood).toBe(option('Calm'))
    expect((await look(owner, b.id)).values.mood).toBeUndefined()
    expect(await kindsOf(owner, a)).toEqual(['changed', 'added'])
  })

  test('answers as for one entry when none could change, all for the same reason', async () => {
    const { owner, add, make, write } = await setUp(db())
    const [a, b] = [await make({ name: 'A' }), await make({ name: 'B' })]
    const viewer = await add('Vi')
    const both = chosen(a, b)
    expect((await viewer.ask('POST', '/several/change', { entries: both, values: { mood: 'Calm' } })).codes).toEqual([
      'not_allowed',
    ])
    expect((await viewer.ask('POST', '/several/trash', { entries: both })).codes).toEqual(['not_allowed'])
    const wrong = await owner.ask('POST', '/several/change', { entries: both, values: { mood: 'Cross' } })
    expect([wrong.status, wrong.codes]).toEqual([400, ['invalid_value values.mood']])
    const unknown = await owner.ask('POST', '/several/change', { entries: both, values: { colour: 'Red' } })
    expect([unknown.status, unknown.codes]).toEqual([400, ['unknown_name values.colour']])
    expect((await look(owner, a.id)).marker).toBe(a.marker)

    // For different reasons, each is named.
    await write(a.id, { note: 'Meanwhile' })
    await owner.ask('DELETE', `/entries/${b.id}`)
    const apart = await owner.ask('POST', '/several/change', { entries: both, values: { note: 'x' } })
    expect([apart.status, apart.json.done, failures(apart.json)]).toEqual([
      200,
      [],
      { [a.id]: ['changed'], [b.id]: ['in_trash'] },
    ])
  })

  test("adds to lists and takes out of them, keeping links to what the person can't see", async () => {
    const { owner, mole, make, add } = await setUp(db())
    const note = await makeType(owner, {
      name: 'Note',
      plural: 'Notes',
      fields: [
        { name: 'Name', kind: 'text', title: true },
        { name: 'Tags', kind: 'tags' },
        { name: 'Colours', kind: 'choices', options: [{ name: 'Red' }, { name: 'Blue' }, { name: 'Green' }] },
        { name: 'Refs', kind: 'link', many: true },
        { name: 'Main', kind: 'link', many: false },
      ],
    })
    const colour = (name: string) => note.fields[2]!.options!.find(each => each.name === name)!.id
    const [e1, e2] = [await make({ name: 'One' }), await make({ name: 'Two' })]
    const hidden = await make({ name: 'Mole' }, mole)
    const makeNote = async (values: object) =>
      (await owner.ask('POST', '/entries', { type: note.id, values })).json as Entry
    const x = await makeNote({ name: 'X', tags: ['red', 'Blue'], colours: ['Red'], refs: [hidden.id, e1.id] })
    const y = await makeNote({ name: 'Y', tags: ['blue'] })
    const editor = await add('Ed', editorWith([]))
    const answer = await editor.ask('POST', '/several/change', {
      entries: chosen(x, y),
      add: { tags: ['Green', 'BLUE'], colours: ['Blue'], refs: [e2.id] },
      remove: { tags: ['RED'], colours: [colour('Red')], refs: [e1.id] },
    })
    expect(answer.json).toEqual({ done: [x.id, y.id], failed: [] })
    const [x2, y2] = [await look(owner, x.id), await look(owner, y.id)]
    expect(x2.values.tags).toEqual(['Blue', 'Green'])
    expect(y2.values.tags).toEqual(['blue', 'Green'])
    expect(x2.values.colours).toEqual([colour('Blue')])
    expect(x2.values.refs).toEqual([hidden.id, e2.id])

    const single = await owner.ask('POST', '/several/change', { entries: chosen(x2), add: { main: [e1.id] } })
    expect([single.status, single.codes]).toEqual([400, ['invalid_value values.main']])
    const twice = await owner.ask('POST', '/several/change', {
      entries: chosen(x2),
      values: { tags: ['a'] },
      add: { tags: ['b'] },
    })
    expect(twice.codes).toEqual(['invalid_value values.tags'])
  })

  test('writes in the language the list is shown in', async () => {
    const { owner, make } = await setUp(db())
    const a = await make({ name: 'A', code: 'EN' })
    const inFrench = await look(owner, a.id, 'fr')
    const answer = await owner.ask('POST', '/several/change', {
      entries: chosen(inFrench),
      language: 'fr',
      values: { code: 'FR' },
    })
    expect(answer.json.done).toEqual([a.id])
    expect((await look(owner, a.id, 'fr')).values.code).toBe('FR')
    expect((await look(owner, a.id)).values.code).toBe('EN')
  })

  test('changes 100 at once, and names each that stayed as it was', async () => {
    const { owner, make, write } = await setUp(db())
    const all: Entry[] = []
    for (let i = 0; i < 100; i++) all.push(await make({ name: `Entry ${i}` }))
    const late = [all[7]!, all[42]!, all[99]!]
    for (const each of late) await write(each.id, { summary: 'Meanwhile' })
    await owner.ask('DELETE', `/entries/${all[0]!.id}`)
    const answer = await owner.ask('POST', '/several/change', { entries: chosen(...all), values: { note: 'Checked' } })
    expect(answer.json.done).toHaveLength(96)
    expect(failures(answer.json)).toEqual({
      [all[0]!.id]: ['in_trash'],
      ...Object.fromEntries(late.map(each => [each.id, ['changed']])),
    })
    expect((await look(owner, all[50]!.id)).values.note).toBe('Checked')
  })

  test('refuses more than 100, the same entry twice, and nothing to change', async () => {
    const { owner, make } = await setUp(db())
    const a = await make({ name: 'A' })
    const many = Array.from({ length: 101 }, (_, i) => ({ id: `${i}`, marker: '1-1' }))
    expect((await owner.ask('POST', '/several/change', { entries: many, values: { note: 'x' } })).status).toBe(400)
    const twice = await owner.ask('POST', '/several/change', { entries: chosen(a, a), values: { note: 'x' } })
    expect(twice.status).toBe(400)
    expect((await owner.ask('POST', '/several/change', { entries: chosen(a) })).status).toBe(400)
    expect((await owner.ask('POST', '/several/trash', { entries: [] })).status).toBe(400)
  })
})

onBothEngines('the trash for several entries', db => {
  test('puts several in and takes them out, and leaves alone what changed since', async () => {
    const { owner, article, make, write } = await setUp(db())
    const [a, b, c] = [await make({ name: 'A' }), await make({ name: 'B' }), await make({ name: 'C' })]
    await write(c.id, { note: 'Later' })
    const out = await owner.ask('POST', '/several/trash', { entries: chosen(a, b, c) })
    expect(out.json.done).toEqual([a.id, b.id])
    expect(failures(out.json)).toEqual({ [c.id]: ['changed'] })
    const trashed = (await owner.ask('GET', `/entries?type=${article.id}&trashed=true`)).json.items as Entry[]
    expect(trashed.map(each => each.id).sort()).toEqual([a.id, b.id].sort())

    const back = await owner.ask('POST', '/several/restore', { entries: chosen(...trashed, await look(owner, c.id)) })
    expect(back.json.done.sort()).toEqual([a.id, b.id].sort())
    expect(failures(back.json)).toEqual({ [c.id]: ['not_in_trash'] })
    expect((await look(owner, a.id)).trashed).toBeUndefined()
    // Right after, without knowing what it became.
    await owner.ask('POST', '/several/trash', { entries: chosen(await look(owner, a.id)) })
    expect((await owner.ask('POST', '/several/restore', { entries: [{ id: a.id }] })).json.done).toEqual([a.id])
  })

  test('takes the marker of the language the list is shown in', async () => {
    const { owner, make } = await setUp(db())
    const a = await make({ name: 'A' })
    const inFrench = await look(owner, a.id, 'fr')
    const answer = await owner.ask('POST', '/several/trash', { entries: chosen(inFrench), language: 'fr' })
    expect(answer.json.done).toEqual([a.id])
  })
})

onBothEngines('marking several sent', db => {
  test('records each with its own copy, and names those that were missing something or changed', async () => {
    const { owner, make, blog, sends, marker, plan, cell } = await setUp(db())
    const [a, b, c] = [
      await make({ name: 'A', code: 'A1' }),
      await make({ name: 'B' }),
      await make({ name: 'C', code: 'C1' }),
    ]
    await plan(owner, a.id, 'en', blog.id, { planned: '2027-01-02' })
    const stale = await marker(c.id, 'en', blog.id)
    await plan(owner, c.id, 'en', blog.id, { planned: '2027-01-03' })
    const cells = [
      { entry: a.id, marker: await marker(a.id, 'en', blog.id) },
      { entry: b.id, marker: await marker(b.id, 'en', blog.id) },
      { entry: c.id, marker: stale },
    ]
    const body = { language: 'en', channel: blog.id, cells, note: 'All at once' }
    const answer = await owner.ask('POST', '/several/sent', body)
    expect(answer.json.done).toEqual([a.id])
    expect(failures(answer.json)).toEqual({ [b.id]: ['required'], [c.id]: ['changed'] })
    const [sent] = await sends(a.id, 'en', blog.id)
    expect(sent!.note).toBe('All at once')
    expect(sent!.copy.fields.find(each => each.key === 'name')!.value).toBe('A')
    expect((await cell(a.id, 'en', blog.id))!.planned).toBeNull()

    const anyway = await owner.ask('POST', '/several/sent', {
      ...body,
      cells: [{ entry: b.id, marker: await marker(b.id, 'en', blog.id) }],
      anyway: true,
    })
    const [recorded] = await sends(b.id, 'en', blog.id)
    expect(recorded!.missing.map(each => each.name)).toEqual(['Code'])
    expect(anyway.json).toEqual({
      done: [b.id],
      failed: [],
      sends: [{ id: recorded!.id, entry: b.id, missing: recorded!.missing }],
    })
  })

  test('takes several sends back at once, each as for one, and their plans come back', async () => {
    const { owner, add, make, mole, blog, sends, marker, plan, cell, mark } = await setUp(db())
    const [a, b] = [await make({ name: 'A', code: 'A1' }), await make({ name: 'B', code: 'B1' })]
    await plan(owner, a.id, 'en', blog.id, { planned: '2027-01-02' })
    const marked = await owner.ask('POST', '/several/sent', {
      language: 'en',
      channel: blog.id,
      cells: [
        { entry: a.id, marker: await marker(a.id, 'en', blog.id) },
        { entry: b.id, marker: await marker(b.id, 'en', blog.id) },
      ],
    })
    const ids = (marked.json.sends as { id: string; entry: string }[]).map(each => each.id)
    expect(marked.json.sends.map((each: { entry: string }) => each.entry)).toEqual([a.id, b.id])
    const hidden = await make({ name: 'Mole' }, mole)
    const theirs = await mark(hidden.id, 'en', blog.id)
    const ask = async (who: typeof owner, sent: string[]) => {
      const { status, codes, json } = await who.ask('POST', '/several/unsend', { sends: sent })
      return [status, codes, json]
    }
    // Hidden and missing are the same: not found.
    const editor = await add('Ed', editorWith(['send']))
    expect(await ask(editor, [theirs.id, 'missing'])).toEqual([404, ['not_found'], expect.anything()])
    expect((await ask(await add('Vi', viewerWith([])), ids)).slice(0, 2)).toEqual([403, ['not_allowed']])
    expect((await ask(owner, [ids[0]!, ids[0]!]))[0]).toBe(400)
    expect((await ask(owner, []))[0]).toBe(400)
    expect(
      (
        await ask(
          owner,
          Array.from({ length: 101 }, (_, i) => `s${i}`),
        )
      )[0],
    ).toBe(400)

    expect(await ask(editor, [...ids, theirs.id])).toEqual([
      200,
      [],
      { done: ids, failed: [{ id: theirs.id, problems: [expect.objectContaining({ code: 'not_found' })] }] },
    ])
    expect(await sends(a.id, 'en', blog.id)).toEqual([])
    expect(await sends(b.id, 'en', blog.id)).toEqual([])
    expect((await cell(a.id, 'en', blog.id))!.planned).toEqual({ day: '2027-01-02' })
    expect(await sends(hidden.id, 'en', blog.id)).toHaveLength(1)
  })
})

onBothEngines('planning several', db => {
  test("plans the same cell of each, keeps its text and hold, and names those that changed or aren't going", async () => {
    const { owner, add, mole, make, plan, cell, marker, social, activity } = await setUp(db())
    const [a, b, c, d] = [
      await make({ name: 'A' }),
      await make({ name: 'B' }),
      await make({ name: 'C' }),
      await make({ name: 'D' }),
    ]
    const hidden = await make({ name: 'Mole' }, mole)
    await plan(owner, a.id, 'fr', social.id, { hold: true, text: 'Salut' })
    const stale = await marker(b.id, 'fr', social.id)
    await plan(owner, b.id, 'fr', social.id, { planned: '2027-01-01' })
    await plan(owner, c.id, 'fr', social.id, { going: false })
    await owner.ask('DELETE', `/entries/${d.id}`)
    const before = await activity('release_changed')
    const editor = await add('Ed', editorWith(['send']))
    const cells = [
      { entry: a.id, marker: await marker(a.id, 'fr', social.id) },
      { entry: b.id, marker: stale },
      { entry: c.id, marker: await marker(c.id, 'fr', social.id) },
      { entry: d.id, marker: 0 },
      { entry: hidden.id, marker: 0 },
    ]
    const planned = '2027-02-03T09:30:00+01:00'
    const answer = await editor.ask('POST', '/several/plan', { language: 'fr', channel: social.id, cells, planned })
    expect(answer.status).toBe(200)
    expect(answer.json.done).toEqual([a.id])
    expect(failures(answer.json)).toEqual({
      [b.id]: ['changed'],
      [c.id]: ['invalid_value'],
      [d.id]: ['in_trash'],
      [hidden.id]: ['not_found'],
    })
    expect(await cell(a.id, 'fr', social.id)).toMatchObject({
      planned: { day: '2027-02-03', at: '2027-02-03T08:30:00.000Z' },
      hold: true,
      text: 'Salut',
      marker: 2,
    })
    expect(await cell(b.id, 'fr', social.id)).toMatchObject({ planned: { day: '2027-01-01' } })
    expect((await cell(c.id, 'fr', social.id))!.planned).toBeNull()
    expect(await cell(a.id, 'en', social.id)).toBeUndefined()
    // The same record as for one cell, for each that changed.
    const after = await activity('release_changed')
    expect(after.slice(0, -before.length)).toMatchObject([{ entry: { id: a.id }, by: { name: 'Ed' } }])

    // A cell nobody had changed yet, in the first language, and taking a plan away.
    const first = await owner.ask('POST', '/several/plan', {
      language: 'en',
      channel: social.id,
      cells: [
        { entry: b.id, marker: 0 },
        { entry: a.id, marker: 0 },
      ],
      planned: '2027-03-04',
    })
    expect(first.json).toEqual({ done: [b.id, a.id], failed: [] })
    expect(await cell(b.id, 'en', social.id)).toMatchObject({ planned: { day: '2027-03-04' }, marker: 1 })
    const none = { language: 'fr', channel: social.id, cells: [{ entry: a.id, marker: 2 }], planned: null }
    expect((await owner.ask('POST', '/several/plan', none)).json.done).toEqual([a.id])
    expect(await cell(a.id, 'fr', social.id)).toMatchObject({ planned: null, hold: true, marker: 3 })
  })

  test('answers as for one cell when none could be planned, all for the same reason', async () => {
    const { owner, add, make, mole, article, blog, social, plan, cell, marker } = await setUp(db())
    const [a, b] = [await make({ name: 'A' }), await make({ name: 'B' })]
    const cells = [
      { entry: a.id, marker: 0 },
      { entry: b.id, marker: 0 },
    ]
    const body = { language: 'fr', channel: social.id, cells, planned: '2027-02-03' }
    const ask = async (who: Browser, change: object = {}) => {
      const { status, codes } = await who.ask('POST', '/several/plan', { ...body, ...change })
      return [status, codes]
    }
    expect(await ask(await add('Vi', viewerWith([])))).toEqual([403, ['not_allowed']])
    const editor = await add('Ed', editorWith([]))
    expect(await ask(editor)).toEqual([403, ['not_allowed']])
    // Without the permission, nothing says which entries are there.
    const hidden = await make({ name: 'Mole' }, mole)
    expect(await ask(editor, { cells: [...cells, { entry: hidden.id, marker: 0 }] })).toEqual([403, ['not_allowed']])
    expect(await ask(owner, { planned: 'soon' })).toEqual([400, ['invalid_value planned']])
    expect(await ask(owner, { colour: 'Red' })).toEqual([400, ['unknown_name colour']])
    expect((await ask(owner, { cells: [cells[0], cells[0]] }))[0]).toBe(400)
    expect((await ask(owner, { cells: [] }))[0]).toBe(400)
    const many = Array.from({ length: 101 }, (_, i) => ({ entry: `e${i}`, marker: 0 }))
    expect((await ask(owner, { cells: many }))[0]).toBe(400)
    expect(await ask(owner, { channel: 'missing' })).toEqual([404, ['not_found']])
    expect(await ask(owner, { language: 'de' })).toEqual([404, ['not_found']])
    await plan(owner, a.id, 'fr', social.id, { hold: true })
    await plan(owner, b.id, 'fr', social.id, { hold: true })
    expect(await ask(owner)).toEqual([409, ['changed']])
    expect(await cell(a.id, 'fr', social.id)).toMatchObject({ planned: null, marker: 1 })

    // A channel that the type doesn't use, or doesn't take the language.
    const other = (await owner.ask('POST', '/channels', { name: 'Print', languages: ['en'] })).json
    expect(await ask(owner, { channel: other.id })).toEqual([404, ['not_found']])
    const now = (await owner.ask('GET', `/types/${article.id}`)).json
    const channels = [{ id: blog.id }, { id: social.id }, { id: other.id }].map(each => ({ ...each, since: null }))
    await owner.ask('PATCH', `/types/${article.id}`, { marker: now.marker, channels })
    expect(await ask(owner, { channel: other.id, cells: [{ entry: a.id, marker: 0 }] })).toEqual([404, ['not_found']])
    const english = { language: 'en', channel: other.id, cells: [{ entry: a.id, marker: 0 }] }
    expect((await owner.ask('POST', '/several/plan', { ...body, ...english })).json.done).toEqual([a.id])
    expect(await marker(a.id, 'en', other.id)).toBe(1)
  })
})
