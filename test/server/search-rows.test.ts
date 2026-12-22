// The line shown for a search hit needs little, even when what it found is long.

import { expect, test } from 'vitest'
import type { SearchResult } from '../../src/shared/entries.ts'
import { setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'
import * as sample from './file-samples.ts'
import { upload } from './file-tools.ts'
import { make, makeType } from './history-tools.ts'
import { setUpDocs } from './lists-in-languages-tools.ts'

const name = { name: 'Name', kind: 'text', title: true }

onBothEngines('a short card in search', db => {
  test('keeps all the matches, their summaries and the words found in a long field', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner, {
      name: 'Interview',
      plural: 'Interviews',
      fields: [
        name,
        { name: 'Place', kind: 'text', inList: true },
        { name: 'Transcript', kind: 'long_text', inList: false },
      ],
    })
    const transcript = 'The boat to Pine Island '.repeat(1600).trimEnd()
    for (let i = 0; i < 50; i++) await make(owner, type, { name: `Interview ${i}`, place: 'Shediac', transcript })
    const path = '/search?text=interview&limit=50'
    const answer = await owner.ask('GET', `${path}&compact=true`)
    expect(answer.status).toBe(200)
    const hits: SearchResult[] = answer.json.items
    expect(hits).toHaveLength(50)
    expect(hits.every(each => each.card?.values.place === 'Shediac')).toBe(true)
    const json = JSON.stringify(answer.json)
    expect(json.includes('Pine Island')).toBe(false)
    expect(Buffer.byteLength(json)).toBeLessThan(64 * 1024)
    const usual = await owner.ask('GET', path)
    expect(hits.map(each => each.id)).toEqual(usual.json.items.map((each: SearchResult) => each.id))
    expect(usual.json.items[0].card.values.transcript).toBe(transcript)
    const quote = await owner.ask('GET', '/search?text=pine&compact=true&limit=1')
    expect(quote.json.items[0].found.text).toContain('Pine')
    expect(quote.json.items[0].card.values).not.toHaveProperty('transcript')
    expect(quote.json.next).toBeTruthy()
    const more = await owner.ask(
      'GET',
      `/search?text=pine&compact=true&limit=1&after=${encodeURIComponent(quote.json.next)}`,
    )
    expect(more.status).toBe(200)
    expect(more.json.items[0].id).not.toBe(quote.json.items[0].id)
    expect(more.json.items[0].card.values).toEqual({ place: 'Shediac' })
  })

  test('still names the language and place of a match in a field outside the summary', async () => {
    const { owner, write, banana } = await setUpDocs(db())
    await write(banana.id, 'fr', { note: 'une lanterne bleue' })
    const answer = await owner.ask('GET', '/search?text=lanterne&compact=true')
    expect(answer.status).toBe(200)
    expect(answer.json.items).toHaveLength(1)
    const [one] = answer.json.items as SearchResult[]
    expect(one).toMatchObject({ id: banana.id, title: 'Banana', found: { field: 'Note', language: 'fr' } })
    expect(one!.found!.text).toContain('lanterne')
    expect(one!.card!.values).not.toHaveProperty('note')
  })

  test('keeps the first picture and named links, and shortens long text used in the line', async () => {
    const world = await setUpInstall(db())
    const { owner } = world
    const type = await makeType(owner, {
      name: 'Boat',
      plural: 'Boats',
      fields: [
        name,
        { name: 'Parent', kind: 'link', inList: true },
        { name: 'Peer', kind: 'link', inList: false },
        { name: 'Route', kind: 'long_text', inList: true },
        { name: 'Ready', kind: 'toggle', inList: true },
        { name: 'Spare', kind: 'text', inList: true },
        { name: 'Pictures', kind: 'file', many: true },
      ],
    })
    const parent = await make(owner, type, { name: 'Dawn' })
    const peer = await make(owner, type, { name: 'Dusk' })
    const first = await upload(world, owner, 'one.png', sample.png())
    const second = await upload(world, owner, 'two.png', sample.png(4, 4))
    const extra = [
      { name: 'Overview', kind: 'long_text', value: 'Goes to Halifax.' },
      { name: 'Port', kind: 'file', value: [second.id] },
    ]
    const route = `${'a'.repeat(199)}🌊 ocean`
    await make(
      owner,
      type,
      {
        name: 'Harbour',
        ready: false,
        parent: [parent.id],
        peer: [peer.id],
        route,
        pictures: [first.id, second.id],
      },
      { extra },
    )
    await make(owner, type, { name: 'Ferry' }, { extra })
    const answer = await owner.ask('GET', '/search?text=harbour&compact=true')
    expect(answer.status).toBe(200)
    const card = (answer.json.items[0] as SearchResult).card!
    expect(card.values).toEqual({
      route: `${'a'.repeat(199)}🌊…`,
      ready: false,
      parent: [parent.id],
      pictures: [first.id],
    })
    expect(card.files.map(file => file.id)).toEqual([first.id])
    expect(card.linked.map(link => link.title)).toEqual(['Dawn'])
    expect(card.extra).toEqual([])
    const ferry = await owner.ask('GET', '/search?text=ferry&compact=true')
    const other = (ferry.json.items[0] as SearchResult).card!
    expect(other.extra.map(field => field.value)).toEqual([[second.id]])
    expect(other.files.map(file => file.id)).toEqual([second.id])
    const title = await owner.ask('GET', '/search?text=ferry&title=true&compact=true')
    expect(title.status).toBe(200)
    expect(title.json.items[0]).not.toHaveProperty('card')
  })
})
