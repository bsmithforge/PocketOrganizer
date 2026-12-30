// The story of an entry: notes, values, when it was added, changes, stages, plans and sends, in one timeline.

import { expect, test } from 'vitest'
import type { Story, StoryItem } from '../../src/shared/story.ts'
import { type Browser, setUpInstall } from './browser.ts'
import { makeChannel } from './channels-tools.ts'
import { onBothEngines } from './engines.ts'
import { edit, longAgo, look, make, makeType, setUp as setUpGoats } from './history-tools.ts'

const kindOf = (each: StoryItem) => ('added' in each && each.added ? 'added' : each.kind)
async function story(who: Browser, id: string, query = '') {
  const { status, json, codes } = await who.ask('GET', `/entries/${id}/story?${query}`)
  if (status !== 200) throw new Error(`Refused: ${status} ${codes}`)
  return json as Story
}
const kinds = async (who: Browser, id: string, query = '') => (await story(who, id, query)).items.map(kindOf)

onBothEngines('the story', db => {
  async function setUp() {
    const install = await setUpInstall(db())
    const { owner } = install
    const blog = await makeChannel(owner, { name: 'Blog' })
    const type = await makeType(owner, {
      ...{ name: 'Goat', plural: 'Goats', sending: true, channels: [{ id: blog.id }] },
      fields: [
        { name: 'Name', kind: 'text', title: true },
        { name: 'Vet', kind: 'text' },
        { name: 'Weight', kind: 'number', running: true },
        { name: 'Stage', kind: 'choice', steps: true, options: [{ name: 'New' }, { name: 'Settled' }] },
      ],
    })
    const stage = type.fields.find(each => each.key === 'stage')!.options!.find(each => each.name === 'Settled')!
    const { json: entry } = await owner.ask('POST', '/entries', { type: type.id, values: { name: 'Juniper' } })
    // What comes after it is a change of its own, not part of adding it.
    await longAgo(db(), entry.id)
    const { json: now } = await owner.ask('GET', `/entries/${entry.id}`)
    const changed = await owner.ask('PATCH', `/entries/${entry.id}`, {
      marker: now.marker,
      values: { vet: 'Dr Ada', stage: stage.id },
    })
    expect(changed.status).toBe(200)
    await owner.ask('POST', `/entries/${entry.id}/log`, { text: 'Ate the fence' })
    await owner.ask('POST', `/entries/${entry.id}/log`, { field: 'weight', value: 12.5 })
    const cell = `/entries/${entry.id}/releases/en/${blog.id}`
    const marker = async () => (await owner.ask('GET', `/entries/${entry.id}/releases`)).json.releases[0].marker
    await owner.ask('PATCH', cell, { marker: 0, planned: '2099-01-02' })
    expect((await owner.ask('POST', `${cell}/sends`, { marker: await marker(), anyway: true })).status).toBe(201)
    // Sending clears the plan, and the story shows the plans there are now.
    await owner.ask('PATCH', cell, { marker: await marker(), planned: '2099-02-03' })
    return { ...install, entry, blog }
  }

  test('one timeline has every kind, newest first, and says who added it', async () => {
    const { owner, entry } = await setUp()
    const all = await story(owner, entry.id)
    expect(new Set(all.items.map(kindOf))).toEqual(
      new Set(['added', 'edit', 'stage', 'note', 'reading', 'send', 'plan']),
    )
    const added = all.items.find(each => kindOf(each) === 'added')!
    expect(added).toMatchObject({ kind: 'edit', fields: [], by: { name: expect.any(String) } })
    // Adding it is the oldest thing that happened, apart from a plan for later.
    expect(
      all.items
        .filter(each => each.kind !== 'plan')
        .map(kindOf)
        .at(-1),
    ).toBe('added')
    const edit = all.items.find(each => kindOf(each) === 'edit')!
    expect(edit).toMatchObject({ fields: ['Vet'] })
  })

  test('says when a send was recorded, and who sent or wrote what a file brought in', async () => {
    const { owner, entry, blog } = await setUp()
    const before = new Date().toISOString()
    const cell = `/entries/${entry.id}/releases/en/${blog.id}`
    const { marker } = (await owner.ask('GET', `/entries/${entry.id}/releases`)).json.releases[0]
    const past = { marker, at: '2016-05-20T12:00:00.000Z', anyway: true }
    expect((await owner.ask('POST', `${cell}/sends`, past)).status).toBe(201)
    const sends = async () => (await story(owner, entry.id, 'kind=send')).items
    const [, old] = await sends()
    expect(old).toMatchObject({ kind: 'send', at: past.at, by: { name: 'Sam' }, recorded: expect.any(String) })
    expect(old && 'recorded' in old && old.recorded >= before).toBe(true)
    expect(old).not.toHaveProperty('writer')
    const last = async () => (await owner.ask('GET', `/entries/${entry.id}`)).json.last
    expect(Object.values(await last())).toEqual([expect.not.objectContaining({ writer: expect.anything() })])

    // As bringing in a file that says so writes them.
    for (const table of ['sends', 'log'] as const) await db().updateTable(table).set({ writer: 'Alex Kim' }).execute()
    expect((await sends()).map(each => 'writer' in each && each.writer)).toEqual(['Alex Kim', 'Alex Kim'])
    expect(Object.values(await last())).toEqual([expect.objectContaining({ writer: 'Alex Kim' })])
  })

  test('says it was added when it was, though what is written soon after is part of adding it', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner, {
      ...{ name: 'Hen', plural: 'Hens' },
      fields: [
        { name: 'Name', kind: 'text', title: true },
        { name: 'Arrived', kind: 'date' },
      ],
    })
    const { json: entry } = await owner.ask('POST', '/entries', { type: type.id, values: { name: 'Marigold' } })
    const later = () => new Promise(done => setTimeout(done, 20))
    await later()
    await owner.ask('POST', `/entries/${entry.id}/log`, { text: 'Limps a little' })
    await later()
    const { json: now } = await owner.ask('GET', `/entries/${entry.id}`)
    const changed = await owner.ask('PATCH', `/entries/${entry.id}`, {
      marker: now.marker,
      values: { arrived: '2026-12-23' },
    })
    expect(changed.status).toBe(200)
    const { items } = await story(owner, entry.id)
    expect(items.map(kindOf)).toEqual(['note', 'added'])
    // Within the moment of adding, rather than when the last change of that version was made.
    expect(Date.parse((items[1] as { at: string }).at) - Date.parse(entry.added.at)).toBeLessThan(15)
  })

  test('in another language, also has what every language shares, but not what the first wrote for itself', async () => {
    const { owner } = await setUpInstall(db())
    expect((await owner.ask('PUT', '/languages', { languages: ['en', 'fr'], language: 'en' })).status).toBe(200)
    const type = await makeType(owner, {
      ...{ name: 'Post', plural: 'Posts', languages: true, language: 'en' },
      fields: [
        { name: 'Title', kind: 'text', title: true },
        { name: 'Summary', kind: 'text', perLanguage: true },
        { name: 'Author', kind: 'text' },
        { name: 'Stage', kind: 'choice', steps: true, options: [{ name: 'Idea' }, { name: 'Writing' }] },
      ],
    })
    const writing = type.fields.find(each => each.key === 'stage')!.options!.find(each => each.name === 'Writing')!
    const { json: entry } = await owner.ask('POST', '/entries', { type: type.id, values: { title: 'Spring hours' } })
    const change = async (values: object, language?: string) => {
      await longAgo(db(), entry.id)
      const at = language ? `?language=${language}` : ''
      const { json: now } = await owner.ask('GET', `/entries/${entry.id}${at}`)
      const changed = await owner.ask('PATCH', `/entries/${entry.id}${at}`, { marker: now.marker, values })
      expect(changed.status).toBe(200)
    }
    await change({ stage: writing.id, author: 'Ada', summary: 'From April' })
    await change({ summary: 'From the first of April' })
    await change({ title: 'Horaires de printemps' }, 'fr')
    const { items } = await story(owner, entry.id, 'language=fr')
    const edits = items.filter(each => each.kind === 'edit' && !('added' in each && each.added))
    expect(new Set(items.map(kindOf))).toEqual(new Set(['added', 'edit', 'stage']))
    expect(items.find(each => each.kind === 'stage')).toMatchObject({ now: writing.id })
    // French's own change, and the shared one without the English summary. The English summary alone isn't there.
    expect(edits.map(each => (each as { fields: string[] }).fields)).toEqual([['Title'], ['Author']])
    // The first language keeps its own story as it was.
    const english = await story(owner, entry.id)
    expect(
      english.items.filter(each => each.kind === 'edit').map(each => (each as { fields: string[] }).fields),
    ).toEqual([['Summary'], ['Summary', 'Author'], []])
  })

  test('narrows to where it went, to changes, to notes and to one running field', async () => {
    const { owner, entry } = await setUp()
    expect(new Set(await kinds(owner, entry.id, 'kind=went'))).toEqual(new Set(['send', 'plan']))
    expect(new Set(await kinds(owner, entry.id, 'kind=changes'))).toEqual(new Set(['added', 'edit', 'stage']))
    expect(await kinds(owner, entry.id, 'kind=note')).toEqual(['note'])
    expect(await kinds(owner, entry.id, 'field=weight')).toEqual(['reading'])
    expect(new Set(await kinds(owner, entry.id, 'kind=edit'))).toEqual(new Set(['added', 'edit']))
    expect((await owner.ask('GET', `/entries/${entry.id}/story?kind=everything`)).status).toBe(400)
  })
})

