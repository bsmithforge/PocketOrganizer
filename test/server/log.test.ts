// Running notes and fields.

import { expect, test } from 'vitest'
import { refreshCopies } from '../../src/server/data/copies.ts'
import type { Database } from '../../src/server/data/database.ts'
import { newId } from '../../src/server/data/ids.ts'
import { writeInstall } from '../../src/server/data/install.ts'
import { startingAccess } from '../../src/shared/access.ts'
import type { Entry } from '../../src/shared/entries.ts'
import { localTime } from '../../src/shared/fields/date.ts'
import { type Log, type LogItem, mostInLog } from '../../src/shared/log.ts'
import { canRun, type EntryType, kinds, most } from '../../src/shared/types.ts'
import { type Browser, setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'

const { editor, viewer } = startingAccess
const name = { name: 'Name', kind: 'text', title: true }
const weight = { name: 'Weight', kind: 'number', unit: 'kg', running: true }

async function must<T>(asked: Promise<{ status: number; json: T; codes: string[] }>): Promise<T> {
  const { status, json, codes } = await asked
  if (status >= 300) throw new Error(`Refused: ${status} ${codes}`)
  return json
}
const makeType = (who: Browser, fields: object[], more: object = {}): Promise<EntryType> => {
  const goat = { name: 'Goat', plural: 'Goats', icon: 'star', color: 'green', private: false }
  return must(who.ask('POST', '/types', { ...goat, ...more, fields: [name, ...fields] }))
}
const changeType = (who: Browser, type: EntryType, change: (field: EntryType['fields'][number]) => object) =>
  must<EntryType>(who.ask('PATCH', `/types/${type.id}`, { marker: type.marker, fields: type.fields.map(change) }))
const add = (who: Browser, type: EntryType, values: object, more: object = {}): Promise<Entry> =>
  must(who.ask('POST', '/entries', { type: type.id, values, ...more }))
const look = (who: Browser, { id }: { id: string }): Promise<Entry> => must(who.ask('GET', `/entries/${id}`))
const edit = (who: Browser, { id, marker }: Entry, change: object) =>
  who.ask('PATCH', `/entries/${id}`, { marker, ...change })
const write = (who: Browser, { id }: { id: string }, item: object): Promise<LogItem> =>
  must(who.ask('POST', `/entries/${id}/log`, item))
const tryTo = async (who: Browser, { id }: { id: string }, item: object) =>
  (await who.ask('POST', `/entries/${id}/log`, item)).codes
const correct = (who: Browser, { id }: { id: string }, { id: item, marker }: LogItem, change: object) =>
  who.ask('PATCH', `/entries/${id}/log/${item}`, { marker, ...change })
const remove = (who: Browser, { id }: { id: string }, { id: item }: LogItem) =>
  who.ask('DELETE', `/entries/${id}/log/${item}`)
const putBack = (who: Browser, { id }: { id: string }, { id: item }: LogItem) =>
  who.ask('POST', `/entries/${id}/log/${item}/restore`)
const forGood = (who: Browser, { id }: { id: string }, { id: item }: LogItem) =>
  who.ask('POST', `/entries/${id}/log/${item}/delete-for-good`)
const logOf = (who: Browser, { id }: { id: string }, more = ''): Promise<Log> =>
  must(who.ask('GET', `/entries/${id}/log?${more}`))
/** The values or texts in a log, the newest first. */
const said = async (who: Browser, entry: { id: string }, more = '') =>
  (await logOf(who, entry, more)).items.map(each => each.value ?? (each.text || null))
const titles = async (who: Browser, type: EntryType, shape: object) =>
  (
    await must<{ items: Entry[] }>(
      who.ask('GET', `/entries?type=${type.id}&shape=${encodeURIComponent(JSON.stringify(shape))}`),
    )
  ).items.map(each => each.title)
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
/** Where the brand is, which is in Paris. Late in the evening it is already tomorrow there. */
const dayAgo = (days: number) => localTime(daysAgo(days), 'Europe/Paris').slice(0, 10)
const actions = async (db: Database) =>
  (await db.selectFrom('activity').select('action').where('action', 'like', '%').orderBy('id').execute())
    .map(each => each.action)
    .filter(each => /^(entry|log)_/.test(each))
/** Makes it look as if an entry was last changed some days ago. */
const age = (db: Database, { id }: { id: string }, days: number) =>
  db
    .updateTable('entries')
    .set({ changed_at: daysAgo(days) })
    .where('id', '=', id)
    .execute()

onBothEngines('the log', db => {
  test('a running field shows its newest value everywhere, and keeps all the others', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner, [weight])
    const juniper = await add(owner, type, { name: 'Juniper', weight: 12.4 })
    const basil = await add(owner, type, { name: 'Basil' })
    expect(basil.last).toEqual({})
    expect(juniper.last).toEqual({ weight: { at: expect.any(String), by: juniper.added.by, count: 1 } })

    // Something from before is added behind what is newer.
    await write(owner, juniper, { field: 'weight', value: 11.8, at: '2026-10-03' })
    expect((await look(owner, juniper)).values.weight).toBe(12.4)
    const worming = { field: 'weight', value: 13.1, text: ' after worming ' }
    const newest = await write(owner, juniper, worming)
    expect(newest).toEqual({
      id: expect.any(String),
      at: expect.stringMatching(/Z$/),
      field: 'weight',
      value: 13.1,
      text: 'after worming',
      links: [],
      added: { at: expect.any(String), by: juniper.added.by },
      earlier: [],
      marker: 1,
    })
    await write(owner, basil, { field: 'weight', value: 20 })

    const after = await look(owner, juniper)
    expect(after.values.weight).toBe(13.1)
    expect(after.last.weight).toEqual({ at: newest.at, by: newest.added.by, count: 3 })
    expect(after.marker).not.toBe(juniper.marker)
    expect(await said(owner, juniper)).toEqual([13.1, 12.4, 11.8])
    expect((await logOf(owner, juniper)).items[2]!.at).toBe('2026-10-03')
    const above = (value: number) => ({ conditions: [{ field: 'weight', is: 'above', value }] })
    expect(await titles(owner, type, above(13))).toEqual(['Basil', 'Juniper'])
    expect(await titles(owner, type, above(14))).toEqual(['Basil'])
    expect(await titles(owner, type, { sort: [{ field: 'weight' }] })).toEqual(['Juniper', 'Basil'])

    // It can also be empty from now on.
    await write(owner, juniper, { field: 'weight', value: null, text: 'Scales are broken' })
    expect((await look(owner, juniper)).values).toEqual({ name: 'Juniper' })
    expect((await look(owner, juniper)).last.weight!.count).toBe(4)
    expect(await titles(owner, type, { conditions: [{ field: 'weight', is: 'empty' }] })).toEqual(['Juniper'])
  })

  test('every kind can run, apart from long text', async () => {
    const { owner } = await setUpInstall(db())
    const harbour = await add(owner, await makeType(owner, [], { name: 'Place', plural: 'Places' }), {
      name: 'Harbour',
    })
    const options = [{ name: 'Easy' }, { name: 'Hard' }]
    const values: Partial<Record<(typeof kinds)[number], unknown[]>> = {
      text: ['one', '"two" ünd'],
      number: [0, 13.1],
      toggle: [true, false],
      date: ['2026-02-28', '2026-03-01'],
      date_time: ['2026-12-15T14:00:00+01:00', '2026-12-15T14:00:00Z'],
      choice: ['Easy', 'Hard'],
      choices: [['Easy'], ['Easy', 'Hard']],
      tags: [['loud'], ['new', 'Élan']],
      link: [[harbour.id], []],
      url: ['https://example.com', 'https://example.org'],
      email: ['al@example.com', 'jo@example.com'],
      phone: ['+33 1 23 45', '+44 20 1'],
    }
    const given = Object.keys(values) as (keyof typeof values)[]
    expect(given).toEqual(kinds.filter(each => canRun(each) && each !== 'file'))
    const fieldOf = (kind: string) => ({
      name: kind,
      kind,
      running: true,
      ...(kind.startsWith('choice') ? { options } : {}),
    })
    const type = await makeType(owner, given.map(fieldOf))
    const entry = await add(owner, type, { name: 'One' })
    for (const kind of given)
      for (const value of values[kind]!) {
        const item = await write(owner, entry, { field: kind, value })
        const now = (await look(owner, entry)).values[kind]
        expect([kind, item.value]).toEqual([kind, now])
        expect([kind, now === undefined]).toEqual([kind, Array.isArray(value) && !value.length])
      }
    for (const kind of given) expect((await logOf(owner, entry, `field=${kind}`)).items).toHaveLength(2)
    expect((await logOf(owner, entry, 'field=link')).linked).toEqual([expect.objectContaining({ title: 'Harbour' })])
    expect(await tryTo(owner, entry, { field: 'number', value: 'many' })).toEqual(['invalid_value value'])
    expect(await tryTo(owner, entry, { field: 'choice', value: 'Odd' })).toEqual(['invalid_value value'])
    expect(await tryTo(owner, entry, { field: 'link', value: [newId()] })).toEqual(['invalid_value value'])

    for (const field of [{ ...name, running: true }, fieldOf('long_text'), fieldOf('rich_text')]) {
      const { codes } = await owner.ask('POST', '/types', {
        ...{ name: 'Odd', plural: 'Odd', icon: 'star', color: 'green', private: false },
        fields: 'title' in field ? [field] : [name, field],
      })
      expect(codes).toEqual([`invalid_value fields.${'title' in field ? 0 : 1}.running`])
    }
    const extra = { name: 'Long', kind: 'long_text', running: true }
    const { codes } = await owner.ask('POST', '/entries', { type: type.id, values: { name: 'Two' }, extra: [extra] })
    expect(codes).toEqual(['invalid_value extra.0.running'])
  })

  test('only Add gives a running field a new value', async () => {
    const { owner } = await setUpInstall(db())
    const stage = { name: 'Stage', kind: 'choice', options: [{ name: 'New' }], running: true, default: 'New' }
    const type = await makeType(owner, [weight, stage, { name: 'Price', kind: 'number' }])
    const entry = await add(owner, type, { name: 'One' })
    // What it starts with is the first in the record.
    expect(await said(owner, entry, 'field=stage')).toEqual([type.fields[2]!.options![0]!.id])
    await write(owner, entry, { field: 'weight', value: 5 })
    const now = await look(owner, entry)
    expect((await edit(owner, now, { values: { weight: 6 } })).codes).toEqual(['is_running values.weight'])
    expect((await edit(owner, now, { values: { weight: null } })).codes).toEqual(['is_running values.weight'])
    // Sending the whole entry back is fine.
    expect((await edit(owner, now, { values: { ...now.values, price: 3 } })).status).toBe(200)
    expect(await said(owner, entry, 'field=weight')).toEqual([5])
    expect(await tryTo(owner, entry, { field: 'price', value: 4 })).toEqual(['invalid_value field'])
    expect(await tryTo(owner, entry, { field: 'weight' })).toEqual(['required value'])
    expect(await tryTo(owner, entry, { field: 'nothing', value: 1 })).toEqual(['unknown_name field'])
    expect(await tryTo(owner, entry, { value: 1, text: 'x' })).toEqual(['unknown_name value'])
    expect(await tryTo(owner, entry, { field: 'weight', value: 1, links: [] })).toEqual(['unknown_name links'])
    expect(await tryTo(owner, entry, { text: '  ' })).toEqual(['required text'])
  })

  test('links that keep every value are only added to as well', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner, [{ name: 'Home', kind: 'link', running: true }])
    const [barn, field] = [await add(owner, type, { name: 'Barn' }), await add(owner, type, { name: 'Field' })]
    const extra = [{ name: 'Friend', kind: 'link', running: true, value: [barn.id] }]
    const { id } = await add(owner, type, { name: 'Juniper', home: [barn.id] }, { extra })
    const entry = await look(owner, { id })
    const friend = { id: entry.extra[0]!.id }
    expect((await edit(owner, entry, { values: { home: [field.id] } })).codes).toEqual(['is_running values.home'])
    expect((await edit(owner, entry, { values: { home: null } })).codes).toEqual(['is_running values.home'])
    const changed = { extra: [{ ...friend, value: [field.id] }] }
    expect((await edit(owner, entry, changed)).codes).toEqual(['is_running extra.0.value'])
    const same = { values: { home: [barn.id] }, extra: [{ ...friend, value: [barn.id] }] }
    expect((await edit(owner, entry, same)).status).toBe(200)
    await write(owner, entry, { field: 'home', value: [field.id] })
    await write(owner, entry, { field: friend.id, value: [] })
    const now = await look(owner, entry)
    expect(now.values.home).toEqual([field.id])
    expect(now.extra[0]).not.toHaveProperty('value')
  })

  test('links in the text of a note count like those given with it', async () => {
    const { owner, add: invite } = await setUpInstall(db())
    const people = await makeType(owner, [], { name: 'Person', plural: 'People' })
    const secrets = await makeType(owner, [], { name: 'Secret', plural: 'Secrets', private: true })
    const [sam, kim, meeting] = await Promise.all(
      ['Sam', 'Kim', 'Meeting'].map(title => add(owner, people, { name: title })),
    )
    const secret = await add(owner, secrets, { name: 'Plan' })
    const jo = await invite('Jo', editor)
    const to = (...targets: { id: string }[]) => targets.map(each => `[x](entry:${each.id})`).join(' ')
    const stored = async () => (await logOf(owner, meeting!)).items[0]!

    // Without any given, the text decides. The other entries show the note in their log.
    const note = await write(owner, meeting!, { text: to(sam!, kim!) })
    expect(note.links).toEqual([sam!.id, kim!.id])
    expect(await said(owner, kim!)).toEqual([note.text])

    // An address in the text and a link given with it are one link, and the one that is only given stays.
    const both = await write(owner, meeting!, { text: to(sam!), links: [secret!.id, sam!.id] })
    expect(both.links).toEqual([secret!.id, sam!.id])
    const fixed = (await correct(owner, meeting!, both, { text: to(kim!) })).json as LogItem
    // What was only in the text goes, what was given stays, and what is new in the text comes.
    expect(fixed.links).toEqual([secret!.id, kim!.id])
    expect(await said(owner, sam!)).toEqual([note.text])

    // A correction that changes nothing leaves nothing behind, whichever way the links are written.
    const before = await stored()
    for (const change of [
      { text: before.text },
      { text: before.text, links: [kim!.id, secret!.id] },
      { links: [kim!.id, secret!.id, kim!.id] },
    ]) {
      const { json } = await correct(owner, meeting!, before, change)
      expect(json).toEqual(before)
    }
    const same = await write(owner, meeting!, { text: to(sam!, kim!, sam!), links: [kim!.id, sam!.id] })
    const again = await correct(owner, meeting!, same, { text: same.text, links: [sam!.id, kim!.id] })
    expect(again.json).toEqual(same)

    // Unknown, hidden and its own entry are only text. Nothing is refused.
    const unknown = `[x](entry:${newId()})`
    const odd = await write(jo, meeting!, { text: `${unknown} ${to(secret!, meeting!, sam!)}` })
    expect(odd.links).toEqual([sam!.id])
    expect(await said(owner, secret!)).not.toContain(odd.text)

    // Someone who cannot see it keeps what another person linked to, while the text still has it.
    const hidden = await write(owner, meeting!, { text: to(secret!, sam!) })
    const kept = await correct(jo, meeting!, hidden, { text: `${hidden.text} and more` })
    expect(kept.status).toBe(200)
    expect((await stored()).links).toEqual([secret!.id, sam!.id])
    const lost = await correct(jo, meeting!, kept.json as LogItem, { text: to(sam!) })
    expect(lost.status).toBe(200)
    expect((await stored()).links).toEqual([sam!.id])
    expect((await stored()).earlier[0]!.links).toEqual([secret!.id, sam!.id])

    // More in the text than a note may be given is not refused.
    const many = await Promise.all(
      Array.from({ length: mostInLog.links + 2 }, (_, i) => add(owner, people, { name: `N${i}` })),
    )
    expect((await correct(owner, meeting!, await stored(), { text: to(...many) })).status).toBe(200)
  })

  test('a remark beside a value never links', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner, [weight])
    const [one, two] = await Promise.all(['One', 'Two'].map(title => add(owner, type, { name: title })))
    const remark = `[x](entry:${two!.id})`
    const item = await write(owner, one!, { field: 'weight', value: 5, text: remark })
    expect(item.links).toEqual([])
    expect((await correct(owner, one!, item, { text: `${remark} again` })).json.links).toEqual([])
    expect((await logOf(owner, two!)).items).toEqual([])
  })

  test('a note links to so many and no more', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner, [])
    const entry = await add(owner, type, { name: 'One' })
    const links: string[] = []
    for (let i = 0; i <= mostInLog.links; i++) links.push((await add(owner, type, { name: `To ${i}` })).id)
    expect(await tryTo(owner, entry, { text: 'x', links })).toEqual(['invalid_value links'])
    expect((await write(owner, entry, { text: 'x', links: links.slice(1) })).links).toHaveLength(mostInLog.links)
  })

  test('nothing in it can be later than now', async () => {
    const { owner } = await setUpInstall(db())
    const entry = await add(owner, await makeType(owner, [weight]), { name: 'One' })
    const at = async (at: string) => (await write(owner, entry, { text: 'x', at })).at
    const isNow = (at: string) => Math.abs(Date.parse(at) - Date.now()) < 10_000
    expect(isNow((await write(owner, entry, { text: 'x' })).at)).toBe(true)
    // Someone's clock may be a little ahead, and their day may begin earlier.
    expect(isNow(await at(new Date(Date.now() + 60_000).toISOString()))).toBe(true)
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date())
    expect(isNow(await at(today))).toBe(true)
    expect(isNow(await at(new Date(Date.now() + 14 * 3_600_000).toISOString().slice(0, 10)))).toBe(true)
    expect(await at('2026-11-12')).toBe('2026-11-12')
    expect(await at('2026-11-12T10:00:00+02:00')).toBe('2026-11-12T08:00:00.000Z')
    for (const wrong of [dayAgo(-2), daysAgo(-1), '2026-02-31', '0026-01-01', '2026-11-12T10:00', 'yesterday'])
      expect([wrong, await tryTo(owner, entry, { text: 'x', at: wrong })]).toEqual([wrong, ['invalid_value at']])
    // A day without a time is in the middle of it, where the brand is.
    const early = await write(owner, entry, { text: 'early', at: '2026-11-20T10:00:00Z' })
    await write(owner, entry, { text: 'some time', at: '2026-11-20' })
    await write(owner, entry, { text: 'late', at: '2026-11-20T12:00:00Z' })
    expect(early.at).toBe('2026-11-20T10:00:00.000Z')
    expect((await said(owner, entry)).filter(each => each !== 'x')).toEqual(['late', 'some time', 'early'])
  })

  test('correcting something leaves a trace, and the newest value stays right', async () => {
    const { owner, add: invite } = await setUpInstall(db())
    const type = await makeType(owner, [weight])
    const jo = await invite('Jo', editor)
    const entry = await add(owner, type, { name: 'One' })
    const first = await write(owner, entry, { field: 'weight', value: 12, at: '2026-11-01' })
    const typo = await write(owner, entry, { field: 'weight', value: 131, at: '2026-12-01', text: 'on the scales' })
    const { json, status } = await correct(jo, entry, typo, { value: 13.1 })
    expect(status).toBe(200)
    expect(json).toMatchObject({ value: 13.1, at: '2026-12-01', text: 'on the scales', marker: 2, added: typo.added })
    const who = { at: expect.any(String), by: { id: jo.id, name: 'Jo' } }
    expect(json.earlier).toEqual([{ at: '2026-12-01', value: 131, text: 'on the scales', links: [], corrected: who }])
    expect((await look(owner, entry)).values.weight).toBe(13.1)
    // Someone who still has the old one on screen can't write over it unseen.
    expect((await correct(owner, entry, typo, { value: 14 })).codes).toEqual(['changed'])
    // Nothing to keep when nothing changed.
    expect((await correct(owner, entry, json, { value: 13.1, at: '2026-12-01' })).json.earlier).toHaveLength(1)
    expect((await correct(owner, entry, json, { text: '', at: dayAgo(-3) })).codes).toEqual(['invalid_value at'])

    // Another date can make another one the newest.
    const moved = (await correct(owner, entry, json, { at: '2026-10-01' })).json
    expect(moved.earlier.map((each: LogItem) => [each.at, each.value])).toEqual([
      ['2026-12-01', 13.1],
      ['2026-12-01', 131],
    ])
    expect((await look(owner, entry)).values.weight).toBe(12)
    expect(await said(owner, entry)).toEqual([12, 13.1])

    // Removing one leaves it there for editors, marked, until it is deleted for good.
    const { json: gone } = await remove(jo, entry, first)
    expect(gone.removed).toEqual(who)
    expect((await look(owner, entry)).values.weight).toBe(13.1)
    expect((await look(owner, entry)).last.weight!.count).toBe(1)
    expect((await logOf(owner, entry)).items.map(each => Boolean(each.removed))).toEqual([true, false])
    expect(await said(await invite('Al', viewer), entry)).toEqual([13.1])
    expect((await correct(owner, entry, gone, { value: 1 })).status).toBe(404)
    expect((await putBack(owner, entry, first)).json.removed).toBeUndefined()
    expect((await look(owner, entry)).values.weight).toBe(12)

    expect((await forGood(owner, entry, first)).codes).toEqual(['not_in_trash'])
    const { json: once } = await remove(owner, entry, first)
    // It was Sam who removed it, also when Jo does so too.
    expect((await remove(jo, entry, first)).json).toEqual(once)
    expect((await forGood(jo, entry, first)).codes).toEqual(['not_allowed'])
    expect((await forGood(owner, entry, first)).status).toBe(204)
    expect(await said(owner, entry)).toEqual([13.1])
    expect((await putBack(owner, entry, first)).status).toBe(404)
    // Removing all of them leaves nothing.
    await remove(owner, entry, moved)
    expect((await look(owner, entry)).values).toEqual({ name: 'One' })
    expect((await look(owner, entry)).last).toEqual({})
  })

  test('notes show up on what they link to, unless that would show something hidden', async () => {
    const { owner, add: invite } = await setUpInstall(db())
    const people = await makeType(owner, [], { name: 'Person', plural: 'People' })
    const secrets = await makeType(owner, [], { name: 'Secret', plural: 'Secrets', private: true })
    const sam = await add(owner, people, { name: 'Sam Lee' })
    const kim = await add(owner, people, { name: 'Kim' })
    const meeting = await add(owner, people, { name: 'Meeting' })
    const secret = await add(owner, secrets, { name: 'Plan' })
    const jo = await invite('Jo', editor)

    const links = [sam.id, kim.id, secret.id]
    const note = await write(owner, meeting, { text: 'Both were there', links, at: '2026-11-12' })
    expect(note.links).toEqual(links)
    const quiet = await write(owner, secret, { text: 'Sam knows', links: [sam.id], at: '2026-11-13' })
    await write(owner, sam, { text: 'Owes me a photo', at: '2026-11-14' })
    expect(await said(owner, sam)).toEqual(['Owes me a photo', 'Sam knows', 'Both were there'])
    expect((await look(owner, sam)).lastNote).toMatchObject({ at: '2026-11-14', count: 3 })
    expect((await logOf(owner, kim)).items).toEqual([
      { ...note, from: { id: meeting.id, type: people.id, title: 'Meeting', trashed: false } },
    ])
    expect(await said(owner, sam, 'notes=true')).toHaveLength(3)

    // Jo knows nothing of the secret, neither as where a note is from nor as what it links to.
    expect(await said(jo, sam)).toEqual(['Owes me a photo', 'Both were there'])
    expect((await look(jo, sam)).lastNote!.count).toBe(2)
    const seen = await logOf(jo, meeting)
    expect(seen.items[0]!.links).toEqual([sam.id, kim.id])
    expect(JSON.stringify(seen)).not.toContain(secret.id)
    expect((await jo.ask('GET', `/entries/${secret.id}/log`)).status).toBe(404)
    expect(await tryTo(jo, meeting, { text: 'x', links: [secret.id] })).toEqual(['invalid_value links'])
    expect(await tryTo(jo, meeting, { text: 'x', links: ['other'] })).toEqual(['invalid_value links'])
    // Saving what they see keeps the rest.
    const { json } = await correct(jo, meeting, seen.items[0]!, { text: 'All were there', links: [sam.id] })
    expect(json.links).toEqual([sam.id])
    const now = (await logOf(owner, meeting)).items[0]!
    expect(now.links).toEqual([sam.id, secret.id])
    expect(now.earlier[0]!.links).toEqual(links)
    const emptied = (await correct(jo, meeting, now, { links: [] })).json
    expect(emptied.links).toEqual([])
    expect((await logOf(owner, meeting)).items[0]!.links).toEqual([secret.id])
    await correct(jo, meeting, emptied, { links: [sam.id] })
    expect(await said(owner, kim)).toEqual([])
    expect(await tryTo(owner, sam, { text: 'x', links: [sam.id] })).toEqual(['invalid_value links'])
    // It is changed where it was written.
    expect((await correct(owner, sam, quiet, { text: 'x' })).status).toBe(404)

    await remove(owner, secret, quiet)
    expect(await said(owner, sam)).toEqual(['Owes me a photo', 'All were there'])
    await owner.ask('DELETE', `/entries/${meeting.id}`)
    expect(await said(owner, sam)).toEqual(['Owes me a photo'])
    expect((await look(owner, sam)).lastNote!.count).toBe(1)
    expect(await tryTo(owner, meeting, { text: 'x' })).toEqual(['in_trash'])
    expect(await said(owner, meeting)).toEqual(['All were there'])
    expect((await jo.ask('GET', `/entries/${meeting.id}/log`)).status).toBe(200)
    await owner.ask('POST', `/entries/${meeting.id}/restore`)

    // What was deleted for good is gone from the notes too, also from what they said before.
    await owner.ask('DELETE', `/entries/${kim.id}`)
    await owner.ask('POST', `/entries/${kim.id}/delete-for-good`)
    expect((await logOf(owner, meeting)).items[0]!.earlier.at(-1)!.links).toEqual([sam.id, secret.id])
    await owner.ask('DELETE', `/entries/${meeting.id}`)
    await owner.ask('POST', `/entries/${meeting.id}/delete-for-good`)
    const left = await db().selectFrom('log').select('text').orderBy('id').execute()
    expect(left.map(each => each.text)).toEqual(['Sam knows', 'Owes me a photo'])
  })

  test('only people who may change an entry can write in its log', async () => {
    const { owner, add: invite } = await setUpInstall(db())
    const type = await makeType(owner, [weight])
    const entry = await add(owner, type, { name: 'One', weight: 5 })
    const al = await invite('Al', viewer)
    const item = (await logOf(al, entry)).items[0]!
    for (const asked of [
      al.ask('POST', `/entries/${entry.id}/log`, { text: 'x' }),
      correct(al, entry, item, { value: 6 }),
      remove(al, entry, item),
      putBack(al, entry, item),
      forGood(al, entry, item),
    ])
      expect((await asked).codes).toEqual(['not_allowed'])
    expect(await said(owner, entry)).toEqual([5])
  })

  test('each page goes on where the last one ended', async () => {
    const { owner } = await setUpInstall(db())
    const entry = await add(owner, await makeType(owner, [weight]), { name: 'One', weight: 1 })
    // Several on the same day, so the date alone doesn't say where a page ends.
    for (let i = 0; i < 7; i++) await write(owner, entry, { text: `n${i}`, at: '2026-11-12' })
    const all = await said(owner, entry)
    expect(all).toEqual([1, 'n6', 'n5', 'n4', 'n3', 'n2', 'n1', 'n0'])
    const found = []
    let next: string | null = ''
    for (let i = 0; next !== null; i++) {
      const page: Log = await logOf(owner, entry, `limit=3&after=${next}`)
      expect(page.items.length).toBe([3, 3, 2][i])
      found.push(...page.items.map(each => each.value ?? each.text))
      next = page.next
    }
    expect(found).toEqual(all)
    for (const wrong of ['nonsense', Buffer.from('[1,2]').toString('base64url')])
      expect((await owner.ask('GET', `/entries/${entry.id}/log?after=${wrong}`)).codes).toEqual(['invalid_value after'])
    expect((await owner.ask('GET', `/entries/${entry.id}/log?field=odd`)).codes).toEqual(['unknown_name field'])
  })

  test('trying again after a lost answer adds nothing twice, and adding at once loses nothing', async () => {
    const { owner, add: invite } = await setUpInstall(db())
    const jo = await invite('Jo', editor)
    const entry = await add(owner, await makeType(owner, [weight]), { name: 'One' })
    const once = newId()
    const first = await write(owner, entry, { text: 'x', once })
    expect((await write(owner, entry, { text: 'x', once })).id).toBe(first.id)
    // The same "once" with anything else is refused, rather than giving what was added with it.
    const other = await add(owner, await makeType(owner, [], { name: 'Barn', plural: 'Barns' }), { name: 'Two' })
    for (const [who, where] of [
      [owner, other],
      [jo, entry],
    ] as const)
      expect(await tryTo(who, where, { text: 'x', once })).toEqual(['already_exists once'])
    const values = [1, 2, 3, 4, 5, 6]
    await Promise.all(values.map(value => write(value % 2 ? owner : jo, entry, { field: 'weight', value })))
    const log = await said(owner, entry, 'field=weight')
    expect([...log].sort()).toEqual(values)
    expect((await look(owner, entry)).values.weight).toBe(log[0])
  })

  test('an ordinary field can run later, and stop again', async () => {
    const { owner, add: invite } = await setUpInstall(db())
    const jo = await invite('Jo', editor)
    const places = await makeType(owner, [], { name: 'Place', plural: 'Places' })
    const barn = await add(owner, places, { name: 'Barn' })
    const options = [{ name: 'Young' }, { name: 'Grown' }]
    const type = await makeType(owner, [
      { ...weight, running: false },
      { name: 'Home', kind: 'link' },
      { name: 'Stage', kind: 'choice', options },
    ])
    const values = { name: 'Juniper', weight: 12, home: [barn.id], stage: 'Young' }
    const juniper = await add(jo, type, values)
    const basil = await add(owner, type, { name: 'Basil' })
    const trashed = await add(owner, type, { name: 'Old', weight: 30 })
    await owner.ask('DELETE', `/entries/${trashed.id}`)
    await age(db(), juniper, 20)
    const changedAt = (await look(owner, juniper)).changed.at

    const isRunning = (running: boolean, each: object) => ({
      ...each,
      running: 'title' in each && !each.title && running,
    })
    const running = await changeType(owner, type, each => isRunning(true, each))
    expect(running.fields.map(each => each.running)).toEqual([undefined, true, true, true])
    const { items } = await logOf(owner, juniper)
    expect(items.map(each => each.value)).toEqual(
      expect.arrayContaining([12, [barn.id], type.fields[3]!.options![0]!.id]),
    )
    for (const item of items) {
      expect(item.at).toBe(changedAt)
      expect(item.added.by.name).toBe('Jo')
    }
    expect(await said(owner, basil)).toEqual([])
    expect(await said(owner, trashed)).toEqual([30])
    const before = await look(owner, juniper)
    expect(before.values).toEqual(juniper.values)
    expect(before.changed.at).toBe(changedAt)

    // After it stops, what was recorded stays, and the value can be changed in place.
    await write(owner, juniper, { field: 'weight', value: 13 })
    const ordinary = await changeType(owner, running, each => isRunning(false, each))
    const now = await look(owner, juniper)
    expect(now.last).toEqual({})
    expect((await edit(owner, now, { values: { weight: 14 } })).status).toBe(200)
    expect(await said(owner, juniper, 'field=weight')).toEqual([13, 12])
    const old = (await logOf(owner, juniper, 'field=weight')).items[1]!
    await correct(owner, juniper, old, { value: 11 })
    expect((await look(owner, juniper)).values.weight).toBe(14)
    // Once it runs again, only what is new goes into the record.
    await write(owner, basil, { text: 'x' })
    const again = await changeType(owner, ordinary, each => isRunning(true, each))
    expect(await said(owner, juniper, 'field=weight')).toEqual([14, 13, 11])
    expect(await said(owner, juniper, 'field=home')).toEqual([[barn.id]])

    // An option that someone once had is kept, even when nobody has it now.
    const stage = again.fields[3]!
    await write(owner, juniper, { field: 'stage', value: 'Grown' })
    const without = await changeType(owner, again, each =>
      each.id === stage.id ? { ...each, options: [stage.options![1]] } : each,
    )
    expect(without.fields[3]!.options!.map(each => [each.name, each.hidden])).toEqual([
      ['Grown', false],
      ['Young', true],
    ])
    expect(await tryTo(owner, juniper, { field: 'stage', value: 'Young' })).toEqual(['invalid_value value'])
  })

  test('a field of one entry can run too', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner, [])
    const doses = { name: 'Medication', kind: 'text', running: true, value: '5 ml' }
    const entry = await add(
      owner,
      type,
      { name: 'One' },
      { extra: [doses, { name: 'Size', kind: 'number', value: 1 }] },
    )
    const [medication, size] = entry.extra as [Entry['extra'][number], Entry['extra'][number]]
    expect(medication).toMatchObject({ running: true, value: '5 ml', last: { count: 1 } })
    const item = await write(owner, entry, { field: medication.id, value: '10 ml' })
    expect(item.field).toBe(medication.id)
    const now = await look(owner, entry)
    expect(now.extra[0]).toMatchObject({ value: '10 ml', last: { count: 2 } })
    expect(await said(owner, entry, `field=${medication.id}`)).toEqual(['10 ml', '5 ml'])
    const change = (extra: object) => edit(owner, now, { extra: [extra] })
    expect((await change({ id: medication.id, value: '1 ml' })).codes).toEqual(['is_running extra.0.value'])
    const filter = { conditions: [{ field: 'extra:text:medication', is: 'contains', value: '10' }] }
    expect(await titles(owner, type, filter)).toEqual(['One'])

    // One that gets a value as it starts to run has that as its first, and otherwise what it had before.
    await age(db(), entry, 3)
    const { json: both } = await change({ id: size.id, running: true })
    const [first] = (await logOf(owner, entry, `field=${size.id}`)).items
    expect(first!.value).toBe(1)
    expect(localTime(first!.at, 'Europe/Paris').slice(0, 10)).toBe(dayAgo(3))
    const { json: stopped } = await edit(owner, both, { extra: [{ id: size.id, running: false, value: 2 }] })
    // Its log stays, and says so, because removing the field would take that away too.
    expect(stopped.extra[1]).toEqual({ id: size.id, name: 'Size', kind: 'number', value: 2, last: expect.anything() })
    await edit(owner, stopped, { extra: [{ id: size.id, running: true, value: 3 }] })
    expect(await said(owner, entry, `field=${size.id}`)).toEqual([3, 1])
    const link = { name: 'Friends', kind: 'link', running: true }
    const friend = await add(owner, type, { name: 'Two' }, { extra: [{ ...link, value: [entry.id] }] })
    expect((await logOf(owner, friend)).items[0]!.value).toEqual([entry.id])
    await write(owner, friend, { field: friend.extra[0]!.id, value: [] })
    expect((await look(owner, friend)).extra[0]!.value).toBeUndefined()

    // Removing the field removes its record.
    const latest = await look(owner, entry)
    await edit(owner, latest, { extra: [{ id: medication.id, remove: true }] })
    expect(await said(owner, entry)).toEqual([3, 1])
  })

  test('changing its kind changes every record, and keeps what would get lost', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner, [{ name: 'Weight', kind: 'text', running: true }])
    const field = type.fields[1]!
    const one = await add(owner, type, { name: 'One', weight: '12' })
    const typo = await write(owner, one, { field: 'weight', value: 'about 13', at: '2026-11-02', text: 'a guess' })
    await correct(owner, one, typo, { value: '13' })
    await write(owner, one, { field: 'weight', value: 'heavy', at: '2026-11-01' })
    const two = await add(owner, type, { name: 'Two', weight: 'light' })
    await write(owner, two, { field: 'weight', value: '5', at: '2026-11-01' })
    const convert = (kind: string, apply: boolean) =>
      owner.ask('POST', `/types/${type.id}/fields/${field.id}/convert`, { kind, marker: type.marker, apply })
    expect((await convert('long_text', true)).codes).toEqual(['is_running kind'])
    const shown = (await convert('number', false)).json.conversion
    // Each record counts once, also one that said something else before it was corrected.
    expect(shown).toMatchObject({ fits: 2, loses: 0, fails: 3 })
    expect(shown.examples.map((each: { value: string }) => each.value).sort()).toEqual(['about 13', 'heavy', 'light'])
    expect(await said(owner, one)).toEqual(['12', '13', 'heavy'])

    const { json } = await convert('number', true)
    expect((await look(owner, one)).values).toEqual({ name: 'One', weight: 12 })
    expect((await look(owner, two)).values).toEqual({ name: 'Two' })
    const after = (await logOf(owner, one)).items
    expect(after.map(each => each.value ?? null)).toEqual([12, 13, null])
    expect(after[1]).toMatchObject({
      at: '2026-11-02',
      text: 'a guess',
      earlier: [{ at: '2026-11-02', text: 'a guess' }],
    })
    expect(after[1]!.earlier[0]!.value).toBeUndefined()
    // The originals come back with the field they are kept in.
    const kept = json.type.fields[2]
    expect(kept).toMatchObject({ name: 'Weight (before)', kind: 'text', hidden: true, running: true })
    const shownAgain = await changeType(owner, json.type, each => ({ ...each, hidden: false }))
    expect(await said(owner, one, `field=${kept.id}`)).toEqual(['13', 'heavy'])
    expect((await logOf(owner, one, `field=${kept.id}`)).items[0]!.earlier[0]!.value).toBe('about 13')
    expect((await look(owner, two)).values).toEqual({ name: 'Two', [shownAgain.fields[2]!.key]: 'light' })
  })

  test('removing a field hides its record, and deleting it for good leaves nothing', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner, [weight, { name: 'Mood', kind: 'text', running: true }])
    const entry = await add(owner, type, { name: 'One', weight: 5, mood: 'grumpy' })
    const find = async (text: string) => (await must<Log>(owner.ask('GET', `/search?text=${text}`))).items.length
    await write(owner, entry, { field: 'mood', value: 'calm' })
    expect([await find('grumpy'), await find('calm')]).toEqual([1, 1])
    const mood = type.fields[2]!
    const hidden = await changeType(owner, type, each => ({ ...each, hidden: each.id === mood.id }))
    expect(await said(owner, entry)).toEqual([5])
    expect((await look(owner, entry)).last).toEqual({ weight: expect.any(Object) })
    expect([await find('grumpy'), await find('calm')]).toEqual([0, 0])
    const [item] = await db().selectFrom('log').select(['id', 'marker']).where('field_id', '=', mood.id).execute()
    expect((await remove(owner, entry, item as unknown as LogItem)).status).toBe(404)
    await owner.ask('DELETE', `/types/${type.id}/fields/${mood.id}?marker=${hidden.marker}`)
    const left = await db().selectFrom('log').select('field_id').execute()
    expect(left).toEqual([{ field_id: type.fields[1]!.id }])
  })

  test('a field that several entries have can go to the whole type, with everything in it', async () => {
    const { owner, add: invite } = await setUpInstall(db())
    const type = await makeType(owner, [{ name: 'Color', kind: 'text' }])
    const height = (value: number, more: object = {}) => ({
      extra: [{ name: 'Height', kind: 'number', unit: 'cm', value, ...more }],
    })
    const one = await add(owner, type, { name: 'One' }, height(50, { running: true }))
    await write(owner, one, { field: one.extra[0]!.id, value: 55, text: 'standing' })
    const two = await add(owner, type, { name: 'Two' }, height(40, { name: 'height ' }))
    const inches = await add(owner, type, { name: 'Inches' }, height(20, { unit: 'in' }))
    const trashed = await add(owner, type, { name: 'Old' }, height(60))
    await owner.ask('DELETE', `/entries/${trashed.id}`)
    const none = await add(owner, type, { name: 'None' }, { extra: [{ name: 'Color2', kind: 'text', value: 'red' }] })
    const ref = 'extra:number:height'
    const shape = {
      conditions: [{ field: ref, is: 'above', value: 45 }],
      sort: [{ field: `log:${ref}` }],
      columns: [ref],
    }
    const view = await must<{ id: string }>(owner.ask('POST', '/views', { type: type.id, name: 'Tall', shape }))
    const parts = async () => (await owner.ask('GET', `/types/${type.id}/extra-fields`)).json.items
    expect(await parts()).toEqual([
      { ref, name: 'Height', kind: 'number', unit: 'cm', running: true, entries: 3 },
      { ref: 'extra:text:color2', name: 'Color2', kind: 'text', entries: 1 },
    ])

    const adopt = (who: Browser, ref: string, marker = type.marker) =>
      who.ask('POST', `/types/${type.id}/extra-fields/adopt`, { ref, marker })
    expect((await adopt(await invite('Jo', editor), ref)).codes).toEqual(['not_allowed'])
    // Changing types isn't enough, because this changes entries too.
    const al = await invite('Al', { ...viewer, permissions: ['types'] })
    expect((await adopt(al, ref)).codes).toEqual(['not_allowed'])
    expect((await adopt(owner, 'extra:number:width')).codes).toEqual(['unknown_name ref'])
    expect((await adopt(owner, ref, 0)).codes).toEqual(['changed'])
    const before = await look(owner, two)
    const { json } = await adopt(owner, ref)
    expect(json).toMatchObject({ moved: 3, kept: 1 })
    const field = json.type.fields[2]
    expect(field).toMatchObject({ name: 'Height', key: 'height', kind: 'number', unit: 'cm', running: true })

    expect(await look(owner, one)).toMatchObject({ values: { height: 55 }, extra: [], last: { height: { count: 2 } } })
    expect(await said(owner, one, 'field=height')).toEqual([55, 50])
    expect((await logOf(owner, one)).items[0]!.text).toBe('standing')
    // It has no record yet, so what it says now is the first.
    const after = await look(owner, two)
    expect(after).toMatchObject({ values: { height: 40 }, extra: [], changed: before.changed })
    expect(after.marker).not.toBe(before.marker)
    expect(await said(owner, two, 'field=height')).toEqual([40])
    expect((await look(owner, trashed)).values.height).toBe(60)
    expect((await look(owner, inches)).extra).toMatchObject([{ unit: 'in', value: 20 }])
    expect((await look(owner, none)).extra).toHaveLength(1)
    expect(await parts()).toHaveLength(2)
    const { items } = (await owner.ask('GET', `/views?type=${type.id}`)).json
    expect(items[0]).toMatchObject({
      id: view.id,
      shape: {
        conditions: [{ field: field.id, is: 'above', value: 45 }],
        sort: [{ field: `log:${field.id}` }],
        columns: [field.id],
      },
    })
    // Not when the type already has one that is called that.
    const marker = json.type.marker
    expect((await adopt(owner, 'extra:number:height', marker)).codes).toEqual(['already_exists name'])

    // Links and long texts are kept in other places.
    const extra = [
      { name: 'Friend', kind: 'link', value: [one.id] },
      { name: 'Story', kind: 'long_text', value: 'Once upon' },
    ]
    const three = await add(owner, type, { name: 'Three' }, { extra })
    const { json: more } = await adopt(owner, 'extra:link:friend', marker)
    await adopt(owner, 'extra:long_text:story', more.type.marker)
    const whole = await look(owner, three)
    expect(whole).toMatchObject({ values: { friend: [one.id], story: 'Once upon' }, extra: [] })
    expect((await owner.ask('GET', `/entries/${one.id}/linked-from`)).json.items).toMatchObject([
      { fields: ['Friend'] },
    ])
    const search = await owner.ask('GET', '/search?text=upon')
    expect(search.json.items).toMatchObject([{ title: 'Three', found: { field: 'Story' } }])

    const fields = Array.from({ length: most.fields - 1 }, (_, i) => ({ name: `Field ${i}`, kind: 'text' }))
    const full = await makeType(owner, fields, { name: 'Full', plural: 'Full' })
    await add(owner, full, { name: 'One' }, { extra: [{ name: 'Extra', kind: 'text', value: 'x' }] })
    const refused = await owner.ask('POST', `/types/${full.id}/extra-fields/adopt`, {
      ref: 'extra:text:extra',
      marker: full.marker,
    })
    expect(refused.codes).toEqual(['invalid_value'])
  })

  test('a text that was kept for each language has one value once it runs', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner, [{ name: 'State', kind: 'long_text' }])
    const entry = await add(owner, type, { name: 'One', state: 'Fine' })
    const path = `/types/${type.id}/fields/${type.fields[1]!.id}/convert`
    const { json } = await owner.ask('POST', path, { kind: 'text', apply: true, marker: type.marker })
    await changeType(owner, json.type, each => (each.key === 'state' ? { ...each, running: true } : each))
    await write(owner, entry, { field: 'state', value: 'Tired' })
    expect((await look(owner, entry)).values.state).toBe('Tired')
    expect(await said(owner, entry)).toEqual(['Tired', 'Fine'])
    expect(await titles(owner, type, { conditions: [{ field: 'state', is: 'is', value: 'tired' }] })).toEqual(['One'])
  })

  test('everything that happens to it is recorded, but never what it says', async () => {
    const { owner, add: invite } = await setUpInstall(db())
    const jo = await invite('Jo', editor)
    const entry = await add(owner, await makeType(owner, [weight]), { name: 'One' })
    const item = await write(jo, entry, { text: 'Grumpy' })
    const { json } = await correct(jo, entry, item, { text: 'Calm' })
    await remove(jo, entry, json)
    await putBack(jo, entry, json)
    await remove(jo, entry, json)
    await forGood(owner, entry, json)
    expect((await look(owner, entry)).changed.by.name).toBe('Sam')
    expect(await actions(db())).toEqual([
      'entry_added',
      // Jo starts to change it, and then Sam does.
      ...['entry_changed', 'log_added', 'log_corrected', 'log_removed', 'log_restored', 'log_removed'],
      ...['entry_changed', 'log_deleted'],
    ])
    const all = JSON.stringify(await db().selectFrom('activity').selectAll().execute())
    expect(all).not.toMatch(/grumpy|calm/i)
  })
})

