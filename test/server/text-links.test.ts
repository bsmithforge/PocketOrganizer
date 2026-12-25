// Formatted text: what it keeps, and the entries it links to.

import { expect, test } from 'vitest'
import type { Database } from '../../src/server/data/database.ts'
import { newId } from '../../src/server/data/ids.ts'
import { startingAccess } from '../../src/shared/access.ts'
import type { Entry } from '../../src/shared/entries.ts'
import type { EntryType } from '../../src/shared/types.ts'
import { type Browser, setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'

const { editor } = startingAccess
const name = { name: 'Name', kind: 'text', title: true }
const story = { name: 'Story', kind: 'rich_text' }
const nothing = newId()

async function must<T>(asked: Promise<{ status: number; json: T; codes: string[] }>): Promise<T> {
  const { status, json, codes } = await asked
  if (status >= 300) throw new Error(`Refused: ${status} ${codes}`)
  return json
}
const makeType = (who: Browser, input: object = {}): Promise<EntryType> =>
  must(
    who.ask('POST', '/types', {
      ...{
        name: 'Place',
        plural: 'Places',
        icon: 'star',
        color: 'green',
        private: false,
        fields: [name, story, { name: 'Size', kind: 'number' }],
      },
      ...input,
    }),
  )
const changeType = (who: Browser, type: EntryType, change: (field: EntryType['fields'][number]) => object) =>
  must<EntryType>(who.ask('PATCH', `/types/${type.id}`, { marker: type.marker, fields: type.fields.map(change) }))
const add = (who: Browser, type: EntryType, values: object): Promise<Entry> =>
  must(who.ask('POST', '/entries', { type: type.id, values }))
const look = (who: Browser, { id }: { id: string }): Promise<Entry> => must(who.ask('GET', `/entries/${id}`))
const edit = async (who: Browser, entry: Entry, values: object): Promise<Entry> =>
  must(who.ask('PATCH', `/entries/${entry.id}`, { marker: entry.marker, values }))
const linkedFrom = async (who: Browser, { id }: { id: string }) =>
  (await who.ask('GET', `/entries/${id}/linked-from`)).json.items as { id: string; fields: string[] }[]
/** Who links to it, as the names of their fields. */
const backs = async (who: Browser, target: { id: string }) =>
  (await linkedFrom(who, target)).map(each => [each.id, ...each.fields])
const to = (...targets: { id: string }[]) => targets.map(each => `[x](entry:${each.id})`).join(' ')
/** A text as it is kept, whoever may see what it links to. */
const kept = async (db: Database, { id }: { id: string }) =>
  (await db.selectFrom('texts').select('text').where('entry_id', '=', id).executeTakeFirst())?.text

onBothEngines('links in formatted text', db => {
  test('are shown on what they lead to, until the link, the text or the field is gone', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner)
    const [harbour, quay, pier, dock] = await Promise.all(
      ['Harbour', 'Quay', 'Pier', 'Dock'].map(title => add(owner, type, { name: title })),
    )
    // A link by reference counts too. An image, code and escaped words don't link to anything.
    const text = `See [the harbour](entry:${harbour!.id}) and [quay][q].\n\n[q]: entry:${quay!.id}\n\n`
    const nothingLinked = `![x](entry:${pier!.id}) \`${to(pier!)}\` \\[x](entry:${pier!.id})`
    const entry = await add(owner, type, { name: 'Map', story: text + nothingLinked })
    expect(await backs(owner, harbour!)).toEqual([[entry.id, 'Story']])
    expect(await backs(owner, quay!)).toEqual([[entry.id, 'Story']])
    expect(await backs(owner, pier!)).toEqual([])
    // The server doesn't promise an order, so the names are sorted.
    expect(entry.linked.map(each => each.title).sort()).toEqual(['Harbour', 'Quay'])
    expect(await look(owner, entry)).toEqual(entry)

    // Something unknown, or the entry itself, is only words. The save works, and the text stays as it was.
    const odd = `${to({ id: nothing }, entry)} [dock](entry:${dock!.id})`
    const saved = await edit(owner, entry, { story: odd })
    expect(saved.values.story).toBe(`x x [dock](entry:${dock!.id})`)
    expect(await kept(db(), entry)).toBe(odd)
    expect(saved.linked.map(each => each.title)).toEqual(['Dock'])
    expect(await backs(owner, harbour!)).toEqual([])
    expect(await backs(owner, entry)).toEqual([])
    expect(await backs(owner, dock!)).toEqual([[entry.id, 'Story']])

    // Another field leaves the links alone. A text with a new link only raises the second half of the marker.
    const half = (each: Entry) => each.marker.split('-').map(Number) as [number, number]
    const other = await edit(owner, saved, { size: 3 })
    expect(await backs(owner, dock!)).toEqual([[entry.id, 'Story']])
    expect(half(other)).toEqual([half(saved)[0] + 1, half(saved)[1]])
    const more = await edit(owner, other, { story: `${other.values.story} ${to(harbour!)}` })
    expect(await kept(db(), entry)).toBe(`${odd} ${to(harbour!)}`)
    expect(half(more)).toEqual([half(other)[0], half(other)[1] + 1])
    expect(await backs(owner, harbour!)).toEqual([[entry.id, 'Story']])

    const less = await edit(owner, more, { story: `just ${to(harbour!)}` })
    expect(await backs(owner, dock!)).toEqual([])
    expect(less.linked.map(each => each.title)).toEqual(['Harbour'])
    await edit(owner, less, { story: null })
    expect(await backs(owner, harbour!)).toEqual([])
    expect((await look(owner, entry)).linked).toEqual([])
  })

  test('go along with their field, and with the kind it has', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner)
    const harbour = await add(owner, type, { name: 'Harbour' })
    const entry = await add(owner, type, { name: 'Map', story: `Near ${to(harbour)}` })
    const ask = (method: string, path: string, body?: object) => owner.ask(method, `/types/${type.id}${path}`, body)
    const rows = async () => (await db().selectFrom('links').select('field_id').execute()).length

    // Removed fields hide it, and a field that is brought back shows it again.
    const hidden = await changeType(owner, type, each => ({ ...each, hidden: each.key === 'story' }))
    expect(await backs(owner, harbour)).toEqual([])
    expect((await look(owner, entry)).linked).toEqual([])
    expect(await rows()).toBe(1)
    const shown = await changeType(owner, hidden, each => ({ ...each, hidden: false }))
    expect(await backs(owner, harbour)).toEqual([[entry.id, 'Story']])
    expect((await look(owner, entry)).linked.map(each => each.title)).toEqual(['Harbour'])

    // Changing it to long text leaves a link as plain words. The old field still has it.
    const field = shown.fields.find(each => each.key === 'story')!
    const body = { kind: 'long_text', marker: shown.marker, apply: true }
    const { json } = await ask('POST', `/fields/${field.id}/convert`, body)
    expect(await backs(owner, harbour)).toEqual([])
    expect((await look(owner, entry)).linked).toEqual([])
    const before = json.type.fields.find((each: { name: string }) => each.name === 'Story (before)')
    expect(before).toMatchObject({ kind: 'rich_text', hidden: true })
    expect(await db().selectFrom('links').select('field_id').execute()).toEqual([{ field_id: before.id }])
    await changeType(owner, json.type, each => ({ ...each, hidden: each.id !== before.id && each.hidden }))
    expect(await backs(owner, harbour)).toEqual([[entry.id, 'Story (before)']])

    // Deleting the field for good is the end of it.
    const now = await must<EntryType>(owner.ask('GET', `/types/${type.id}`))
    const hiding = await changeType(owner, now, each => ({ ...each, hidden: each.id === before.id || each.hidden }))
    expect((await ask('DELETE', `/fields/${before.id}?marker=${hiding.marker}`)).status).toBe(204)
    expect(await rows()).toBe(0)
    expect(await backs(owner, harbour)).toEqual([])
  })

  test('are kept when the entry they lead to is deleted for good, and not named in lists', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner)
    const harbour = await add(owner, type, { name: 'Harbour' })
    const text = `Near ${to(harbour)}`
    const entry = await add(owner, type, { name: 'Map', story: text })
    const listed = await must<{ items: Entry[] }>(owner.ask('GET', `/entries?type=${type.id}`))
    expect(listed.items.map(each => [each.title, each.linked])).toEqual([
      ['Map', []],
      ['Harbour', []],
    ])
    expect((await look(owner, entry)).linked).toHaveLength(1)

    await owner.ask('DELETE', `/entries/${harbour.id}`)
    expect((await look(owner, entry)).linked).toMatchObject([{ title: 'Harbour', trashed: true }])
    expect((await owner.ask('POST', `/entries/${harbour.id}/delete-for-good`)).status).toBe(204)
    // It leads nowhere, so it is only words, but it is kept.
    const left = await look(owner, entry)
    expect([left.values.story, left.linked]).toEqual(['Near x', []])
    expect((await edit(owner, left, { name: 'Maps' })).values.story).toBe('Near x')
    expect(await kept(db(), entry)).toBe(text)
  })

  test('never show anything that someone has no access to, and keep what they could not see', async () => {
    const { owner, add: invite } = await setUpInstall(db())
    const type = await makeType(owner)
    const secrets = await makeType(owner, { name: 'Secret', plural: 'Secrets', private: true })
    const harbour = await add(owner, type, { name: 'Harbour' })
    const [hush, whisper] = [
      await add(owner, secrets, { name: 'Hush' }),
      await add(owner, secrets, { name: 'Whisper' }),
    ]
    const jo = await invite('Jo', editor)
    const entry = await add(owner, type, { name: 'Map', story: `${to(harbour, hush!)} one` })
    await add(owner, secrets, { name: 'Plan', story: to(harbour) })
    expect(await backs(owner, hush!)).toEqual([[entry.id, 'Story']])
    expect((await look(owner, entry)).linked).toHaveLength(2)

    // They see only what they can open, and can't ask for the rest.
    const seen = await look(jo, entry)
    expect(seen.linked.map(each => each.title)).toEqual(['Harbour'])
    expect(await backs(jo, harbour)).toEqual([[entry.id, 'Story']])
    expect(await backs(owner, harbour)).toHaveLength(2)
    expect((await jo.ask('GET', `/entries/${hush!.id}/linked-from`)).status).toBe(404)
    expect(JSON.stringify([seen.linked, await linkedFrom(jo, harbour)])).not.toMatch(/Hush|Plan/)

    // They are given only the words of a link to what they can't see.
    expect(seen.values.story).toBe(`${to(harbour)} x one`)
    expect(JSON.stringify(seen)).not.toContain(hush!.id)
    // Saved again, a link they weren't shown goes back around its words, where those still are.
    const moved = await edit(jo, seen, { story: `Now ${to(harbour)}, x and one more` })
    expect(moved.values.story).toBe(`Now ${to(harbour)}, x and one more`)
    expect(await kept(db(), entry)).toBe(`Now ${to(harbour)}, ${to(hush!)} and one more`)
    expect(await backs(owner, hush!)).toEqual([[entry.id, 'Story']])

    // What they write about it is only text, but what someone else linked stays as long as the link does.
    const words = `Changed: ${to(harbour, hush!, whisper!)}`
    const saved = await edit(jo, moved, { story: words })
    expect(saved.values.story).toBe(`Changed: ${to(harbour)} x x`)
    expect(await kept(db(), entry)).toBe(words)
    expect(await backs(owner, hush!)).toEqual([[entry.id, 'Story']])
    expect(await backs(owner, whisper!)).toEqual([])
    expect((await look(owner, entry)).linked.map(each => each.title).sort()).toEqual(['Harbour', 'Hush'])
    await edit(jo, saved, { story: to(harbour) })
    expect(await backs(owner, hush!)).toEqual([])
    expect(await backs(owner, harbour)).toHaveLength(2)
  })
})

onBothEngines('formatted text', db => {
  test('keeps the spaces that start it, and loses empty lines around it and what nobody can see', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner)
    const entry = await add(owner, type, { name: 'Map' })
    const code = '    code\n\nafter'
    const messy = (text: string) => `\n \t\r\n${text}\u0000\u0007\n\n  \n`
    const saved = await edit(owner, entry, { story: messy(code.replace('after', 'a\u0000fter\u000b\u007f')) })
    expect(saved.values.story).toBe(code)
    expect((await look(owner, entry)).values.story).toBe(code)
    expect((await edit(owner, saved, { story: '\u0000\n  \n' })).values).not.toHaveProperty('story')
    // Tabs and the lines inside are theirs.
    expect((await edit(owner, await look(owner, entry), { story: '\t\u0000a\n\n\n\tb' })).values.story).toBe(
      '\ta\n\n\n\tb',
    )

    // Notes are formatted text as well.
    const write = (text: string) => owner.ask('POST', `/entries/${entry.id}/log`, { text })
    expect((await write(messy('  indented\n\n- list'))).json.text).toBe('  indented\n\n- list')
    expect((await write('\u0000')).codes).toEqual(['required text'])
  })
})