onBothEngines('a value that leads only to something hidden', db => {
  test('says nothing, on the entry, in a list or in answer to a file', async () => {
    const { sam, ed, goats, vault } = await setUpGoats(db())
    const box = await make(sam, vault, { name: 'Box' })
    const own = { extra: [{ name: 'Den', kind: 'link', running: true }] }
    const pip = await edit(sam, await make(sam, goats, { name: 'Pip' }), {}, own)
    const pop = await edit(sam, await make(sam, goats, { name: 'Pop' }), {}, own)
    const said = { field: pip.extra[0]!.id, value: [box.id], text: 'It moved to Box' }
    expect((await sam.ask('POST', `/entries/${pip.id}/log`, said)).status).toBe(201)

    const newest = async (who: Browser) => {
      const { items } = (await who.ask('GET', `/entries?type=${goats.id}`)).json
      const own = async (id: string) => [
        (await look(who, { id })).extra[0]!.last?.count,
        items.find((each: { id: string }) => each.id === id).extra?.[0]?.last?.count,
      ]
      return [await own(pip.id), await own(pop.id)]
    }
    expect((await newest(sam))[0]![0]).toBe(1)
    const [ofPip, ofPop] = await newest(ed)
    expect(ofPip).toEqual(ofPop)
    expect(ofPip![0]).toBeUndefined()

    // A file without the field is answered as for an entry that has nothing hidden in it.
    const without = async (id: string) => {
      const { text } = await ed.ask('GET', `/entries/${id}/file`)
      const file = text.replace(/extra:\n(?: .*\n)+/, '')
      expect(file).not.toBe(text)
      return (await ed.ask('POST', `/entries/${id}/file/preview`, { file })).json.mistakes
    }
    expect(await without(pip.id)).toEqual(await without(pop.id))
  })

  test('says nothing in what a list is narrowed or sorted by, or in what search finds', async () => {
    const { sam, ed, vault } = await setUpGoats(db())
    const box = await make(sam, vault, { name: 'Box' })
    const pens = await makeType(sam, {
      ...{ name: 'Pen', plural: 'Pens' },
      fields: [
        { name: 'Name', kind: 'text', title: true },
        { name: 'Lair', kind: 'link', many: true, running: true },
      ],
    })
    const own = { extra: [{ name: 'Den', kind: 'link', running: true }] }
    const pip = await edit(sam, await make(sam, pens, { name: 'Pip' }), {}, own)
    await edit(sam, await make(sam, pens, { name: 'Pop' }), {}, own)
    const lair = pens.fields.find(each => each.key === 'lair')!.id
    for (const [field, text] of [
      ['lair', 'Moved to Zanzibar'],
      [pip.extra[0]!.id, 'Moved to Quebec'],
    ])
      expect((await sam.ask('POST', `/entries/${pip.id}/log`, { field, value: [box.id], text })).status).toBe(201)

    const listed = async (who: Browser, shape: object) => {
      const query = new URLSearchParams({ type: pens.id, shape: JSON.stringify(shape) })
      const { status, json } = await who.ask('GET', `/entries?${query}`)
      expect(status).toBe(200)
      return json.items.map((each: { title: string }) => each.title)
    }
    const searched = async (who: Browser, text: string) =>
      (await who.ask('GET', `/search?text=${text}`)).json.items.map((each: { title: string }) => each.title)
    for (const field of [`log:${lair}`, 'log:extra:link:den']) {
      const has = { conditions: [{ field, is: 'not_empty' }] }
      const lately = { conditions: [{ field, is: 'last_days', value: 7 }] }
      expect([await listed(sam, has), await listed(ed, has)]).toEqual([['Pip'], []])
      expect([await listed(sam, lately), await listed(ed, lately)]).toEqual([['Pip'], []])
      expect(await listed(ed, { conditions: [{ field, is: 'empty' }] })).toHaveLength(2)
    }
    // Both come in the same place whichever way they are sorted, as two that have no value at all do.
    const sorted = (down: boolean) => listed(ed, { sort: [{ field: `log:${lair}`, down }] })
    expect(await sorted(true)).toEqual(await sorted(false))
    for (const word of ['Zanzibar', 'Quebec'])
      expect([await searched(sam, word), await searched(ed, word)]).toEqual([['Pip'], []])
  })
})