onBothEngines('lists and the log', db => {
  test('can find what nothing was added to for a while', async () => {
    const { owner, add: invite } = await setUpInstall(db())
    const type = await makeType(owner, [weight])
    const secrets = await makeType(owner, [], { name: 'Secret', plural: 'Secrets', private: true })
    const make = async (title: string, notes: number[], weights: number[]) => {
      const entry = await add(owner, type, { name: title })
      for (const days of notes) await write(owner, entry, { text: 'x', at: daysAgo(days) })
      for (const days of weights) await write(owner, entry, { field: 'weight', value: 5, at: daysAgo(days) })
      return entry
    }
    const a = await make('A', [200, 2], [40])
    await make('B', [100], [3, 70])
    await make('C', [], [400])
    const d = await make('D', [], [])
    const last = (field: string, is: string, value?: unknown) =>
      titles(owner, type, { conditions: [{ field, is, value }] })
    expect(await last('entry:noted', 'not_last_days', 30)).toEqual(['D', 'C', 'B'])
    expect(await last('entry:noted', 'not_last_days', 120)).toEqual(['D', 'C'])
    expect(await last('entry:noted', 'last_days', 30)).toEqual(['A'])
    expect(await last('entry:noted', 'empty')).toEqual(['D', 'C'])
    expect(await last('log:weight', 'not_last_days', 30)).toEqual(['D', 'C', 'A'])
    expect(await last('log:weight', 'last_days', 40)).toEqual(['B', 'A'])
    expect(await last('log:weight', 'not_empty')).toEqual(['C', 'B', 'A'])
    expect(await last('log:weight', 'before', dayAgo(50))).toEqual(['C'])
    expect(await last('log:weight', 'after', dayAgo(50))).toEqual(['B', 'A'])
    expect(await last('log:weight', 'on', dayAgo(400))).toEqual(['C'])
    expect(await last('log:weight', 'between', [dayAgo(45), dayAgo(35)])).toEqual(['A'])
    expect(await titles(owner, type, { sort: [{ field: 'log:weight' }] })).toEqual(['C', 'A', 'B', 'D'])
    expect(await titles(owner, type, { sort: [{ field: 'log:weight', down: true }] })).toEqual(['B', 'A', 'C', 'D'])
    // Two at once, also the same one twice.
    const both = [
      { field: 'entry:noted', is: 'not_last_days', value: 30 },
      { field: 'log:weight', is: 'last_days', value: 30 },
    ]
    const sort = [{ field: 'entry:noted' }]
    expect(await titles(owner, type, { conditions: both, sort })).toEqual(['B'])
    expect(await titles(owner, type, { conditions: both, sort, match: 'any' })).toEqual(['B', 'D', 'C'])

    // A note that links to something is on it too, for those who can see where it was written.
    const secret = await add(owner, secrets, { name: 'Plan' })
    const note = await write(owner, secret, { text: 'x', links: [d.id] })
    expect(await last('entry:noted', 'empty')).toEqual(['C'])
    const shape = encodeURIComponent(JSON.stringify({ conditions: [{ field: 'entry:noted', is: 'empty' }] }))
    const al = await invite('Al', viewer)
    const seen = (await al.ask('GET', `/entries?type=${type.id}&shape=${shape}`)).json
    expect(seen.items.map((each: Entry) => each.title)).toEqual(['D', 'C'])
    await remove(owner, secret, note)
    expect(await last('entry:noted', 'empty')).toEqual(['D', 'C'])
    await remove(owner, a, (await logOf(owner, a, 'notes=true')).items[0]!)
    expect(await last('entry:noted', 'not_last_days', 120)).toEqual(['D', 'C', 'A'])

    const refuse = async (condition: object) => {
      const shape = encodeURIComponent(JSON.stringify({ conditions: [condition] }))
      return (await owner.ask('GET', `/entries?type=${type.id}&shape=${shape}`)).codes
    }
    expect(await refuse({ field: 'log:name', is: 'empty' })).toEqual(['unknown_name conditions.0.field'])
    expect(await refuse({ field: 'log:weight', is: 'above', value: 1 })).toEqual(['invalid_value conditions.0.is'])
  })

  test('can be grouped by the month something was last added, and show when that was', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner, [weight])
    const at = { A: '2026-09-30T22:30:00Z', B: '2026-10-31T22:30:00Z', C: '2026-10-31T23:30:00Z', D: '1999-01-01' }
    for (const [title, when] of Object.entries(at))
      await write(owner, await add(owner, type, { name: title }), { field: 'weight', value: 1, at: when })
    await add(owner, type, { name: 'E' })
    const group = encodeURIComponent(
      JSON.stringify({ group: { field: 'log:weight', down: true }, columns: ['log:weight'] }),
    )
    const { groups, items } = (await owner.ask('GET', `/entries?type=${type.id}&shape=${group}`)).json
    // Half past ten at night in summer is already the next month in Paris, and in winter it isn't.
    expect(groups).toEqual([
      { value: '2026-11', entries: 1 },
      { value: '2026-10', entries: 2 },
      { value: '1999-01', entries: 1 },
      { value: null, entries: 1 },
    ])
    expect(items.map((each: Entry) => each.last.weight?.at)).toEqual([
      '2026-10-31T23:30:00.000Z',
      '2026-10-31T22:30:00.000Z',
      '2026-09-30T22:30:00.000Z',
      '1999-01-01',
      undefined,
    ])
    const noted = encodeURIComponent(JSON.stringify({ group: { field: 'entry:noted' } }))
    const nothing = (await owner.ask('GET', `/entries?type=${type.id}&shape=${noted}`)).json
    expect(nothing.groups).toEqual([{ value: null, entries: 5 }])
  })

  test('also work for a field that only some entries have', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner, [])
    const extra = [{ name: 'Dose', kind: 'text', running: true }]
    const one = await add(owner, type, { name: 'One' }, { extra })
    const two = await add(owner, type, { name: 'Two' }, { extra: [{ name: 'dose', kind: 'text', value: 'x' }] })
    await add(owner, type, { name: 'Three' }, { extra })
    await write(owner, one, { field: one.extra[0]!.id, value: 'x', at: daysAgo(50) })
    const ref = 'log:extra:text:dose'
    const last = (is: string, value?: number) => titles(owner, type, { conditions: [{ field: ref, is, value }] })
    expect(await last('not_empty')).toEqual(['One'])
    expect(await last('not_last_days', 10)).toEqual(['Three', 'Two', 'One'])
    expect(await last('last_days', 60)).toEqual(['One'])
    await write(owner, two, { text: 'x' })
    expect(await last('not_empty')).toEqual(['One'])
  })

  test('searching looks through the log, and shows what it found there', async () => {
    const { owner, add: invite } = await setUpInstall(db())
    const stage = { name: 'Stage', kind: 'choice', running: true, options: [{ name: 'Quarantine' }, { name: 'Home' }] }
    const type = await makeType(owner, [weight, stage, { name: 'Keeper', kind: 'text', running: true }])
    const juniper = await add(owner, type, { name: 'Juniper', stage: 'Quarantine', keeper: 'Élodie' })
    await write(owner, juniper, { field: 'stage', value: 'Home' })
    await write(owner, juniper, { field: 'keeper', value: 'Max', text: 'while Élodie is away in Brest' })
    const note = await write(owner, juniper, { text: 'Limping on the **left** front leg. Vet booked.' })
    const find = async (who: Browser, text: string) =>
      (await who.ask('GET', `/search?text=${encodeURIComponent(text)}`)).json.items.map(
        (each: { found?: object }) => each.found,
      )
    expect(await find(owner, 'vet LEFT')).toEqual([{ text: 'Limping on the left front leg. Vet booked.' }])
    expect(await find(owner, 'juniper leg')).toEqual([{ text: expect.stringContaining('leg') }])
    expect(await find(owner, 'elodie')).toEqual([{ field: 'Keeper', text: 'Max while Élodie is away in Brest' }])
    expect(await find(owner, 'quarantine')).toEqual([{ field: 'Stage', text: 'Quarantine' }])
    expect(await find(owner, 'max')).toEqual([{ field: 'Keeper', text: 'Max' }])
    expect(await find(owner, 'nothing')).toEqual([])
    expect((await owner.ask('GET', `/entries?type=${type.id}&text=booked`)).json.total).toBe(1)

    // Not what was removed, nor what it said before it was corrected.
    const { json } = await correct(owner, juniper, note, { text: 'All fine' })
    expect(await find(owner, 'limping')).toEqual([])
    expect(await find(owner, 'fine')).toHaveLength(1)
    await remove(owner, juniper, json)
    expect(await find(owner, 'fine')).toEqual([])
    const nobody = await invite('Al', { ...viewer, types: { [type.id]: 'none' } })
    expect(await find(nobody, 'elodie')).toEqual([])

    // What it shows is never from something removed either, when there is something else to show.
    await write(owner, juniper, { text: 'A lantern in the barn', at: '2026-03-01' })
    await remove(owner, juniper, await write(owner, juniper, { text: 'The lantern is lost' }))
    await write(owner, juniper, { field: 'keeper', value: 'Lantern Jack' })
    await changeType(owner, await must(owner.ask('GET', `/types/${type.id}`)), each =>
      each.key === 'keeper' ? { ...each, hidden: true } : each,
    )
    expect(await find(owner, 'lantern')).toEqual([{ text: 'A lantern in the barn' }])
  })

  test('notes are formatted text, and a remark beside a value is plain text', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner, [weight])
    const [juniper, basil] = [await add(owner, type, { name: 'Juniper' }), await add(owner, type, { name: 'Basil' })]
    const find = async (text: string) =>
      (
        await must<{ items: { title: string; found: object }[] }>(
          owner.ask('GET', `/search?text=${encodeURIComponent(text)}`),
        )
      ).items.map(each => [each.title, each.found])
    const note = await write(owner, juniper, { text: '\n\nSam *said*\u0000 this\n\n- two\n' })
    const remark = await write(owner, basil, { field: 'weight', value: 5, text: ' \n *said* and\u0000\n1. one \n' })
    expect([note.text, remark.text]).toEqual(['Sam *said* this\n\n- two', '*said* and\n1. one'])

    // Only the note is read as Markdown, by whoever looks for words.
    expect(await find('sam')).toEqual([['Juniper', { text: 'Sam said this two' }]])
    expect(await find('said')).toEqual([
      ['Basil', { field: 'Weight', text: '5 kg *said* and 1. one' }],
      ['Juniper', { text: 'Sam said this two' }],
    ])
    expect(await find('*said*')).toEqual([['Basil', { field: 'Weight', text: '5 kg *said* and 1. one' }]])
    expect(await find('1. one')).toEqual([['Basil', { field: 'Weight', text: '5 kg *said* and 1. one' }]])

    // Correcting them goes the same way.
    const wrote = (await correct(owner, juniper, note, { text: ' \n  indented **b**' })).json
    const trimmed = (await correct(owner, basil, remark, { text: '  _plain_ \n' })).json
    expect([wrote.text, trimmed.text]).toEqual(['  indented **b**', '_plain_'])
    expect([wrote.earlier[0].text, trimmed.earlier[0].text]).toEqual([note.text, remark.text])
    expect(await find('indented b')).toEqual([['Juniper', { text: 'indented b' }]])
    expect(await find('_plain_')).toEqual([['Basil', { field: 'Weight', text: '5 kg _plain_' }]])
    expect(await find('said')).toEqual([])
  })

  test('copies of its words can be made again', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner, [{ name: 'Phone', kind: 'phone', running: true }])
    const extra = [{ name: 'Dose', kind: 'text', running: true, value: 'Élan' }]
    const entry = await add(owner, type, { name: 'One', phone: '+33 1 23' }, { extra })
    await write(owner, entry, { text: '*Très* bien' })
    const read = () => db().selectFrom('log').select(['id', 'words']).orderBy('id').execute()
    const before = await read()
    expect(before.map(each => each.words).sort()).toEqual(['+33 1 23\n+33123', 'elan', 'tres bien'])
    await db().updateTable('log').set({ words: '' }).execute()
    await writeInstall(db(), 'copies', 0)
    await refreshCopies(db())
    expect(await read()).toEqual(before)
  })

  test('copies made before notes were formatted text are made again', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner, [{ name: 'Weight', kind: 'number', running: true }])
    const entry = await add(owner, type, { name: 'One' })
    await write(owner, entry, { field: 'weight', value: 5, text: '*plain* remark' })
    const read = () => db().selectFrom('log').select(['id', 'words']).orderBy('id').execute()
    const before = await read()
    // The copies of the last version took the stars of a remark for formatting. Starting again at version 1 fixes them.
    await db().updateTable('log').set({ words: 'old' }).execute()
    await writeInstall(db(), 'copies', 1)
    await refreshCopies(db())
    expect(await read()).toEqual(before)
  })
})
