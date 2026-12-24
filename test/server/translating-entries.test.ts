// Reading and saving an entry in another language: what is shared, what is its own, and the markers.

import { expect, test } from 'vitest'
import type { EntryType } from '../../src/shared/types.ts'
import { onBothEngines } from './engines.ts'
import { upload } from './file-tools.ts'
import { makeType } from './history-tools.ts'
import { asked, setUp } from './translating-tools.ts'

onBothEngines('an entry in another language', db => {
  test('shows what all languages share, its own words, and the title of the first until it has one', async () => {
    const { owner, make, read, save } = await setUp(db())
    const entry = await make({ name: 'Hello', code: 'A1', blurb: 'One', body: 'Plain' })
    expect(await read(entry.id)).toMatchObject({ title: 'Hello', language: 'en', values: { code: 'A1', blurb: 'One' } })
    expect(await read(entry.id, 'en')).toMatchObject({ language: 'en', title: 'Hello' })

    const before = await read(entry.id, 'fr')
    expect(before).toMatchObject({ language: 'fr', title: 'Hello', values: { code: 'A1' } })
    expect(before.values.blurb).toBeUndefined()
    expect(before.values.body).toBeUndefined()

    const done = await save(entry.id, { name: 'Bonjour', blurb: 'Un' }, 'fr')
    expect(done).toMatchObject({ language: 'fr', title: 'Bonjour', values: { code: 'A1', blurb: 'Un' } })
    // The first language is not touched.
    expect(await read(entry.id)).toMatchObject({ title: 'Hello', values: { code: 'A1', blurb: 'One', body: 'Plain' } })
    // German still has nothing of its own.
    expect(await read(entry.id, 'de')).toMatchObject({ title: 'Hello' })
    // How much of each is written: two of Name, Blurb and Body in French, from wherever it is read.
    for (const language of [undefined, 'fr', 'de'])
      expect((await read(entry.id, language)).written).toEqual({ fr: 2, de: 0 })
    await save(entry.id, { body: 'Simple' }, 'fr')
    expect((await read(entry.id)).written).toEqual({ fr: 3, de: 0 })
    expect((await owner.ask('GET', `/entries?type=${entry.type}`)).json.items[0].title).toBe('Hello')
  })

  test('changes what all languages share when it is saved there', async () => {
    const { make, read, save } = await setUp(db())
    const entry = await make({ name: 'Hello', code: 'A1' })
    await save(entry.id, { code: 'B2', blurb: 'Un' }, 'fr')
    expect((await read(entry.id)).values).toMatchObject({ code: 'B2' })
    expect((await read(entry.id, 'de')).values).toMatchObject({ code: 'B2' })
    expect((await read(entry.id)).values.blurb).toBeUndefined()
  })

  test("is refused for a code that is not the place's, and for any other code when languages are off", async () => {
    const { owner, make, read, retype, save } = await setUp(db())
    const entry = await make({ name: 'Hello' })
    const refused = async (path: string, method = 'GET', body?: unknown) => {
      const answer = await owner.ask(method, path, body)
      return [answer.status, answer.codes]
    }
    const bad = [400, ['invalid_value language']]
    const { id } = entry
    const { marker } = entry
    await save(id, { blurb: 'Un' }, 'fr')
    const versions = (await owner.ask('GET', `/entries/${id}/history?language=fr`)).json.items
    for (const code of ['it', 'FR', 'french']) {
      expect(await refused(`/entries/${id}?language=${code}`)).toEqual(bad)
      expect(await refused(`/entries/${id}?language=${code}`, 'PATCH', { marker, values: {} })).toEqual(bad)
      expect(await refused(`/entries/${id}/open?language=${code}`, 'POST')).toEqual(bad)
      expect(await refused(`/entries/${id}/history?language=${code}`)).toEqual(bad)
      expect(await refused(`/entries/${id}/history/${versions[0].id}?language=${code}`)).toEqual(bad)
      expect(
        await refused(`/entries/${id}/history/${versions[0].id}/restore?language=${code}`, 'POST', { marker }),
      ).toEqual(bad)
    }

    // With languages off only the first language is there.
    expect((await retype({ languages: false })).status).toBe(200)
    expect(await refused(`/entries/${id}?language=fr`)).toEqual(bad)
    expect(await refused(`/entries/${id}/history?language=fr`)).toEqual(bad)
    const first = await owner.ask('GET', `/entries/${id}?language=en`)
    expect(first.status).toBe(200)
    expect(first.json).not.toHaveProperty('language')
    expect(await read(id)).not.toHaveProperty('language')
    // Turned on again, nothing was lost.
    await retype({ languages: true })
    expect((await read(id, 'fr')).values.blurb).toBe('Un')
  })

  test('may lose its title in another language, which then uses the first, but not in the first', async () => {
    const { owner, make, read, save } = await setUp(db())
    const entry = await make({ name: 'Hello' })
    await save(entry.id, { name: 'Bonjour' }, 'fr')
    for (const empty of [null, '']) {
      await save(entry.id, { name: 'Bonjour' }, 'fr')
      expect((await save(entry.id, { name: empty }, 'fr')).title).toBe('Hello')
      expect(await read(entry.id, 'fr')).toMatchObject({ title: 'Hello' })
      const { marker } = await read(entry.id)
      const refused = await owner.ask('PATCH', `/entries/${entry.id}`, { marker, values: { name: empty } })
      expect([refused.status, refused.codes]).toEqual([400, ['required values.name']])
    }
    expect((await read(entry.id)).title).toBe('Hello')
  })

  test('is saved only in the first language when it is made', async () => {
    const { owner, type, read } = await setUp(db())
    const made = await owner.ask('POST', '/entries?language=fr', { type: type.id, values: { name: 'Hello' } })
    // The query is not part of this address, so it is either ignored or refused, but never written as French.
    if (made.status === 201) expect(await read(made.json.id)).toMatchObject({ title: 'Hello' })
    else expect(made.status).toBe(400)
  })

  test('follows the key of the title in the first language only', async () => {
    const { make, read, save } = await setUp(db())
    const entry = await make({ name: 'Hello' })
    expect(entry.key).toBe('hello')
    // Still in the first session of writing, where the key would follow a title.
    expect((await save(entry.id, { name: 'Bonjour' }, 'fr')).key).toBe('hello')
    expect((await read(entry.id)).key).toBe('hello')
    expect((await save(entry.id, { name: 'Hello there' })).key).toBe('hello-there')
    expect((await save(entry.id, { name: 'Salut' }, 'fr')).key).toBe('hello-there')
  })

  test('has a marker for what is shared and one for each language', async () => {
    const { owner, make, read, save } = await setUp(db())
    const entry = await make({ name: 'Hello', code: 'A1', blurb: 'One' })
    const own = async (language?: string) => (await read(entry.id, language)).marker
    const send = (language: string, marker: string, values: object) =>
      owner.ask('PATCH', `/entries/${entry.id}?language=${language}`, { marker, values })

    // In a language nothing was written in yet, its own part is 0.
    const [shared, mine] = (await own('fr')).split('-')
    expect(mine).toBe('0')
    expect((await own()).split('-')[0]).toBe(shared)

    const stale = await own('fr')
    await save(entry.id, { name: 'Bonjour' }, 'fr')
    expect(await own('fr')).not.toBe(stale)

    // Someone saves the varying text of the first language: French does not mind.
    const quiet = await own('fr')
    await save(entry.id, { blurb: 'Two' })
    expect(await own('fr')).toBe(quiet)
    expect((await send('fr', quiet, { blurb: 'Deux' })).status).toBe(200)

    // Someone changes a shared value: French has to look again.
    const seen = await own('fr')
    await save(entry.id, { code: 'B2' })
    expect(await own('fr')).not.toBe(seen)
    const refused = await send('fr', seen, { blurb: 'Trois' })
    expect([refused.status, refused.codes.length]).toEqual([409, 1])
    expect((await read(entry.id, 'fr')).values.blurb).toBe('Deux')
    expect((await send('fr', await own('fr'), { blurb: 'Trois' })).status).toBe(200)

    // Saving a shared value in French makes the first language look again.
    const first = await own()
    await save(entry.id, { code: 'C3' }, 'fr')
    expect((await send('en', first, { blurb: 'x' })).status).toBe(409)
    // Saving French's own words does not.
    const second = await own()
    await save(entry.id, { blurb: 'Quatre' }, 'fr')
    expect(await own()).toBe(second)
  })
})

