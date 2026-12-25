// The places things are sent, and the usual ones of each type.

import { expect, test } from 'vitest'
import { setUpInstall } from './browser.ts'
import { changeChannel, changeType, channelsOf, makeChannel, setUp, typeOf } from './channels-tools.ts'
import { onBothEngines } from './engines.ts'
import { makeType } from './history-tools.ts'

const admin = (permissions: string[]) => ({ role: 'admin', usual: 'view', types: {}, permissions })

const settingsChanges = async (who: {
  ask: (m: string, p: string) => Promise<{ json: { items: { action: string; changed: string[] }[] } }>
}) =>
  (await who.ask('GET', '/activity?limit=100')).json.items
    .filter(each => each.action === 'settings_changed')
    .map(each => each.changed)

onBothEngines('channels', db => {
  test('are added with a name, for every language, and formatted text', async () => {
    const { owner } = await setUpInstall(db())
    expect(await channelsOf(owner)).toEqual([])
    const blog = await makeChannel(owner, { name: 'Blog' })
    expect(blog).toMatchObject({ name: 'Blog', languages: [], formatted: true, removed: false, marker: 1 })
    expect(await channelsOf(owner)).toEqual([blog])
  })

  test('can be limited to languages and made plain', async () => {
    const { owner } = await setUpInstall(db())
    await owner.ask('PUT', '/languages', { languages: ['en', 'fr'], language: 'en' })
    const made = await makeChannel(owner, {
      name: 'Newsletter',
      languages: ['fr', 'fr'],
      formatted: false,
    })
    expect(made).toMatchObject({ name: 'Newsletter', languages: ['fr'], formatted: false })
    const changed = await changeChannel(owner, made.id, { name: 'Letter', languages: [], formatted: true })
    expect(changed.status).toBe(200)
    expect(changed.json).toMatchObject({ name: 'Letter', languages: [], formatted: true, marker: 2 })
  })

  test('are listed in the order they were added', async () => {
    const { owner } = await setUpInstall(db())
    const names = ['Zed', 'Alpha', 'Mid']
    for (const name of names) await makeChannel(owner, { name })
    expect((await channelsOf(owner)).map(each => each.name)).toEqual(names)
  })

  test('stay listed when removed, and come back with everything', async () => {
    const { owner } = await setUpInstall(db())
    await owner.ask('PUT', '/languages', { languages: ['en', 'fr'], language: 'en' })
    const made = await makeChannel(owner, { name: 'Blog', languages: ['fr'] })
    const gone = await changeChannel(owner, made.id, { removed: true })
    expect(gone.json).toMatchObject({ removed: true, name: 'Blog' })
    expect((await channelsOf(owner)).map(each => [each.name, each.removed])).toEqual([['Blog', true]])
    const back = await changeChannel(owner, made.id, { removed: false })
    expect(back.json).toMatchObject({ removed: false, languages: ['fr'], name: 'Blog' })
  })

  test('refuse a name that another has, ignoring capitals and accents', async () => {
    const { owner } = await setUpInstall(db())
    const café = await makeChannel(owner, { name: 'Café' })
    for (const name of ['cafe', 'CAFÉ', 'Cafe'])
      expect((await owner.ask('POST', '/channels', { name })).codes).toEqual(['already_exists name'])
    const other = await makeChannel(owner, { name: 'Other' })
    expect((await changeChannel(owner, other.id, { name: 'CAFE' })).codes).toEqual(['already_exists name'])
    expect((await changeChannel(owner, café.id, { name: 'cafe' })).status).toBe(200)
    // A removed one still has its name.
    await changeChannel(owner, other.id, { removed: true })
    expect((await owner.ask('POST', '/channels', { name: 'other' })).codes).toEqual(['already_exists name'])
  })

  test('refuse a language that the place does not have', async () => {
    const { owner } = await setUpInstall(db())
    expect((await owner.ask('POST', '/channels', { name: 'A', languages: ['fr'] })).codes).toEqual([
      'invalid_value languages',
    ])
    const made = await makeChannel(owner, { name: 'B' })
    expect((await changeChannel(owner, made.id, { languages: ['de'] })).codes).toEqual(['invalid_value languages'])
    expect((await owner.ask('POST', '/channels', { name: 'C', translations: { fr: { name: 'x' } } })).status).toBe(400)
  })

  test('refuse a stale marker, unknown names and a channel that is not there', async () => {
    const { owner } = await setUpInstall(db())
    const made = await makeChannel(owner, { name: 'Blog' })
    expect((await changeChannel(owner, made.id, { name: 'Blog 2' })).status).toBe(200)
    const stale = await owner.ask('PATCH', `/channels/${made.id}`, { marker: made.marker, name: 'Blog 3' })
    expect([stale.status, stale.codes]).toEqual([409, ['changed']])
    expect((await owner.ask('PATCH', `/channels/${made.id}`, { marker: 2, colour: 'red' })).status).toBe(400)
    expect((await owner.ask('POST', '/channels', { name: 'X', icon: 'star' })).status).toBe(400)
    expect((await owner.ask('PATCH', '/channels/nothing', { marker: 1, name: 'X' })).status).toBe(404)
    expect((await channelsOf(owner))[0]!.name).toBe('Blog 2')
  })

  test('are changed only by those who may change types, and are seen by everyone', async () => {
    const { owner, add } = await setUpInstall(db())
    const made = await makeChannel(owner, { name: 'Blog' })
    const viewer = await add('Vi')
    const plain = await add('Ed', admin([]))
    const maker = await add('Kim', admin(['types']))
    for (const who of [viewer, plain]) {
      expect((await who.ask('POST', '/channels', { name: 'X' })).codes).toEqual(['not_allowed'])
      expect((await who.ask('PATCH', `/channels/${made.id}`, { marker: 1, name: 'X' })).codes).toEqual(['not_allowed'])
      expect(await channelsOf(who)).toEqual([made])
    }
    expect((await maker.ask('POST', '/channels', { name: 'Fine' })).status).toBe(201)
    expect(await channelsOf(viewer)).toHaveLength(2)
  })

  test('are limited in number', async () => {
    const { owner } = await setUpInstall(db())
    for (let i = 0; i < 50; i++) await makeChannel(owner, { name: `C${i}` })
    expect((await owner.ask('POST', '/channels', { name: 'One more' })).codes).toEqual(['invalid_value'])
  })

  test('are written into the activity with the other settings', async () => {
    const { owner } = await setUpInstall(db())
    expect(await settingsChanges(owner)).toEqual([])
    const made = await makeChannel(owner, { name: 'Blog' })
    await changeChannel(owner, made.id, { removed: true })
    expect(await settingsChanges(owner)).toEqual([['channels'], ['channels']])
    await changeChannel(owner, made.id, { name: 'Zed' })
    await owner.ask('POST', '/channels', { name: 'Zed' })
    expect(await settingsChanges(owner)).toHaveLength(3)
  })
})

