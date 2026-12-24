// The settings of the whole place: its name, color, time zone, and how many versions are kept.

import { expect, test } from 'vitest'
import { trimHistory } from '../../src/server/actions/history.ts'
import { newId } from '../../src/server/data/ids.ts'
import { startingAccess } from '../../src/shared/access.ts'
import { versionsKept } from '../../src/shared/brand.ts'
import { type Browser, openBrowser, setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { edit, history, longAgo, make, setUp } from './history-tools.ts'

const settings = async (who: Browser) => (await who.ask('GET', '/brand')).json
const change = (who: Browser, more: object) => who.ask('PATCH', '/brand', more)
const manager = { ...startingAccess.viewer, permissions: ['settings' as const] }

onBothEngines('the settings of the place', db => {
  test('are read by those who may, with what is there at the start', async () => {
    const { owner, add } = await setUpInstall(db())
    expect(await settings(owner)).toEqual({
      ...{ name: 'Harbour', timeZone: 'Europe/Paris', color: null, logo: null },
      versions: versionsKept.usual,
      marker: 1,
    })
    const pia = await add('Pia', manager)
    expect(await settings(pia)).toEqual(await settings(owner))
  })

  test('change one at a time, and leaving one out keeps it', async () => {
    const { owner } = await setUpInstall(db())
    const one = async (input: object, expected: object) => {
      const { marker } = await settings(owner)
      const answer = await change(owner, { marker, ...input })
      expect([input, answer.status, answer.codes]).toEqual([input, 200, []])
      expect(answer.json).toMatchObject({ ...expected, marker: marker + 1 })
      expect(await settings(owner)).toEqual(answer.json)
    }
    await one({ name: '  Dock  ' }, { name: 'Dock', timeZone: 'Europe/Paris', color: null, versions: 50 })
    await one({ timeZone: 'Asia/Tokyo' }, { name: 'Dock', timeZone: 'Asia/Tokyo' })
    await one({ color: '#1F7C95' }, { color: '#1f7c95', name: 'Dock', timeZone: 'Asia/Tokyo' })
    await one({ versions: 120 }, { versions: 120, color: '#1f7c95', name: 'Dock' })
    await one({ name: 'Pier' }, { name: 'Pier', versions: 120, color: '#1f7c95', timeZone: 'Asia/Tokyo' })
    // Nothing means to keep it, and null means the app's own.
    await one({ color: null }, { color: null, name: 'Pier', versions: 120 })
    await one({}, { color: null, name: 'Pier', versions: 120 })
    await one({ color: '#000000', versions: 10, name: 'A', timeZone: 'UTC' }, { versions: 10, name: 'A' })
  })

  test('refuse wrong values, and unknown names, and change nothing', async () => {
    const { owner } = await setUpInstall(db())
    const before = await settings(owner)
    const wrong: [string, object][] = [
      ['a name that is empty', { name: '   ' }],
      ['a name that is too long', { name: 'x'.repeat(101) }],
      ['a name that is not text', { name: 5 }],
      ['a time zone that does not exist', { timeZone: 'Mars/Base' }],
      ['an empty time zone', { timeZone: '' }],
      ['a color without a hash', { color: '1f7c95' }],
      ['a short color', { color: '#fff' }],
      ['a color with a word', { color: 'red' }],
      ['a color that is too long', { color: '#1f7c95ff' }],
      ['a color with letters beyond f', { color: '#1f7c9g' }],
      ['a color with a space', { color: '#1f7c95 ' }],
      ['an empty color', { color: '' }],
      ['few versions', { versions: versionsKept.least - 1 }],
      ['many versions', { versions: versionsKept.most + 1 }],
      ['versions with a fraction', { versions: 50.5 }],
      ['versions as text', { versions: '50' }],
      ['versions that are nothing', { versions: null }],
      ['a name that nobody knows', { logo: 'x' }],
      ['a name that is misspelled', { colour: '#1f7c95' }],
      ['a marker', { marker: 'x' }],
    ]
    for (const [what, input] of wrong) {
      const answer = await change(owner, { marker: 1, name: 'Fine', ...input })
      expect([what, answer.status]).toEqual([what, 400])
      expect(await settings(owner), what).toEqual(before)
    }
    expect((await owner.ask('PATCH', '/brand', { name: 'No marker' })).status).toBe(400)
    expect((await owner.ask('PATCH', '/brand', { marker: 1, name: 'x', extra: 1 })).status).toBe(400)
    expect(await settings(owner)).toEqual(before)
    // The least and the most are fine.
    for (const versions of [versionsKept.least, versionsKept.most])
      expect((await change(owner, { marker: (await settings(owner)).marker, versions })).status).toBe(200)
  })

  test('are not changed by someone who has an old marker, who is told to look again', async () => {
    const { owner, add } = await setUpInstall(db())
    const pia = await add('Pia', manager)
    const { marker } = await settings(owner)
    expect((await change(owner, { marker, name: 'First' })).status).toBe(200)
    const late = await change(pia, { marker, name: 'Second', versions: 20 })
    expect([late.status, late.codes]).toEqual([409, ['changed']])
    expect(await settings(pia)).toMatchObject({ name: 'First', versions: 50, marker: marker + 1 })
    // A marker from the future is no better.
    expect((await change(pia, { marker: marker + 5, name: 'Third' })).codes).toEqual(['changed'])
    expect((await change(pia, { marker: marker + 1, name: 'Third' })).status).toBe(200)
  })

  test('let only one of two who change them at once win', async () => {
    const { owner, add } = await setUpInstall(db())
    const pia = await add('Pia', manager)
    const answers = await Promise.all([
      change(owner, { marker: 1, name: 'Sam' }),
      change(pia, { marker: 1, name: 'Pia' }),
      change(owner, { marker: 1, versions: 77 }),
    ])
    expect(answers.map(each => each.status).sort()).toEqual([200, 409, 409])
    expect((await settings(owner)).marker).toBe(2)
  })

  test('show the name and look to everyone, signed in or not', async () => {
    const { owner, app } = await setUpInstall(db())
    const stranger = openBrowser(app)
    expect((await stranger.ask('GET', '/session')).json).toMatchObject({
      ...{ state: 'signed_out', place: 'Harbour' },
      look: { color: null, logo: null },
    })
    await change(owner, { marker: 1, name: 'Dock', color: '#AABBCC', timeZone: 'America/New_York' })
    const out = (await stranger.ask('GET', '/session')).json
    expect(out).toMatchObject({ state: 'signed_out', place: 'Dock', look: { color: '#aabbcc', logo: null } })
    // Nothing else about the place is told to strangers.
    expect(JSON.stringify(out)).not.toMatch(/New_York|versions|marker/)
    expect((await owner.ask('GET', '/session')).json).toMatchObject({
      ...{ state: 'signed_in', place: 'Dock', timeZone: 'America/New_York' },
      look: { color: '#aabbcc', logo: null },
    })
  })

  test('are written down, with only what changed', async () => {
    const { owner, db: _ } = { ...(await setUpInstall(db())), db: db() }
    const actions = async () =>
      (
        await db()
          .selectFrom('activity')
          .select(['action', 'details'])
          .where('action', '=', 'settings_changed')
          .execute()
      ).map(each => (typeof each.details === 'string' ? JSON.parse(each.details) : each.details))
    await change(owner, { marker: 1, name: 'Dock', versions: 50, color: null })
    expect(await actions()).toEqual([{ changed: ['name'] }])
    await change(owner, { marker: 2, color: '#112233', timeZone: 'UTC' })
    expect(await actions()).toEqual([{ changed: ['name'] }, { changed: ['timeZone', 'color'] }])
    // A refused one leaves nothing.
    await change(owner, { marker: 1, name: 'x' })
    expect(await actions()).toHaveLength(2)
  })

  test('can not be changed by anyone without the permission, who also can not read them', async () => {
    const { owner, add } = await setUpInstall(db())
    const plain = await add('Max', { ...startingAccess.admin, permissions: ['types', 'purge', 'people'] })
    for (const who of [plain, await add('Vi')]) {
      expect((await who.ask('GET', '/brand')).codes).toEqual(['not_allowed'])
      expect((await change(who, { marker: 1, name: 'Mine' })).codes).toEqual(['not_allowed'])
    }
    expect(await settings(owner)).toMatchObject({ name: 'Harbour', marker: 1 })
    // Everyone still sees the name.
    expect((await plain.ask('GET', '/session')).json.place).toBe('Harbour')
  })

  test('do not change moments that were stored when the time zone changes', async () => {
    const world = await setUp(db())
    const { sam, ed, goats } = world
    const entry = await make(ed, goats, { name: 'Moment', born: '2026-12-01', seen: '2026-12-01T10:30:00Z' })
    const note = (await ed.ask('POST', `/entries/${entry.id}/log`, { text: 'Hi' })).json
    const stored = async () => ({
      entries: await db().selectFrom('entries').selectAll().execute(),
      log: await db().selectFrom('log').selectAll().execute(),
      activity: await db()
        .selectFrom('activity')
        .select(['id', 'at'])
        .where('action', '!=', 'settings_changed')
        .orderBy('id')
        .execute(),
      revisions: await db().selectFrom('revisions').select(['id', 'started_at', 'ended_at']).execute(),
    })
    const before = JSON.stringify(await stored())
    const shown = (await ed.ask('GET', `/entries/${entry.id}`)).json
    const { marker } = await settings(sam)
    expect((await change(sam, { marker, timeZone: 'Pacific/Auckland' })).status).toBe(200)
    expect(JSON.stringify(await stored())).toBe(before)
    const after = (await ed.ask('GET', `/entries/${entry.id}`)).json
    expect(after.values).toEqual(shown.values)
    expect(after.created).toEqual(shown.created)
    expect(after.changed).toEqual(shown.changed)
    expect((await ed.ask('GET', `/entries/${entry.id}/log`)).json.items[0].at).toBe(note.at)
  })
})

onBothEngines('the versions that are kept', db => {
  const kinds = async (entry: { id: string }) => {
    const rows = await db().selectFrom('revisions').select('kind').where('entry_id', '=', entry.id).execute()
    return { all: rows.length, aside: rows.filter(each => each.kind === 'aside').length }
  }
  const asides = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ id: newId(), values: { nick: `mine ${i}` } }))
  const trim = () => trimHistory.run(db(), undefined)
  const keep = async (world: Awaited<ReturnType<typeof setUp>>, versions: number) =>
    expect((await change(world.sam, { marker: (await settings(world.sam)).marker, versions })).status).toBe(200)

  test('are as many as were chosen, and what was put aside is counted apart', async () => {
    const world = await setUp(db())
    const { sam, ed, jo, goats } = world
    await keep(world, 10)
    const entry = await make(ed, goats, { nick: '0' })
    for (let i = 1; i <= 14; i++) await edit(i % 2 ? jo : ed, entry, { nick: String(i) })
    await edit(ed, entry, {}, { asides: asides(12) })
    expect(await kinds(entry)).toEqual({ all: 27, aside: 12 })
    await trim()
    expect(await kinds(entry)).toEqual({ all: 20, aside: 10 })
    expect(await history(sam, entry)).toMatchObject({ most: 10 })
    // Once more changes nothing.
    await trim()
    expect(await kinds(entry)).toEqual({ all: 20, aside: 10 })
  })

  test('are more from then on when the number is raised, and the ones that went do not come back', async () => {
    const world = await setUp(db())
    const { sam, ed, jo, goats } = world
    await keep(world, 10)
    const entry = await make(ed, goats, { nick: '0' })
    for (let i = 1; i <= 14; i++) await edit(i % 2 ? jo : ed, entry, { nick: String(i) })
    await trim()
    expect((await kinds(entry)).all).toBe(10)
    await keep(world, 30)
    expect(await history(sam, entry)).toMatchObject({ most: 30 })
    await trim()
    expect((await kinds(entry)).all).toBe(10)
    for (let i = 15; i <= 26; i++) await edit(i % 2 ? jo : ed, entry, { nick: String(i) })
    await trim()
    expect((await kinds(entry)).all).toBe(22)
    // Lowering it again takes the oldest at the next hour.
    await keep(world, 12)
    await trim()
    expect((await kinds(entry)).all).toBe(12)
    expect((await history(sam, entry)).items).toHaveLength(12)
  })

  test('are not cut short by an old entry that had its time before', async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    await keep(world, 10)
    const entry = await make(ed, goats, { nick: '0' })
    for (let i = 1; i <= 11; i++) {
      await longAgo(db(), entry.id)
      await edit(ed, entry, { nick: String(i) })
    }
    await trim()
    expect((await kinds(entry)).all).toBe(10)
  })
})