onBothEngines('the Languages switch of a type', db => {
  test('leaves every entry as it was when it is turned on and off again', async () => {
    const world = await setUp(db())
    const { owner } = world
    const card = await makeType(owner, {
      name: 'Card',
      plural: 'Cards',
      fields: [
        { name: 'Name', kind: 'text', title: true },
        { name: 'Code', kind: 'text' },
        { name: 'Blurb', kind: 'long_text' },
        { name: 'Body', kind: 'rich_text' },
        { name: 'Friend', kind: 'link' },
        { name: 'Mood', kind: 'choice', options: [{ name: 'Calm' }, { name: 'Wild' }] },
        { name: 'Photos', kind: 'file', many: true },
      ],
    })
    expect(card.languages).toBe(false)
    const calm = card.fields.find(each => each.key === 'mood')!.options![0]!.id
    const get = async (id: string, language?: string) =>
      owner.ask('GET', `/entries/${id}${language ? `?language=${language}` : ''}`)
    const list = async () => (await owner.ask('GET', `/entries?type=${card.id}`)).json
    const add = async (values: object) => {
      const answer = await owner.ask('POST', '/entries', { type: card.id, values })
      expect(answer.status).toBe(201)
      return answer.json
    }
    const [a, b] = [await upload(world, owner, 'a.txt', 'a'), await upload(world, owner, 'b.txt', 'b')]
    const friend = await add({ name: 'Friend' })
    const one = await add({
      name: 'Hello',
      code: 'A1',
      blurb: 'One',
      body: `Plain [t](entry:${friend.id}) ![a](file:${a.id})`,
      friend: friend.id,
      mood: calm,
      photos: [b.id],
    })
    const two = await add({ name: 'Only a name' })
    const ids = [one.id, two.id, friend.id]
    const snapshot = async () => ({
      entries: await Promise.all(ids.map(async id => (await get(id)).json)),
      list: await list(),
    })
    const before = await snapshot()
    expect(before.entries[0].values).toMatchObject({ code: 'A1', blurb: 'One', mood: calm })

    const switchTo = async (languages: boolean) => {
      const now = (await owner.ask('GET', `/types/${card.id}`)).json as EntryType
      const answer = await owner.ask('PATCH', `/types/${card.id}`, { marker: now.marker, languages })
      expect(answer.status, String(answer.codes)).toBe(200)
    }
    // French is refused while the switch is off.
    expect((await get(one.id, 'fr')).codes).toEqual(['invalid_value language'])
    // The switch alone changes nothing, not even a marker or a time.
    await switchTo(true)
    await switchTo(false)
    expect(await snapshot()).toEqual(before)

    await switchTo(true)
    const english = (await get(one.id)).json
    expect(english).toMatchObject({ title: 'Hello', language: 'en' })
    const french = (await get(one.id, 'fr')).json
    const saved = await owner.ask('PATCH', `/entries/${one.id}?language=fr`, {
      marker: french.marker,
      values: {
        name: 'Bonjour',
        blurb: 'Un',
        body: `Simple [t](entry:${friend.id}) ![b](file:${b.id})`,
      },
    })
    expect(saved.status, String(saved.codes)).toBe(200)
    const second = (await get(two.id, 'fr')).json
    expect(
      (await owner.ask('PATCH', `/entries/${two.id}?language=fr`, { marker: second.marker, values: { name: 'Seul' } }))
        .status,
    ).toBe(200)

    await switchTo(false)
    expect((await get(one.id, 'fr')).codes).toEqual(['invalid_value language'])
    const after = await snapshot()
    // A French save is a save, so it moves the time changed. The marker is the first language's, so it stays.
    const plain = (value: unknown) =>
      JSON.parse(JSON.stringify(value, (key, each) => (key === 'changed' ? undefined : each)))
    expect(plain(after)).toEqual(plain(before))

    await switchTo(true)
    expect((await get(one.id, 'fr')).json).toMatchObject({
      title: 'Bonjour',
      values: { blurb: 'Un', code: 'A1', mood: calm },
    })
    expect((await get(one.id, 'fr')).json.values.body).toContain('Simple')
    expect((await get(two.id, 'fr')).json.title).toBe('Seul')
    expect((await get(one.id)).json).toMatchObject({ title: 'Hello', values: { blurb: 'One' } })
    expect((await asked(owner, one.id, 'fr')).status).toBe(200)
  })
})