onBothEngines('the channels of a type', db => {
  test('are saved and read back in order, and a new type has them since nothing', async () => {
    const { type, blog, social, owner } = await setUp(db())
    expect(type).toMatchObject({
      sending: true,
      channels: [
        { id: blog.id, since: null },
        { id: social.id, since: null },
      ],
    })
    expect((await typeOf(owner, type.id)).channels.map(each => each.id)).toEqual([blog.id, social.id])
    const swapped = await changeType(owner, type.id, { channels: [{ id: social.id }, { id: blog.id }] })
    expect(swapped.json.channels.map((each: { id: string }) => each.id)).toEqual([social.id, blog.id])
  })

  test('start without sending or channels', async () => {
    const { owner } = await setUpInstall(db())
    const plain = await makeType(owner, {
      name: 'Plain',
      plural: 'Plains',
      fields: [{ name: 'N', kind: 'text', title: true }],
    })
    expect(plain).toMatchObject({ sending: false, channels: [] })
    const sending = await changeType(owner, plain.id, { sending: true })
    expect(sending.json).toMatchObject({ sending: true, channels: [] })
    expect((await changeType(owner, plain.id, { sending: false })).json.sending).toBe(false)
  })

  test('give a channel added later the time it was added, unless since is null', async () => {
    const { type, blog, social, owner } = await setUp(db())
    const extra = await makeChannel(owner, { name: 'Print' })
    const extra2 = await makeChannel(owner, { name: 'Radio' })
    const before = Date.now()
    const added = await changeType(owner, type.id, {
      channels: [{ id: blog.id }, { id: social.id }, { id: extra.id }, { id: extra2.id, since: null }],
    })
    expect(added.status).toBe(200)
    const [a, b, c, d] = added.json.channels
    expect([a.since, b.since]).toEqual([null, null])
    expect(Date.parse(c.since)).toBeGreaterThanOrEqual(before - 1000)
    expect(Date.parse(c.since)).toBeLessThanOrEqual(Date.now() + 1000)
    expect(d).toEqual({ id: extra2.id, since: null })
  })

  test('keep the time a channel was added when it stays', async () => {
    const { type, blog, social, owner } = await setUp(db())
    const extra = await makeChannel(owner, { name: 'Print' })
    const all = [{ id: blog.id }, { id: social.id }, { id: extra.id }]
    const first = (await changeType(owner, type.id, { channels: all })).json.channels[2].since
    await new Promise(done => setTimeout(done, 20))
    const again = await changeType(owner, type.id, { channels: all })
    expect(again.json.channels[2].since).toBe(first)
    // Leaving channels out of the change keeps them as they were.
    const name = await changeType(owner, type.id, { name: 'Posts 2' })
    expect(name.json.channels).toEqual(again.json.channels)
    // Giving it since null makes it count for every entry.
    const given = await changeType(owner, type.id, { channels: [...all.slice(0, 2), { id: extra.id, since: null }] })
    expect(given.json.channels[2].since).toBeNull()
  })

  test('refuse a channel that is not there, or is there twice', async () => {
    const { type, blog, owner } = await setUp(db())
    const ask = async (channels: object[]) => (await changeType(owner, type.id, { channels })).codes
    expect(await ask([{ id: 'nothing' }])).toEqual(['invalid_value channels.0'])
    expect(await ask([{ id: blog.id }, { id: blog.id }])).toEqual(['already_exists channels.1'])
    const made = await owner.ask('POST', '/types', {
      ...{ name: 'N', plural: 'Ns', icon: 'star', color: 'blue', private: false, sending: true },
      channels: [{ id: 'nothing' }],
      fields: [{ name: 'N', kind: 'text', title: true }],
    })
    expect(made.codes).toEqual(['invalid_value channels.0'])
    expect((await typeOf(owner, type.id)).channels).toHaveLength(2)
  })

  test('refuse adding a removed channel, but let one that the type had stay', async () => {
    const { type, blog, social, owner } = await setUp(db())
    const old = await makeChannel(owner, { name: 'Old' })
    await changeChannel(owner, old.id, { removed: true })
    expect((await changeType(owner, type.id, { channels: [{ id: old.id }] })).codes).toEqual([
      'invalid_value channels.0',
    ])
    await changeChannel(owner, social.id, { removed: true })
    const kept = await changeType(owner, type.id, { channels: [{ id: blog.id }, { id: social.id }], name: 'Posts 2' })
    expect(kept.status).toBe(200)
    expect(kept.json.channels.map((each: { id: string }) => each.id)).toEqual([blog.id, social.id])
    const dropped = await changeType(owner, type.id, { channels: [{ id: blog.id }] })
    expect(dropped.json.channels).toHaveLength(1)
    expect((await changeType(owner, type.id, { channels: [{ id: social.id }] })).codes).toEqual([
      'invalid_value channels.0',
    ])
  })

  test('are changed only with the permission to change types', async () => {
    const { type, blog, add } = await setUp(db())
    const plain = await add('Ed', admin([]))
    expect(
      (await plain.ask('PATCH', `/types/${type.id}`, { marker: type.marker, channels: [{ id: blog.id }] })).codes,
    ).toEqual(['not_allowed'])
  })
})
