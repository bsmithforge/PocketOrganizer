// Files: uploading, who can open them, how long they stay, and how they are sent.

import { existsSync, readdirSync } from 'node:fs'
import { expect, test } from 'vitest'
import { cleanFiles, removeUnused } from '../../src/server/actions/files.ts'
import { emptyTrash } from '../../src/server/actions/trash.ts'
import type { Database } from '../../src/server/data/database.ts'
import { places } from '../../src/server/data/folder.ts'
import { newId } from '../../src/server/data/ids.ts'
import { startingAccess } from '../../src/shared/access.ts'
import type { Entry } from '../../src/shared/entries.ts'
import type { FileDetails, FileInfo } from '../../src/shared/files.ts'
import type { Log, LogItem } from '../../src/shared/log.ts'
import type { EntryType } from '../../src/shared/types.ts'
import { type Browser, folderOf, setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'
import * as sample from './file-samples.ts'
import { asJson, send, upload } from './file-tools.ts'

const { editor, viewer, admin } = startingAccess
const day = 24 * 60 * 60 * 1000

type Install = Awaited<ReturnType<typeof setUpInstall>>

/** An install with types that people see in different ways, and a person for each way of seeing. */
async function setUp(db: Database) {
  const install = await setUpInstall(db)
  const { owner, add, tools } = install
  const name = { name: 'Name', kind: 'text', title: true }
  const make = async (input: object) => {
    const { status, json, codes } = await owner.ask('POST', '/types', {
      ...{ icon: 'star', color: 'green', private: false },
      ...input,
    })
    if (status !== 201) throw new Error(`Not made: ${codes}`)
    return json as EntryType
  }
  const docs = await make({
    ...{ name: 'Doc', plural: 'Docs' },
    fields: [
      name,
      { name: 'Photos', kind: 'file', many: true },
      { name: 'Cover', kind: 'file', many: false },
      { name: 'Body', kind: 'rich_text' },
      { name: 'Memo', kind: 'long_text' },
      { name: 'Old', kind: 'file', many: true },
      { name: 'Scans', kind: 'file', many: true, running: true },
    ],
  })
  const vault = await make({
    ...{ name: 'Vault', plural: 'Vaults', private: true },
    fields: [name, { name: 'Papers', kind: 'file', many: true }, { name: 'Notes', kind: 'rich_text' }],
  })
  const nobody = { ...viewer, usual: 'none' as const }
  const people = {
    ed: await add('Ed', editor),
    vi: await add('Vi', viewer),
    // Can change docs and open the vault, but not change it.
    peek: await add('Peek', { ...editor, types: { [vault.id]: 'view' } }),
    keeper: await add('Keeper', { ...editor, types: { [vault.id]: 'edit' } }),
    // Can only look at the vault.
    vaultOnly: await add('Vera', { ...nobody, types: { [vault.id]: 'view' } }),
    none: await add('Nobody', nobody),
    boss: await add('Boss', admin),
    purger: await add('Purger', { ...editor, permissions: ['purge'] }),
  }
  const docsOnly = await add('Docs', { ...editor, types: { [vault.id]: 'none' } })
  return { ...install, tools, docs, vault, ...people, docsOnly, sam: owner, db }
}
type World = Awaited<ReturnType<typeof setUp>>

const field = (type: EntryType, name: string) => type.fields.find(each => each.name === name)!

const put = async (world: World, who: Browser, name = 'a.txt', data: Buffer | string = 'hello') =>
  (await upload(world, who, name, data)).id
const tryUpload = async (world: Pick<Install, 'app'>, who: Browser, name: string, data: Buffer | string) => {
  const answer = await send(world, who, 'POST', `/files?name=${encodeURIComponent(name)}`, data as BodyInit)
  return { status: answer.status, json: await asJson(answer) }
}

const info = async (world: World, who: Browser, id: string) => {
  const answer = await send(world, who, 'GET', `/files/${id}`)
  return { status: answer.status, json: (await asJson(answer)) as FileDetails }
}
const content = (world: World, who: Browser, id: string, more = '', headers: Record<string, string> = {}) =>
  send(world, who, 'GET', `/files/${id}/content${more}`, undefined, headers)

/** Whether someone can open a file, by its information and by its content. Both have to agree. */
async function opens(world: World, who: Browser, id: string) {
  const [one, other] = [(await info(world, who, id)).status, (await content(world, who, id)).status]
  expect([one, other], 'the information and the content disagree').toSatisfy(
    ([a, b]: number[]) => a === b && [200, 404].includes(a!),
  )
  return one === 200
}
/** Everyone in the list can't open it, and each is told just what they would be for a file that never was. */
async function closedTo(world: World, who: Browser[], id: string) {
  const gone = await send(world, who[0]!, 'GET', `/files/${newId()}`)
  const goneBody = await gone.text()
  for (const each of who) {
    const [a, b] = [await send(world, each, 'GET', `/files/${id}`), await content(world, each, id)]
    expect([a.status, b.status]).toEqual([404, 404])
    expect(await a.text()).toBe(goneBody)
    expect(await b.text()).toBe(goneBody)
    expect((await send(world, each, 'PATCH', `/files/${id}`, JSON.stringify({ name: 'x' }))).status).toBe(404)
    expect((await send(world, each, 'POST', `/files/${id}/delete-for-good`)).status).not.toBeLessThan(400)
  }
}

const makeEntry = async (who: Browser, type: EntryType, values: object, more: object = {}) => {
  const { status, json, codes } = await who.ask('POST', '/entries', {
    type: type.id,
    values: { name: 'One', ...values },
    ...more,
  })
  if (status !== 201) throw new Error(`Not added: ${status} ${codes}`)
  return json as Entry
}
const look = async (who: Browser, { id }: { id: string }) => (await who.ask('GET', `/entries/${id}`)).json as Entry
const change = (who: Browser, entry: Entry, input: object) =>
  who.ask('PATCH', `/entries/${entry.id}`, { marker: entry.marker, ...input })
const edit = async (who: Browser, entry: Entry, input: object) => {
  const { status, json, codes } = await change(who, entry, input)
  if (status !== 200) throw new Error(`Not changed: ${status} ${codes}`)
  return json as Entry
}
const trash = (who: Browser, { id }: { id: string }) => who.ask('DELETE', `/entries/${id}`)
const restore = (who: Browser, { id }: { id: string }) => who.ask('POST', `/entries/${id}/restore`)
const forGood = (who: Browser, { id }: { id: string }) => who.ask('POST', `/entries/${id}/delete-for-good`)
const note = async (who: Browser, { id }: { id: string }, item: object) => {
  const { status, json, codes } = await who.ask('POST', `/entries/${id}/log`, item)
  if (status !== 201) throw new Error(`Not written: ${status} ${codes}`)
  return json as LogItem
}
const logOf = async (who: Browser, { id }: { id: string }, more = '') =>
  (await who.ask('GET', `/entries/${id}/log?${more}`)).json as Log
const picture = (id: string, words = 'x') => `![${words}](file:${id})`
const link = (id: string, words = 'x') => `[${words}](file:${id})`

const row = (db: Database, id: string) => db.selectFrom('files').selectAll().where('id', '=', id).executeTakeFirst()
const rows = (db: Database) => db.selectFrom('files').selectAll().orderBy('id').execute()
const wait = async (db: Database, id: string, days: number) => {
  await db
    .updateTable('files')
    .set({ remove_at: new Date(Date.now() + days * day).toISOString() })
    .where('id', '=', id)
    .execute()
}
const actions = async (db: Database) =>
  (await db.selectFrom('activity').select('action').where('action', 'like', 'file%').orderBy('id').execute()).map(
    each => each.action,
  )

const hide = async (who: Browser, type: EntryType, name: string, hidden: boolean) => {
  const { json } = await who.ask('GET', `/types/${type.id}`)
  const { status, codes } = await who.ask('PATCH', `/types/${type.id}`, {
    marker: json.marker,
    fields: json.fields.map((each: { name: string }) => (each.name === name ? { ...each, hidden } : each)),
  })
  if (status !== 200) throw new Error(`Not hidden: ${codes}`)
}

onBothEngines('files', db => {
  test('a file is kept by what is in it, and only its adder can open it before something uses it', async () => {
    const world = await setUp(db())
    const { sam, ed } = world
    const found = await upload(world, sam, 'photo.png', sample.jpeg({ width: 40, height: 30 }))
    expect(found).toEqual({
      id: expect.any(String),
      name: 'photo.jpg',
      type: 'image/jpeg',
      size: sample.jpeg({ width: 40, height: 30 }).length,
      width: 40,
      height: 30,
      description: '',
      translations: {},
      added: { at: expect.any(String), by: expect.objectContaining({ name: 'Sam' }) },
    })
    expect(await opens(world, sam, found.id)).toBe(true)
    const got = await content(world, sam, found.id)
    expect(Buffer.from(await got.arrayBuffer())).toEqual(sample.jpeg({ width: 40, height: 30 }))
    await closedTo(world, [ed, world.vi, world.boss, world.none], found.id)
    expect(await actions(db())).toEqual(['file_added'])
  })

  test('nothing that is refused stays anywhere', async () => {
    const world = await setUp(db())
    const folder = places(folderOf(world.tools))
    const tries: [string, Buffer | string, number, string][] = [
      ['a.exe', 'hello', 400, 'file_unsafe'],
      ['a.png', sample.exe(), 400, 'file_unsafe'],
      ['a.svg', sample.svg(), 400, 'file_unsafe'],
      ['a.txt', sample.html(), 400, 'file_unsafe'],
      ['a.txt', sample.script(), 400, 'file_unsafe'],
      ['a.docx', sample.docxWithMacros(), 400, 'file_unsafe'],
      ['a.png', 'hello', 400, 'file_disguised'],
      ['a.pdf', sample.png(), 400, 'file_disguised'],
      ['a.txt', '', 400, 'file_empty'],
      ['a.txt', Buffer.alloc(1024 * 1024 + 1, 97), 413, 'too_large'],
    ]
    for (const [name, data, status, code] of tries) {
      const { json, status: got } = await tryUpload(world, world.sam, name, data)
      expect([name, got, json.errors[0].code]).toEqual([name, status, code])
      expect(json.errors[0].field).toBe('file')
    }
    expect(await rows(db())).toEqual([])
    expect(await actions(db())).toEqual([])
    expect(readdirSync(folder.uploads)).toEqual([])
    expect(existsSync(folder.files) ? readdirSync(folder.files) : []).toEqual([])
  })

  test('has a limit, said in megabytes, with or without being told the length first', async () => {
    const world = await setUp(db())
    const exactly = Buffer.alloc(1024 * 1024, 97)
    expect((await upload(world, world.sam, 'full.bin', exactly)).size).toBe(1024 * 1024)

    const over = Buffer.alloc(1024 * 1024 + 1, 97)
    const lengths: Record<string, string>[] = [{ 'content-length': String(over.length) }, {}]
    for (const headers of lengths) {
      const answer = await send(world, world.sam, 'POST', '/files?name=big.bin', over, headers)
      expect(answer.status).toBe(413)
      expect((await asJson(answer)).errors).toEqual([expect.objectContaining({ code: 'too_large', most: 1 })])
    }
    // A stream has no length, and a lie about it counts for nothing.
    const stream = new ReadableStream({
      start(each) {
        each.enqueue(new Uint8Array(1024 * 600))
        each.enqueue(new Uint8Array(1024 * 600))
        each.close()
      },
    })
    const streamed = await send(world, world.sam, 'POST', '/files?name=big.bin', stream)
    expect(streamed.status).toBe(413)
    const lied = await send(world, world.sam, 'POST', '/files?name=big.bin', over, { 'content-length': '10' })
    expect([201, 413, 400]).toContain(lied.status)
    expect((await rows(db())).map(each => each.name)).toEqual(['full.bin'])
    expect(readdirSync(places(folderOf(world.tools)).uploads)).toEqual([])
  })

  test('is for those who can change at least one type, and for nobody else', async () => {
    const world = await setUp(db())
    for (const who of [world.vi, world.none, world.vaultOnly]) {
      const { status, json } = await tryUpload(world, who, 'a.txt', 'hello')
      expect([status, json.errors[0].code]).toEqual([403, 'not_allowed'])
    }
    for (const who of [world.ed, world.keeper, world.peek, world.boss, world.purger, world.sam])
      expect((await tryUpload(world, who, 'a.txt', 'hello')).status).toBe(201)
    // Changing only the vault is enough.
    const vaultEditor = await world.add('Vee', { ...viewer, types: { [world.vault.id]: 'edit' } })
    expect((await tryUpload(world, vaultEditor, 'a.txt', 'hello')).status).toBe(201)
    const stranger = await send(world, { cookies: new Map() } as Browser, 'POST', '/files?name=a.txt', 'hello')
    expect(stranger.status).toBe(401)
    expect(await rows(db())).toHaveLength(7)
  })

  test('is only asked for in the right way', async () => {
    const world = await setUp(db())
    for (const [path, code] of [
      ['/files', 'required name'],
      ['/files?name=', 'required name'],
      ['/files?name=a&other=1', 'unknown_name other'],
      [`/files?name=${'x'.repeat(1001)}`, 'invalid_value name'],
    ] as const) {
      const answer = await send(world, world.sam, 'POST', path, 'hello')
      const { code: got, field } = (await asJson(answer)).errors[0]
      expect([answer.status, `${got} ${field}`]).toEqual([400, code])
    }
    expect((await send(world, world.sam, 'POST', '/files?name=a.txt')).status).toBe(400)
    expect(await rows(db())).toEqual([])
  })

  test('is called by a name that is safe to show, and always has one', async () => {
    const world = await setUp(db())
    const names: [string, string][] = [
      ['../../etc/passwd', 'passwd'],
      ['C:\\Users\\Sam\\notes.txt', 'notes.txt'],
      ['evil\u202Egpj.txt', 'evilgpj.txt'],
      ['a\r\nb.txt', 'ab.txt'],
      ['"quoted".txt', '-quoted-.txt'],
      ['...', 'file'],
      ['caf\u00e9.txt', 'caf\u00e9.txt'],
    ]
    for (const [asked, shown] of names) expect((await upload(world, world.sam, asked, 'hello')).name).toBe(shown)
  })
})

onBothEngines('who can open a file', db => {
  test('whoever can see an entry that uses it, in a field that is shown', async () => {
    const world = await setUp(db())
    const { sam, ed, vi, peek, keeper, boss, purger, docsOnly, vaultOnly, none } = world
    const file = await put(world, ed)
    expect(await opens(world, sam, file)).toBe(false)
    const entry = await makeEntry(ed, world.docs, { photos: [file] })
    for (const each of [sam, ed, vi, peek, keeper, boss, purger, docsOnly])
      expect(await opens(world, each, file)).toBe(true)
    await closedTo(world, [vaultOnly, none], file)

    // Hiding the field hides the file, from everyone. It comes back with the field.
    await hide(sam, world.docs, 'Photos', true)
    await closedTo(world, [sam, ed, vi, peek, keeper, boss], file)
    expect((await look(sam, entry)).files).toEqual([])
    await hide(sam, world.docs, 'Photos', false)
    for (const each of [sam, ed, vi]) expect(await opens(world, each, file)).toBe(true)
    expect((await look(vi, entry)).files.map(each => each.id)).toEqual([file])
  })

  test('only by those who can see the type that has the entry', async () => {
    const world = await setUp(db())
    const { sam, ed, vi, peek, keeper, boss, docsOnly, vaultOnly, none } = world
    const file = await put(world, keeper)
    const entry = await makeEntry(keeper, world.vault, { papers: [file] })
    for (const each of [sam, keeper, peek, vaultOnly]) expect(await opens(world, each, file)).toBe(true)
    await closedTo(world, [ed, vi, boss, docsOnly, none], file)
    expect((await info(world, vaultOnly, file)).json.canChange).toBe(false)
    const before = (await info(world, vaultOnly, file)).json

    // Using it somewhere else as well lets that other place see it, and tells everyone else nothing more.
    const there = await makeEntry(sam, world.docs, { photos: [file] })
    expect(await opens(world, ed, file)).toBe(true)
    const seen = (await info(world, ed, file)).json
    expect(seen.uses).toEqual([expect.objectContaining({ id: there.id, fields: ['Photos'], inNotes: false })])
    expect(seen.entries).toBe(1)
    const whole = (await info(world, sam, file)).json
    expect(whole.entries).toBe(2)
    expect(whole.uses.map(each => each.id).sort()).toEqual([entry.id, there.id].sort())
    // The one who sees only the vault is told of the vault, exactly as before anything else used it.
    expect((await info(world, vaultOnly, file)).json).toEqual(before)
    expect(JSON.stringify(seen)).not.toContain(entry.id)
  })

  test('in the trash only by those who can bring it back', async () => {
    const world = await setUp(db())
    const { sam, ed, vi, peek, boss, vaultOnly } = world
    const file = await put(world, ed)
    const entry = await makeEntry(ed, world.docs, { photos: [file] })
    expect((await trash(ed, entry)).status).toBe(204)
    for (const each of [sam, ed, peek, boss]) expect(await opens(world, each, file)).toBe(true)
    await closedTo(world, [vi, vaultOnly], file)
    expect((await info(world, ed, file)).json.uses[0]).toMatchObject({ id: entry.id })
    expect((await restore(ed, entry)).status).toBe(204)
    expect(await opens(world, vi, file)).toBe(true)
  })

  test('in a note, until the note is removed', async () => {
    const world = await setUp(db())
    const { sam, ed, vi, boss, none } = world
    const file = await put(world, ed, 'a.png', sample.png())
    const entry = await makeEntry(ed, world.docs, {})
    const said = await note(ed, entry, { text: `Look ${picture(file)}` })
    expect(said.text).toContain(file)
    for (const each of [sam, ed, vi, boss]) expect(await opens(world, each, file)).toBe(true)
    await closedTo(world, [none], file)
    expect((await logOf(vi, entry)).files.map(each => each.id)).toEqual([file])
    expect((await info(world, vi, file)).json.uses).toEqual([
      expect.objectContaining({ id: entry.id, inNotes: true, fields: [] }),
    ])

    expect((await ed.ask('DELETE', `/entries/${entry.id}/log/${said.id}`)).status).toBe(200)
    await closedTo(world, [vi, none], file)
    for (const each of [sam, ed]) expect(await opens(world, each, file)).toBe(true)
    expect((await logOf(vi, entry)).files).toEqual([])
    expect((await logOf(ed, entry)).files.map(each => each.id)).toEqual([file])
    expect((await ed.ask('POST', `/entries/${entry.id}/log/${said.id}/restore`)).status).toBe(200)
    expect(await opens(world, vi, file)).toBe(true)
  })

  test('in what a running field said, until it is removed from the log', async () => {
    const world = await setUp(db())
    const { sam, ed, vi } = world
    const [one, two] = [await put(world, ed, 'one.txt'), await put(world, ed, 'two.txt')]
    const entry = await makeEntry(ed, world.docs, { scans: [one] })
    const item = await note(ed, entry, { field: 'scans', value: [two] })
    const now = await look(vi, entry)
    expect(now.values.scans).toEqual([two])
    expect(now.files.map(each => each.id).sort()).toEqual([two])
    // The first is only in the log now, and anyone who sees that may open it.
    expect(await opens(world, vi, one)).toBe(true)
    expect((await logOf(vi, entry, 'field=scans')).files.map(each => each.id).sort()).toEqual([one, two].sort())

    await ed.ask('DELETE', `/entries/${entry.id}/log/${item.id}`)
    expect((await look(vi, entry)).values.scans).toEqual([one])
    // The newest is only in the log for editors now, and the value of the entry is the other.
    expect(await opens(world, vi, two)).toBe(false)
    expect(await opens(world, ed, two)).toBe(true)
    expect(await opens(world, sam, two)).toBe(true)
    expect(await opens(world, vi, one)).toBe(true)
    await ed.ask('POST', `/entries/${entry.id}/log/${item.id}/restore`)
    expect((await look(vi, entry)).values.scans).toEqual([two])
    expect(await opens(world, vi, two)).toBe(true)
  })

  test('whoever took it out of its last place, and whoever added it, and nobody else', async () => {
    const world = await setUp(db())
    const { sam, ed, vi, peek, keeper } = world
    const file = await put(world, ed)
    const first = await makeEntry(ed, world.docs, { photos: [file] })
    expect(await opens(world, vi, file)).toBe(true)

    // Someone else uses it as well, and takes it out while still working on the same. No version has it then.
    const other = await makeEntry(peek, world.docs, { name: 'Two', photos: [file] })
    await edit(ed, first, { values: { photos: [] } })
    expect(await opens(world, vi, file)).toBe(true)
    expect((await edit(peek, other, { values: { photos: [] } })).values).toEqual({ name: 'Two' })
    for (const each of [ed, peek]) expect(await opens(world, each, file)).toBe(true)
    await closedTo(world, [sam, vi, keeper], file)
    const lone = (await info(world, peek, file)).json
    expect(lone).toMatchObject({ uses: [], entries: 0, canChange: true })

    // Where it is put back, everyone sees it again. The next to take it out has it then.
    const third = await makeEntry(peek, world.docs, { name: 'Three', photos: [file] })
    expect(await opens(world, vi, file)).toBe(true)
    await edit(peek, third, { values: { photos: [] } })
    const fourth = await makeEntry(ed, world.docs, { name: 'Four', photos: [file] })
    const fifth = await makeEntry(keeper, world.docs, { name: 'Five', photos: [file] })
    await edit(ed, fourth, { values: { photos: [] } })
    await edit(keeper, fifth, { values: { photos: [] } })
    await closedTo(world, [sam, vi, peek], file)
    for (const each of [ed, keeper]) expect(await opens(world, each, file)).toBe(true)
  })

  test('everyone who can edit an entry, if only an earlier version of it has the file', async () => {
    const world = await setUp(db())
    const { sam, ed, vi, peek, keeper, none } = world
    const file = await put(world, ed)
    const entry = await makeEntry(ed, world.docs, { photos: [file] })
    await edit(peek, entry, { values: { photos: [] } })
    for (const each of [sam, ed, peek, keeper]) expect(await opens(world, each, file)).toBe(true)
    await closedTo(world, [vi, none], file)
    expect((await row(db(), file))?.remove_at).toBeNull()
    const found = (await info(world, peek, file)).json
    expect(found).toMatchObject({ entries: 1, canChange: true })
    expect(found.uses).toMatchObject([{ id: entry.id, fields: [], inNotes: false, isPast: true }])

    // Once the entry has it again, everyone who sees the entry can open it.
    await edit(keeper, await look(keeper, entry), { values: { photos: [file] } })
    expect(await opens(world, vi, file)).toBe(true)
    expect((await info(world, vi, file)).json.uses).toMatchObject([{ fields: ['Photos'], isPast: false }])
  })
})

onBothEngines('attaching files', db => {
  test('is refused for a file that the person could not open themselves, and nothing changes', async () => {
    const world = await setUp(db())
    const { sam, ed, vi, peek, keeper, docsOnly } = world
    const strangers = await put(world, sam)
    const inVault = await put(world, keeper)
    await makeEntry(keeper, world.vault, { papers: [inVault] })
    const old = await put(world, ed)
    await makeEntry(ed, world.docs, { old: [old] })
    await hide(sam, world.docs, 'Old', true)
    const trashed = await put(world, keeper)
    await trash(keeper, await makeEntry(keeper, world.vault, { papers: [trashed] }))
    const entry = await makeEntry(ed, world.docs, {})
    const unknown = newId()

    const tries: [Browser, string][] = [
      [ed, strangers],
      [docsOnly, inVault],
      [ed, inVault],
      [ed, old],
      [sam, old],
      [peek, trashed],
      [ed, unknown],
    ]
    for (const [who, file] of tries) {
      const now = await look(who, entry)
      const refused = await change(who, now, { values: { photos: [file] } })
      expect([file, refused.status, refused.codes]).toEqual([file, 400, ['invalid_value values.photos']])
      const extra = await change(who, now, { extra: [{ name: 'More', kind: 'file', value: [file] }] })
      expect([file, extra.status, extra.codes]).toEqual([file, 400, ['invalid_value extra.0.value']])
      const running = await who.ask('POST', `/entries/${entry.id}/log`, { field: 'scans', value: [file] })
      expect([file, running.status, running.codes]).toEqual([file, 400, ['invalid_value value']])
      const made = await who.ask('POST', '/entries', { type: world.docs.id, values: { name: 'X', cover: [file] } })
      expect([file, made.codes]).toEqual([file, ['invalid_value values.cover']])
    }
    expect(await look(ed, entry)).toEqual(entry)
    expect((await logOf(ed, entry)).items).toEqual([])
    await closedTo(world, [vi], strangers)
    // Those who may open it can use it, which lets others open it as well.
    await edit(keeper, await look(keeper, entry), { values: { photos: [inVault] } })
    expect(await opens(world, vi, inVault)).toBe(true)
  })

  test('is checked for how many, and for what is sent', async () => {
    const world = await setUp(db())
    const { ed } = world
    const [one, two] = [await put(world, ed, 'one.txt'), await put(world, ed, 'two.txt')]
    const entry = await makeEntry(ed, world.docs, {})
    const wrong = async (values: object) => (await change(ed, entry, { values })).codes
    expect(await wrong({ cover: [one, two] })).toEqual(['invalid_value values.cover'])
    expect(await wrong({ photos: 5 })).toEqual(['invalid_value values.photos'])
    expect(await wrong({ photos: [5] })).toEqual(['invalid_value values.photos'])
    expect(await wrong({ photos: [[one]] })).toEqual(['invalid_value values.photos'])
    expect(await wrong({ photos: { id: one } })).toEqual(['invalid_value values.photos'])
    expect(await wrong({ photos: [one, 'x'] })).toEqual(['invalid_value values.photos'])
    expect(await wrong({ photos: [`${one}/../x`] })).toEqual(['invalid_value values.photos'])
    const many = []
    for (let i = 0; i < 101; i++) many.push(newId())
    expect(await wrong({ photos: many })).toEqual(['invalid_value values.photos', 'invalid_value values.photos'])

    // One alone, or the same twice, or none, or in a different order.
    expect((await edit(ed, entry, { values: { cover: one } })).values.cover).toEqual([one])
    expect((await edit(ed, await look(ed, entry), { values: { photos: [two, one, two] } })).values.photos).toEqual([
      two,
      one,
    ])
    expect((await edit(ed, await look(ed, entry), { values: { photos: [one, two] } })).values.photos).toEqual([
      one,
      two,
    ])
    expect((await look(ed, entry)).files.map(each => each.id).sort()).toEqual([one, two].sort())
    const empty = await edit(ed, await look(ed, entry), { values: { photos: null, cover: [] } })
    expect(empty.values).toEqual({ name: 'One' })
    expect(empty.files).toEqual([])
  })

  test('is a use of the file by an entry, so the file stays as long as it is there', async () => {
    const world = await setUp(db())
    const { ed } = world
    const file = await put(world, ed)
    const [a, b] = [
      await makeEntry(ed, world.docs, { photos: [file] }),
      await makeEntry(ed, world.docs, { cover: file }),
    ]
    expect((await row(db(), file))?.remove_at).toBeNull()
    await edit(ed, a, { values: { photos: [] } })
    expect((await row(db(), file))?.remove_at).toBeNull()
    await edit(ed, b, { values: { cover: [] } })
    const waiting = await row(db(), file)
    expect(Date.parse(waiting!.remove_at!) - Date.now()).toBeGreaterThan(29.9 * day)
    expect(Date.parse(waiting!.remove_at!) - Date.now()).toBeLessThan(30.1 * day)
    expect(waiting!.let_go_by).toBe(world.ed.id)
    await edit(ed, await look(ed, b), { values: { cover: [file] } })
    expect(await row(db(), file)).toMatchObject({ remove_at: null, let_go_by: null })
  })

  test('in a text, only counts for a file that the writer could open', async () => {
    const world = await setUp(db())
    const { sam, ed, vi, peek, keeper } = world
    const theirs = await put(world, sam, 'theirs.png', sample.png())
    const mine = await put(world, ed, 'mine.png', sample.png())
    const entry = await makeEntry(ed, world.docs, {
      body: `${picture(theirs)} and ${link(mine)} and ${picture(newId())}`,
    })
    // The text says what it said, but only a file that the writer could open is used by it.
    expect((await look(ed, entry)).values.body).toContain(theirs)
    expect((await look(vi, entry)).files.map(each => each.id)).toEqual([mine])
    expect(await opens(world, vi, mine)).toBe(true)
    await closedTo(world, [vi, peek, keeper], theirs)
    expect(await opens(world, sam, theirs)).toBe(true)

    // Saving it again, and by someone else, changes nothing.
    await edit(peek, await look(peek, entry), { values: { body: (await look(peek, entry)).values.body } })
    await edit(ed, await look(ed, entry), { values: { name: 'Two', body: (await look(ed, entry)).values.body } })
    await closedTo(world, [vi, peek, keeper], theirs)

    // The same in a note, and when a note is corrected.
    const said = await note(ed, entry, { text: `Look ${picture(theirs)}` })
    await closedTo(world, [vi, peek], theirs)
    expect((await logOf(vi, entry)).files).toEqual([])
    const fixed = await ed.ask('PATCH', `/entries/${entry.id}/log/${said.id}`, {
      marker: said.marker,
      text: `Again ${link(theirs)}`,
    })
    expect(fixed.status).toBe(200)
    await closedTo(world, [vi, peek], theirs)
    expect((await logOf(vi, entry)).files).toEqual([])

    // Once it is used by someone who could open it, the text of anyone can use it too, when it is saved again.
    const real = await makeEntry(sam, world.docs, { photos: [theirs] })
    for (const each of [vi, peek]) expect(await opens(world, each, theirs)).toBe(true)
    await edit(sam, real, { values: { photos: [] } })
    await closedTo(world, [vi, peek], theirs)
  })

  test('in a text, does not let anyone open a file after the field is converted, hidden or shown', async () => {
    const world = await setUp(db())
    const { sam, ed, vi, boss } = world
    const theirs = await put(world, sam, 'theirs.png', sample.png())
    const mine = await put(world, ed, 'mine.png', sample.png())
    const text = `${picture(theirs)} ${picture(mine)}`
    const entry = await makeEntry(ed, world.docs, { body: text, memo: text })
    expect((await look(vi, entry)).files.map(each => each.id)).toEqual([mine])
    const convert = async (name: string, kind: string) => {
      const marker = (await sam.ask('GET', `/types/${world.docs.id}`)).json.marker
      const id = field(world.docs, name).id
      const done = await sam.ask('POST', `/types/${world.docs.id}/fields/${id}/convert`, { kind, marker, apply: true })
      expect([name, kind, done.status]).toEqual([name, kind, 200])
    }

    // Plain text that says the same is only text, also when it becomes formatted text.
    await convert('Memo', 'rich_text')
    expect((await look(vi, entry)).files.map(each => each.id)).toEqual([mine])
    await closedTo(world, [vi, boss], theirs)
    // And formatted text that is made plain no longer uses anything.
    await convert('Body', 'long_text')
    await closedTo(world, [vi, boss], theirs)
    await closedTo(world, [vi, boss], mine)
    // What was in the text and was never used, is still only for the one who added it.
    expect(await opens(world, sam, theirs)).toBe(true)
    expect((await row(db(), theirs))?.remove_at).not.toBeNull()
    expect((await look(vi, entry)).files).toEqual([])
    await convert('Body', 'rich_text')
    await closedTo(world, [vi, boss], theirs)
    await closedTo(world, [vi, boss], mine)
    await edit(ed, await look(ed, entry), { values: { body: 'new' } })

    await hide(sam, world.docs, 'Body', true)
    await hide(sam, world.docs, 'Body', false)
    await hide(sam, world.docs, 'Memo', true)
    await hide(sam, world.docs, 'Memo', false)
    await closedTo(world, [vi, boss], theirs)
  })

  test('in fields of an entry of its own, also when they become fields of the type', async () => {
    const world = await setUp(db())
    const { sam, ed, vi, docsOnly } = world
    const [mine, theirs] = [await put(world, ed), await put(world, sam)]
    const extra = (value: unknown) => [{ name: 'Extras', kind: 'file', value }]
    const refused = await ed.ask('POST', '/entries', {
      type: world.docs.id,
      values: { name: 'A' },
      extra: extra([theirs]),
    })
    expect(refused.codes).toEqual(['invalid_value extra.0.value'])
    const entry = await makeEntry(ed, world.docs, {}, { extra: extra([mine]) })
    expect(entry.extra[0]).toMatchObject({ name: 'Extras', kind: 'file', value: [mine] })
    expect(entry.files.map(each => each.id)).toEqual([mine])
    expect(await opens(world, vi, mine)).toBe(true)
    await closedTo(world, [docsOnly], theirs)

    const adopted = await sam.ask('POST', `/types/${world.docs.id}/extra-fields/adopt`, {
      ref: `extra:file:extras`,
      marker: (await sam.ask('GET', `/types/${world.docs.id}`)).json.marker,
    })
    expect([adopted.status, adopted.codes]).toEqual([200, []])
    const now = await look(vi, entry)
    expect(now.extra).toEqual([])
    expect(now.values.extras).toEqual([mine])
    expect(now.files.map(each => each.id)).toEqual([mine])
    expect(await opens(world, vi, mine)).toBe(true)
    await closedTo(world, [vi], theirs)
    // And now it is a field that can be hidden.
    await hide(sam, (await sam.ask('GET', `/types/${world.docs.id}`)).json, 'Extras', true)
    await closedTo(world, [vi, sam], mine)
  })

  test('in a note, can still be opened by what a corrected note said before', async () => {
    const world = await setUp(db())
    const { ed, vi, sam } = world
    const file = await put(world, ed, 'a.png', sample.png())
    const entry = await makeEntry(ed, world.docs, {})
    const first = await note(ed, entry, { text: `Look ${picture(file)}` })
    const fixed = (
      await ed.ask('PATCH', `/entries/${entry.id}/log/${first.id}`, { marker: first.marker, text: 'Never mind' })
    ).json as LogItem
    expect(fixed.text).toBe('Never mind')
    expect((await row(db(), file))?.remove_at).toBeNull()
    expect(await opens(world, vi, file)).toBe(true)
    expect((await logOf(vi, entry)).files.map(each => each.id)).toEqual([file])
    expect(fixed.earlier[0]!.text).toContain(file)
    // A file that is in nothing but a removed note, is still only for editors.
    await ed.ask('DELETE', `/entries/${entry.id}/log/${first.id}`)
    await closedTo(world, [vi], file)
    expect(await opens(world, sam, file)).toBe(true)
    // And is gone for good with the note.
    expect((await sam.ask('POST', `/entries/${entry.id}/log/${first.id}/delete-for-good`)).status).toBe(204)
    expect(await row(db(), file)).toBeUndefined()
    expect(await world.tools.files.open(file)).toBeUndefined()
  })
})

const there = async (world: World, id: string) => (await world.tools.files.open(id)) !== undefined

onBothEngines('how long files stay', db => {
  test('a file that nothing uses goes after 30 days, with what it was kept in', async () => {
    const world = await setUp(db())
    const { ed } = world
    const [lonely, used] = [await put(world, ed, 'a.txt'), await put(world, ed, 'b.txt')]
    await makeEntry(ed, world.docs, { photos: [used] })
    expect(await removeUnused(db(), world.tools.files)).toBeUndefined()
    expect(await rows(db())).toHaveLength(2)

    await wait(db(), lonely, 29)
    await removeUnused(db(), world.tools.files)
    expect(await row(db(), lonely)).toBeDefined()
    expect(await there(world, lonely)).toBe(true)

    // Once the time is up it is gone for everyone, also before it is deleted.
    await wait(db(), lonely, -0.001)
    await closedTo(world, [ed, world.sam], lonely)
    expect(await there(world, lonely)).toBe(true)
    await removeUnused(db(), world.tools.files)
    expect(await row(db(), lonely)).toBeUndefined()
    expect(await there(world, lonely)).toBe(false)
    expect(await there(world, used)).toBe(true)
    // Whatever the time says, what is used stays.
    await wait(db(), used, -5)
    await removeUnused(db(), world.tools.files)
    expect(await row(db(), used)).toBeDefined()
    expect(await there(world, used)).toBe(true)
  })

  test('a file that is used somewhere else stays when one of its places is deleted for good', async () => {
    const world = await setUp(db())
    const { sam, ed, vi } = world
    const file = await put(world, ed)
    const [a, b] = [
      await makeEntry(ed, world.docs, { photos: [file] }),
      await makeEntry(ed, world.docs, { cover: file }),
    ]
    await note(ed, b, { text: picture(file) })
    for (const entry of [a, b]) await trash(ed, entry)
    expect((await forGood(sam, a)).status).toBe(204)
    expect(await there(world, file)).toBe(true)
    expect(await row(db(), file)).toMatchObject({ remove_at: null })
    await restore(sam, b)
    expect(await opens(world, vi, file)).toBe(true)

    // The note and the field are the last two. Neither alone takes the file.
    await trash(ed, b)
    expect((await forGood(sam, b)).status).toBe(204)
    expect(await row(db(), file)).toBeUndefined()
    expect(await there(world, file)).toBe(false)
  })

  test('is deleted at once, with its bytes, when its last place is deleted for good', async () => {
    const world = await setUp(db())
    const { sam, ed } = world
    const gone = async (...ids: string[]) => {
      for (const id of ids) {
        expect([id, await row(db(), id)]).toEqual([id, undefined])
        expect([id, await there(world, id)]).toEqual([id, false])
      }
    }
    // An entry with fields, a note, and a running field.
    const [a, b, c, d] = [
      await put(world, ed, 'a'),
      await put(world, ed, 'b'),
      await put(world, ed, 'c'),
      await put(world, ed, 'd'),
    ]
    const entry = await makeEntry(
      ed,
      world.docs,
      { photos: [a], body: picture(b), scans: [c] },
      { extra: [{ name: 'More', kind: 'file', value: [d] }] },
    )
    const again = await note(ed, entry, { text: picture(d) })
    await trash(ed, entry)
    expect(await there(world, a)).toBe(true)
    await forGood(sam, entry)
    await gone(a, b, c, d)
    void again

    // A note.
    const e = await put(world, ed, 'e')
    const other = await makeEntry(ed, world.docs, {})
    const item = await note(ed, other, { text: picture(e) })
    expect(await there(world, e)).toBe(true)
    await ed.ask('DELETE', `/entries/${other.id}/log/${item.id}`)
    expect(await there(world, e)).toBe(true)
    await sam.ask('POST', `/entries/${other.id}/log/${item.id}/delete-for-good`)
    await gone(e)

    // A field that was removed from the type.
    const f = await put(world, ed, 'f')
    const [g, h] = [await put(world, ed, 'g'), await put(world, ed, 'h')]
    const third = await makeEntry(ed, world.docs, { old: [f], scans: [g] })
    await note(ed, third, { field: 'scans', value: [h] })
    await hide(sam, world.docs, 'Old', true)
    await hide(sam, world.docs, 'Scans', true)
    const marker = (await sam.ask('GET', `/types/${world.docs.id}`)).json.marker
    const old = field(world.docs, 'Old').id
    const deleted = await sam.ask('DELETE', `/types/${world.docs.id}/fields/${old}?marker=${marker}`)
    expect(deleted.status).toBe(204)
    await gone(f)
    expect(await there(world, g)).toBe(true)
    const scans = field(world.docs, 'Scans').id
    const marker2 = (await sam.ask('GET', `/types/${world.docs.id}`)).json.marker
    expect((await sam.ask('DELETE', `/types/${world.docs.id}/fields/${scans}?marker=${marker2}`)).status).toBe(204)
    await gone(g, h)
  })

  test('is deleted when the trash is emptied by itself, with its bytes', async () => {
    const world = await setUp(db())
    const { ed } = world
    const file = await put(world, ed)
    const entry = await makeEntry(ed, world.docs, { photos: [file] })
    await trash(ed, entry)
    await db()
      .updateTable('entries')
      .set({ trashed_at: new Date(Date.now() - 31 * day).toISOString() })
      .execute()
    await emptyTrash(world.tools.files).run(db(), undefined)
    expect(await db().selectFrom('entries').select('id').execute()).toEqual([])
    expect(await opens(world, ed, file)).toBe(false)
    expect(await there(world, file)).toBe(false)
  })

  test('stays when only an earlier version of a corrected note has it, until that note is deleted', async () => {
    const world = await setUp(db())
    const { sam, ed, vi } = world
    const file = await put(world, ed, 'a.png', sample.png())
    const entry = await makeEntry(ed, world.docs, {})
    const first = await note(ed, entry, { text: picture(file) })
    const fixed = await ed.ask('PATCH', `/entries/${entry.id}/log/${first.id}`, {
      marker: first.marker,
      text: 'Nothing',
    })
    expect(fixed.json.text).toBe('Nothing')
    expect(await row(db(), file)).toMatchObject({ remove_at: null })
    expect(await db().selectFrom('log_files').select(['earlier']).execute()).toEqual([{ earlier: 1 }])
    await removeUnused(db(), world.tools.files)
    expect(await opens(world, vi, file)).toBe(true)
    // A later correction that brings it back, and another that drops it again, change nothing of that.
    const back = await ed.ask('PATCH', `/entries/${entry.id}/log/${first.id}`, {
      marker: fixed.json.marker,
      text: link(file),
    })
    expect(back.status).toBe(200)
    expect(await db().selectFrom('log_files').select(['earlier']).execute()).toEqual([{ earlier: 0 }])
    const away = await ed.ask('PATCH', `/entries/${entry.id}/log/${first.id}`, {
      marker: back.json.marker,
      text: 'Gone',
    })
    expect(await db().selectFrom('log_files').select(['earlier']).execute()).toEqual([{ earlier: 1 }])
    expect(away.json.earlier).toHaveLength(3)
    await sam.ask('DELETE', `/entries/${entry.id}/log/${first.id}`)
    await sam.ask('POST', `/entries/${entry.id}/log/${first.id}/delete-for-good`)
    expect(await row(db(), file)).toBeUndefined()
  })

  test('is taken out of everything when it is deleted for good, by someone who may change all of it', async () => {
    const world = await setUp(db())
    const { sam, ed, vi, peek, purger, boss } = world
    const reader = await world.add('Reader', { ...editor, permissions: ['purge'], types: { [world.vault.id]: 'view' } })
    const file = await put(world, ed)
    const entry = await makeEntry(ed, world.docs, { photos: [file], cover: file, body: picture(file) })
    const said = await note(ed, entry, { text: link(file) })
    const scans = await note(ed, entry, { field: 'scans', value: [file] })
    const before = await look(ed, entry)
    expect(before.files).toHaveLength(1)

    // Everyone needs the permission, even the one who added it.
    for (const who of [ed, vi, peek])
      expect((await send(world, who, 'POST', `/files/${file}/delete-for-good`)).status).toBe(403)
    expect((await send(world, purger, 'POST', `/files/${newId()}/delete-for-good`)).status).toBe(404)
    expect(await there(world, file)).toBe(true)

    // Also where this person can't see, there a change is not up to them.
    const keeperEntry = await makeEntry(world.keeper, world.vault, { papers: [file] })
    expect((await info(world, purger, file)).json).toMatchObject({ canDelete: false })
    const refused = await send(world, purger, 'POST', `/files/${file}/delete-for-good`)
    expect([refused.status, (await asJson(refused)).errors[0].code]).toEqual([409, 'file_in_use'])
    for (const who of [reader, boss]) {
      const answer = await send(world, who, 'POST', `/files/${file}/delete-for-good`)
      expect([answer.status, (await asJson(answer)).errors[0].code]).toEqual([409, 'file_in_use'])
    }
    expect(await there(world, file)).toBe(true)
    expect((await info(world, sam, file)).json.canDelete).toBe(true)
    await world.keeper.ask('DELETE', `/entries/${keeperEntry.id}`)
    await world.keeper.ask('POST', `/entries/${keeperEntry.id}/delete-for-good`).catch(() => {})
    await sam.ask('POST', `/entries/${keeperEntry.id}/delete-for-good`)

    expect((await info(world, purger, file)).json).toMatchObject({ canDelete: true, canChange: true })
    const done = await send(world, purger, 'POST', `/files/${file}/delete-for-good`)
    expect(done.status).toBe(204)
    expect(await row(db(), file)).toBeUndefined()
    expect(await there(world, file)).toBe(false)
    await closedTo(world, [sam, ed, vi, purger], file)
    const after = await look(vi, entry)
    // What a text says stays as it was, but leads nowhere.
    expect(after.values).toEqual({ name: 'One', body: picture(file) })
    expect(after.files).toEqual([])
    expect(after.marker).not.toBe(before.marker)
    const log = await logOf(vi, entry)
    expect(log.files).toEqual([])
    expect(log.items.map(each => each.id).sort()).toEqual([said.id, scans.id].sort())
    expect(log.items.find(each => each.id === scans.id)).not.toHaveProperty('value')
    expect(await actions(db())).toEqual(['file_added', 'file_deleted'])
  })
})

const patch = (world: World, who: Browser, id: string, body: object) =>
  send(world, who, 'PATCH', `/files/${id}`, JSON.stringify(body))

onBothEngines('changing a file', db => {
  test('changes its name, with the ending it has, and what is said about it', async () => {
    const world = await setUp(db())
    const { ed, vi, peek } = world
    const file = await put(world, ed, 'holiday.png', sample.png())
    await makeEntry(ed, world.docs, { photos: [file] })

    const changed = await patch(world, ed, file, { name: '  Beach  ', description: '  A beach at dawn ' })
    expect(changed.status).toBe(200)
    const now = (await asJson(changed)) as FileDetails
    expect(now).toMatchObject({ name: 'Beach.png', description: 'A beach at dawn', canChange: true })
    // Seen by everyone who can open it, and described in the entry too.
    expect((await info(world, vi, file)).json).toMatchObject({ name: 'Beach.png', canChange: false })
    expect((await look(vi, await makeEntry(ed, world.docs, { cover: file }))).files[0]).toMatchObject({
      name: 'Beach.png',
      description: 'A beach at dawn',
    })

    const names: [string, string][] = [
      ['Sunset.PNG', 'Sunset.PNG'],
      ['Sunset.jpg', 'Sunset.jpg.png'],
      ['run.exe', 'run.exe.png'],
      ['a/b\\c.svg', 'c.svg.png'],
      ['x.', 'x.png'],
      ['"q"\r\n.png', '-q-.png'],
      ['café', 'café.png'],
      ['y'.repeat(198), `${'y'.repeat(196)}.png`],
    ]
    for (const [asked, shown] of names) {
      await patch(world, peek, file, { name: 'start.png' })
      const { name } = (await asJson(await patch(world, peek, file, { name: asked }))) as FileDetails
      expect([asked, name]).toEqual([asked, shown])
    }
    expect((await info(world, ed, file)).json.description).toBe('A beach at dawn')
    await patch(world, ed, file, { description: '' })
    expect((await info(world, ed, file)).json.description).toBe('')
    const [first, ...rest] = await actions(db())
    expect(first).toBe('file_added')
    expect(new Set(rest)).toEqual(new Set(['file_changed']))
  })

  test('is only for those who can change one of the places that use it, and does nothing otherwise', async () => {
    const world = await setUp(db())
    const { ed, vi, none, keeper, peek, vaultOnly } = world
    const file = await put(world, ed, 'a.txt')
    // Not used by anything, it can be changed by the one who can open it.
    expect((await patch(world, ed, file, { name: 'b' })).status).toBe(200)
    expect((await patch(world, vi, file, { name: 'c' })).status).toBe(404)
    await makeEntry(ed, world.docs, { photos: [file] })
    const vault = await makeEntry(keeper, world.vault, { papers: [file] })
    for (const who of [vi, vaultOnly]) {
      const answer = await patch(world, who, file, { name: 'c' })
      expect([answer.status, (await asJson(answer)).errors[0].code]).toEqual([403, 'not_allowed'])
    }
    // Peek can change docs, and sees the vault. One place is enough.
    expect((await patch(world, peek, file, { description: 'ok' })).status).toBe(200)
    expect((await patch(world, none, file, { name: 'x' })).status).toBe(404)
    // The vault is not seen by those who could change the others, but a file that is used there is not theirs.
    expect((await info(world, keeper, file)).json).toMatchObject({ name: 'b.txt', description: 'ok', canChange: true })
    expect(vault.id).toBeDefined()
  })

  test('is refused when what is sent is not right', async () => {
    const world = await setUp(db())
    const { ed } = world
    const file = await put(world, ed, 'a.txt')
    const bad: [object, string][] = [
      [{ name: '' }, 'required name'],
      [{ name: '   ' }, 'required name'],
      [{ name: 'x'.repeat(201) }, 'invalid_value name'],
      [{ description: 'x'.repeat(2001) }, 'invalid_value description'],
      [{ name: 5 }, 'invalid_value name'],
      [{ size: 5 }, 'unknown_name size'],
      [{ type: 'text/html' }, 'unknown_name type'],
      [{ id: 'x' }, 'unknown_name id'],
    ]
    for (const [body, code] of bad) {
      const answer = await patch(world, ed, file, body)
      const { code: got, field } = (await asJson(answer)).errors[0]
      expect([JSON.stringify(body), answer.status, `${got} ${field}`]).toEqual([JSON.stringify(body), 400, code])
    }
    expect((await patch(world, ed, file, {})).status).toBe(200)
    const broken = await send(world, ed, 'PATCH', `/files/${file}`, '{')
    expect((await asJson(broken)).errors[0].code).toBe('invalid_json')
    expect((await info(world, ed, file)).json).toMatchObject({ name: 'a.txt', description: '' })
    expect(await actions(db())).toEqual(['file_added'])
  })

  test('can not be given a name that makes it look like something it is not', async () => {
    const world = await setUp(db())
    const { ed } = world
    // Something without an ending may be given one, but not one that runs.
    const file = await put(world, ed, 'README', 'hello')
    const answer = await patch(world, ed, file, { name: 'setup.exe' })
    expect(answer.status).toBe(400)
    expect(await asJson(answer)).toMatchObject({ errors: [{ code: 'file_unsafe' }] })
    expect(await row(db(), file)).toMatchObject({ name: 'README' })
  })
})

const strict =
  "default-src 'none'; img-src 'self'; media-src 'self'; object-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'"
const body = async (answer: Response) => Buffer.from(await answer.arrayBuffer())
/** A file with content that is easy to tell the parts of. */
const counting = () => Buffer.from(Array.from({ length: 5000 }, (_, i) => i % 251))

onBothEngines('sending a file', db => {
  test('shows pictures, sound, video and documents in a page, and lets everything else only be saved', async () => {
    const world = await setUp(db())
    const { ed, vi } = world
    const cases: [string, Buffer, string, 'inline' | 'attachment'][] = [
      ['a.jpg', sample.jpeg(), 'image/jpeg', 'inline'],
      ['a.png', sample.png(), 'image/png', 'inline'],
      ['a.gif', sample.gif(), 'image/gif', 'inline'],
      ['a.webp', sample.webp(), 'image/webp', 'inline'],
      ['a.avif', sample.avif(), 'image/avif', 'inline'],
      ['a.mp3', sample.mp3(), 'audio/mpeg', 'inline'],
      ['a.m4a', sample.m4a(), 'audio/mp4', 'inline'],
      ['a.wav', sample.wav(), 'audio/wav', 'inline'],
      ['a.mp4', sample.mp4(), 'video/mp4', 'inline'],
      ['a.mov', sample.mov(), 'video/quicktime', 'inline'],
      ['a.webm', sample.webm(), 'video/webm', 'inline'],
      ['a.pdf', sample.pdf(), 'application/pdf', 'inline'],
      ['a.heic', sample.boxes('heic', 'mif1'), 'application/octet-stream', 'attachment'],
      ['a.txt', sample.text(), 'application/octet-stream', 'attachment'],
      ['a.csv', sample.text('a,b'), 'application/octet-stream', 'attachment'],
      ['a.json', sample.text('{"a":1}'), 'application/octet-stream', 'attachment'],
      ['a.docx', sample.docx(), 'application/octet-stream', 'attachment'],
      ['a.zip', sample.plainZip(), 'application/octet-stream', 'attachment'],
      ['a.rtf', sample.rtf(), 'application/octet-stream', 'attachment'],
      ['a.dat', sample.binary(), 'application/octet-stream', 'attachment'],
      ['noending', sample.text(), 'application/octet-stream', 'attachment'],
    ]
    for (const [name, data, type, how] of cases) {
      const file = await upload(world, ed, name, data)
      await makeEntry(ed, world.docs, { photos: [file.id] })
      const answer = await content(world, vi, file.id)
      expect([name, answer.status]).toEqual([name, 200])
      expect([name, answer.headers.get('content-type')]).toEqual([name, type])
      expect([name, answer.headers.get('content-disposition')?.split(';')[0]]).toEqual([name, how])
      expect(await body(answer)).toEqual(data)
      expect(answer.headers.get('content-length')).toBe(String(data.length))
      const forced = await content(world, vi, file.id, '?download')
      expect(forced.headers.get('content-disposition')?.split(';')[0]).toBe('attachment')
      expect(forced.headers.get('content-type')).toBe(type)
      expect((await content(world, vi, file.id, '?download=1')).headers.get('content-disposition')).toMatch(
        /^attachment/,
      )
      for (const each of [answer, forced]) {
        expect(each.headers.get('x-content-type-options')).toBe('nosniff')
        expect(each.headers.get('content-security-policy')).toBe(strict)
        expect(each.headers.get('cache-control')).toBe('private, no-cache')
        expect(each.headers.get('accept-ranges')).toBe('bytes')
        expect(each.headers.get('etag')).toMatch(/^"[0-9a-f]{64}"$/)
      }
    }
  })

  test('has a policy of its own, and the rest of the app keeps its own', async () => {
    const world = await setUp(db())
    const file = await put(world, world.ed, 'a.png', sample.png())
    const ok = await content(world, world.ed, file)
    const missing = await content(world, world.vi, file)
    expect(ok.headers.get('content-security-policy')).toBe(strict)
    expect(missing.status).toBe(404)
    expect(missing.headers.get('content-security-policy')).toBe(strict)
    expect(missing.headers.get('x-content-type-options')).toBe('nosniff')
    const others = [
      await send(world, world.ed, 'GET', `/files/${file}`),
      await send(world, world.ed, 'GET', '/session'),
    ]
    for (const each of others) {
      expect(each.headers.get('content-security-policy')).toContain("default-src 'self'")
      expect(each.headers.get('content-security-policy')).not.toContain("'none'; img-src")
    }
  })

  test('sends a part of it when asked, and says so when the part is not there', async () => {
    const world = await setUp(db())
    const { ed, vi } = world
    const data = counting()
    const file = await put(world, ed, 'a.mp3', Buffer.concat([sample.mp3(), data]))
    const all = Buffer.concat([sample.mp3(), data])
    await makeEntry(ed, world.docs, { photos: [file] })
    const size = all.length
    const parts: [string, number, number][] = [
      ['bytes=0-0', 0, 0],
      ['bytes=0-9', 0, 9],
      ['bytes=100-199', 100, 199],
      ['bytes=100-', 100, size - 1],
      ['bytes=-10', size - 10, size - 1],
      ['bytes=-1', size - 1, size - 1],
      ['bytes=-99999', 0, size - 1],
      ['bytes=0-99999', 0, size - 1],
      [`bytes=${size - 1}-${size + 50}`, size - 1, size - 1],
      [' bytes=3-4 ', 3, 4],
    ]
    for (const [header, from, to] of parts) {
      const answer = await content(world, vi, file, '', { range: header })
      expect([header, answer.status]).toEqual([header, 206])
      expect(answer.headers.get('content-range')).toBe(`bytes ${from}-${to}/${size}`)
      expect(answer.headers.get('content-length')).toBe(String(to - from + 1))
      expect(await body(answer)).toEqual(all.subarray(from, to + 1))
    }
    for (const header of [
      `bytes=${size}-`,
      `bytes=${size + 100}-${size + 200}`,
      'bytes=-0',
      'bytes=99999999999999999999-',
    ]) {
      const answer = await content(world, vi, file, '', { range: header })
      expect([header, answer.status, answer.headers.get('content-range')]).toEqual([header, 416, `bytes */${size}`])
      expect(await body(answer)).toEqual(Buffer.alloc(0))
    }
    // What is not a range of one part is ignored, and all is sent.
    for (const header of [
      'bytes=a-b',
      'bytes=5-2',
      'bytes=1-2,4-5',
      'items=0-1',
      'bytes=',
      'bytes=-',
      '0-5',
      'bytes=1--2',
    ]) {
      const answer = await content(world, vi, file, '', { range: header })
      expect([header, answer.status]).toEqual([header, 200])
      expect(await body(answer)).toEqual(all)
    }
  })

  test('is sent without its content when only asked about, and not again when the browser has it', async () => {
    const world = await setUp(db())
    const { ed, vi, none } = world
    const data = Buffer.concat([sample.png(), counting()])
    const file = await put(world, ed, 'a.png', data)
    await makeEntry(ed, world.docs, { photos: [file] })
    const first = await content(world, vi, file)
    const tag = first.headers.get('etag')!
    expect(tag).toBe(`"${(await row(db(), file))!.hash}"`)

    const head = await send(world, vi, 'HEAD', `/files/${file}/content`)
    expect(head.status).toBe(200)
    expect(head.headers.get('content-length')).toBe(String(data.length))
    expect(head.headers.get('content-type')).toBe('image/png')
    expect(head.headers.get('etag')).toBe(tag)
    expect(head.headers.get('content-security-policy')).toBe(strict)
    expect(await body(head)).toEqual(Buffer.alloc(0))
    const headPart = await send(world, vi, 'HEAD', `/files/${file}/content`, undefined, { range: 'bytes=0-9' })
    expect([headPart.status, headPart.headers.get('content-length')]).toEqual([206, '10'])

    for (const header of [tag, `W/${tag}`, `"other", ${tag}`]) {
      const again = await content(world, vi, file, '', { 'if-none-match': header })
      expect([header, again.status]).toEqual([header, 304])
      expect(await body(again)).toEqual(Buffer.alloc(0))
      expect(again.headers.get('etag')).toBe(tag)
      expect(again.headers.get('cache-control')).toBe('private, no-cache')
    }
    for (const header of ['"other"', '', 'x'])
      expect((await content(world, vi, file, '', { 'if-none-match': header })).status).toBe(200)

    // Asking again with what only those who can see it know, tells nothing to anyone else.
    for (const who of [none, await world.add('Someone', { ...viewer, usual: 'none' })]) {
      expect((await content(world, who, file, '', { 'if-none-match': tag })).status).toBe(404)
      expect((await send(world, who, 'HEAD', `/files/${file}/content`)).status).toBe(404)
      expect((await send(world, who, 'HEAD', `/files/${file}/content`, undefined, { range: 'bytes=0-1' })).status).toBe(
        404,
      )
    }
    // And it is asked again every time, so taking it out of the entry shuts the browser out as well.
    await trash(ed, (await world.sam.ask('GET', `/entries?type=${world.docs.id}`)).json.items[0])
    expect((await content(world, vi, file, '', { 'if-none-match': tag })).status).toBe(404)
    expect((await content(world, ed, file, '', { 'if-none-match': tag })).status).toBe(304)
  })

  test('sends a part only if the file is still the one the browser has a part of', async () => {
    const world = await setUp(db())
    const { ed, vi } = world
    const data = Buffer.concat([sample.mp3(), counting()])
    const file = await put(world, ed, 'a.mp3', data)
    await makeEntry(ed, world.docs, { photos: [file] })
    const tag = (await content(world, vi, file)).headers.get('etag')!
    const same = await content(world, vi, file, '', { range: 'bytes=0-9', 'if-range': tag })
    expect([same.status, (await body(same)).length]).toEqual([206, 10])
    for (const other of ['"someother"', 'Wed, 21 Oct 2015 07:28:00 GMT', 'x']) {
      const changed = await content(world, vi, file, '', { range: 'bytes=0-9', 'if-range': other })
      expect([other, changed.status]).toEqual([other, 200])
      expect(await body(changed)).toEqual(data)
    }
    // Without a range, there is nothing to decide.
    expect((await content(world, vi, file, '', { 'if-range': tag })).status).toBe(200)
  })

  test('can not be made to break its headers or to look like another kind of file, whatever it is called', async () => {
    const world = await setUp(db())
    const { ed, vi } = world
    const file = await put(world, ed, 'a.png', sample.png())
    await makeEntry(ed, world.docs, { photos: [file] })
    const names = [
      'plain.png',
      'caf\u00e9 cr\u00e8me.png',
      'with "quotes".png',
      "it's (1) *2*.png",
      '100%.png',
      'a;b,c=d.png',
      'back\\slash.png',
      'line\r\nbreak\nSet-Cookie: x=1.png',
      'evil\u202Egpj.png',
      '\u0645\u0644\u0641.png',
      '\u{1F4F7} photo.png',
      'tab\there.png',
      'x\u0000y.png',
      '\u00ff\u00fe.png',
      '..png',
      '-.png',
    ]
    for (const asked of names) {
      const changed = await patch(world, ed, file, { name: asked })
      expect([asked, changed.status]).toEqual([asked, 200])
      const shown = ((await asJson(changed)) as FileDetails).name
      const answer = await content(world, vi, file)
      const disposition = answer.headers.get('content-disposition')!
      expect(disposition, asked).toMatch(/^inline; filename="[\x20-\x7e]*"; filename\*=UTF-8''[A-Za-z0-9%._~!-]*$/)
      const plain = /filename="([^"]*)"/.exec(disposition)![1]!
      expect(plain).not.toMatch(/["\\%\r\n]/)
      const encoded = /filename\*=UTF-8''(.*)$/.exec(disposition)![1]!
      expect(decodeURIComponent(encoded)).toBe(shown)
      expect(shown).not.toMatch(/[\p{Cc}\p{Cf}]/u)
      expect(shown).toMatch(/\.png$/)
      expect(answer.headers.get('set-cookie')).toBeNull()
      expect([...answer.headers.keys()].filter(each => each.startsWith('set-cookie'))).toEqual([])
    }
  })

  test('is not found when its content is not where it should be, and nothing else is hurt', async () => {
    const world = await setUp(db())
    const { ed } = world
    const [a, b] = [await put(world, ed, 'a.txt'), await put(world, ed, 'b.txt')]
    await world.tools.files.remove(a)
    const answer = await content(world, ed, a)
    expect(answer.status).toBe(404)
    expect((await info(world, ed, a)).status).toBe(200)
    expect((await content(world, ed, b)).status).toBe(200)
  })
})

const list = async (who: Browser, type: EntryType, shape: object = {}, more = '') =>
  (await who.ask('GET', `/entries?type=${type.id}&shape=${encodeURIComponent(JSON.stringify(shape))}${more}`)) as {
    status: number
    codes: string[]
    json: { items: Entry[] }
  }
const titles = async (who: Browser, type: EntryType, shape: object = {}) =>
  (await list(who, type, shape)).json.items.map(each => each.title)
const ids = (files: FileInfo[]) => files.map(each => each.id).sort()

onBothEngines('files in answers', db => {
  test('are given with each entry, and only those that the entry shows', async () => {
    const world = await setUp(db())
    const { sam, ed, vi, peek, keeper, docsOnly } = world
    const [photo, scan, inText, other, hidden, extra] = [
      ...(await Promise.all(['a', 'b', 'c', 'd', 'e', 'f'].map(each => put(world, ed, `${each}.png`, sample.png())))),
    ] as [string, string, string, string, string, string]
    const first = await makeEntry(
      ed,
      world.docs,
      { photos: [photo], body: picture(inText), old: [hidden], scans: [scan] },
      { extra: [{ name: 'More', kind: 'file', value: [extra] }] },
    )
    await makeEntry(ed, world.docs, { name: 'Two', cover: other })
    expect(await opens(world, vi, hidden)).toBe(true)
    await hide(sam, world.docs, 'Old', true)
    const shown = [photo, scan, inText, extra].sort()
    // A list does not read the formatted text, so it does not show the files in it.
    const inList = [photo, scan, extra].sort()

    for (const who of [sam, ed, vi, peek, keeper, docsOnly]) {
      const one = await look(who, first)
      expect(ids(one.files)).toEqual(shown)
      expect(one.values.old).toBeUndefined()
      const all = (await list(who, world.docs)).json.items
      expect(all.map(each => ids(each.files)).sort((a, b) => b.length - a.length)).toEqual([inList, [other]])
    }
    await closedTo(world, [sam, ed, vi, peek], hidden)

    // Each is told what it is: its type, size, and which way up.
    expect((await look(vi, first)).files.find(each => each.id === photo)).toEqual({
      ...{
        id: photo,
        name: 'a.png',
        type: 'image/png',
        size: sample.png().length,
        width: 3,
        height: 2,
        description: '',
        translations: {},
      },
      added: { at: expect.any(String), by: expect.objectContaining({ name: 'Ed' }) },
    })
    // In the trash, only those who can bring it back are told anything.
    await trash(ed, first)
    const trashed = await list(ed, world.docs, {}, '&trashed=true')
    expect(trashed.json.items.map(each => ids(each.files))).toEqual([inList])
    expect((await vi.ask('GET', `/entries/${first.id}`)).status).toBe(404)
    expect((await list(vi, world.docs, {}, '&trashed=true')).codes).toEqual(['not_allowed'])
  })

  test('are given with the log, apart from what is removed, hidden or in an entry that nobody there sees', async () => {
    const world = await setUp(db())
    const { sam, ed, vi, peek, docsOnly, keeper } = world
    const [one, two, three, four, five] = (await Promise.all(
      ['a', 'b', 'c', 'd', 'e'].map(each => put(world, ed, `${each}.png`, sample.png())),
    )) as [string, string, string, string, string]
    const target = await makeEntry(ed, world.docs, { name: 'Target' })
    await note(ed, target, { text: picture(one) })
    const removed = await note(ed, target, { text: picture(two) })
    await ed.ask('DELETE', `/entries/${target.id}/log/${removed.id}`)
    await note(ed, target, { field: 'scans', value: [three] })
    const picked = await put(world, keeper, 'v.png', sample.png())
    const vault = await makeEntry(keeper, world.vault, { name: 'Safe', papers: [picked] })
    await note(keeper, vault, { text: `Mentions [target](entry:${target.id}) ${picture(picked)}` })
    // An item that was corrected still has what it said before.
    const fixed = await note(ed, target, { text: picture(four) })
    await ed.ask('PATCH', `/entries/${target.id}/log/${fixed.id}`, { marker: fixed.marker, text: picture(five) })

    const logIds = async (who: Browser) => ids((await logOf(who, target)).files)
    expect(await logIds(vi)).toEqual([one, three, four, five].sort())
    expect(await logIds(ed)).toEqual([one, two, three, four, five].sort())
    // Whoever sees the other entry sees its note here, with what is in it. Editors also see what was removed.
    expect(await logIds(peek)).toEqual([one, two, three, four, five, picked].sort())
    expect(await logIds(docsOnly)).toEqual([one, two, three, four, five].sort())
    await closedTo(world, [docsOnly, vi], picked)
    expect(await opens(world, peek, picked)).toBe(true)
    expect(await opens(world, sam, picked)).toBe(true)

    // Only one field, or only the notes.
    expect(ids((await logOf(vi, target, 'field=scans')).files)).toEqual([three])
    expect(ids((await logOf(vi, target, 'notes=true')).files)).toEqual([one, four, five].sort())
    expect(ids((await logOf(peek, target, 'notes=true')).files)).toEqual([one, two, four, five, picked].sort())

    // The values of a field that was hidden, are hidden with it.
    await hide(sam, world.docs, 'Scans', true)
    expect(await logIds(vi)).toEqual([one, four, five].sort())
    expect(await opens(world, vi, three)).toBe(false)
    expect(await opens(world, ed, three)).toBe(false)
    expect((await logOf(vi, target)).items.map(each => each.id)).not.toContain(three)
  })

  test('can be asked for by whether a field has any, and a field of files can not be sorted, grouped or shown in a table', async () => {
    const world = await setUp(db())
    const { sam, ed, vi } = world
    const [a, b] = [await put(world, ed, 'a.txt'), await put(world, ed, 'b.txt')]
    const extra = (value: unknown) => ({ extra: [{ name: 'More', kind: 'file', value }] })
    await makeEntry(ed, world.docs, { name: 'Both', photos: [a, b], cover: a }, extra([a]))
    await makeEntry(ed, world.docs, { name: 'Photos', photos: [a] }, extra([]))
    await makeEntry(ed, world.docs, { name: 'Cover', cover: b })
    await makeEntry(ed, world.docs, { name: 'Nothing' })
    const only = (field: string, is: string) =>
      titles(vi, world.docs, { conditions: [{ field, is }], sort: [{ field: 'name' }] })

    expect(await only('photos', 'not_empty')).toEqual(['Both', 'Photos'])
    expect(await only('photos', 'empty')).toEqual(['Cover', 'Nothing'])
    expect(await only('cover', 'not_empty')).toEqual(['Both', 'Cover'])
    expect(await only('cover', 'empty')).toEqual(['Nothing', 'Photos'])
    expect(await only('extra:file:more', 'not_empty')).toEqual(['Both'])
    expect(await only('extra:file:more', 'empty')).toEqual(['Cover', 'Nothing', 'Photos'])
    const both = {
      conditions: [
        { field: 'photos', is: 'not_empty' },
        { field: 'cover', is: 'empty' },
      ],
      sort: [{ field: 'name' }],
    }
    expect(await titles(vi, world.docs, both)).toEqual(['Photos'])

    // A file that was taken out of a field is not counted, and neither is one in a field that is not shown.
    const trashed = (await sam.ask('GET', `/entries?type=${world.docs.id}`)).json.items.find(
      (each: Entry) => each.title === 'Photos',
    )
    await edit(ed, trashed, { values: { photos: [] } })
    expect(await only('photos', 'not_empty')).toEqual(['Both'])
    await hide(sam, world.docs, 'Cover', true)
    expect((await list(vi, world.docs, { conditions: [{ field: 'cover', is: 'empty' }] })).codes).toEqual([
      'unknown_name conditions.0.field',
    ])

    for (const field of ['photos', 'extra:file:more']) {
      const asked = async (shape: object) => (await list(vi, world.docs, shape)).codes
      expect(await asked({ sort: [{ field }] }), field).toEqual(['invalid_value sort.0.field'])
      expect(await asked({ group: { field } }), field).toEqual(['invalid_value group.field'])
      expect(await asked({ columns: [field] }), field).toEqual(['invalid_value columns.0'])
      expect(await asked({ conditions: [{ field, is: 'above', value: 1 }] }), field).toEqual([
        'invalid_value conditions.0.is',
      ])
      expect(await asked({ conditions: [{ field, is: 'contains', value: 'a' }] }), field).toEqual([
        'invalid_value conditions.0.is',
      ])
    }
  })

  test('are not found by what they are called, in a search, or by the words in a field', async () => {
    const world = await setUp(db())
    const { ed, vi } = world
    const file = await put(world, ed, 'zebrastripes.txt', 'zebra zebra')
    const entry = await makeEntry(ed, world.docs, { name: 'Plain', photos: [file] })
    for (const text of ['zebrastripes', 'zebra']) {
      const found = await vi.ask('GET', `/search?text=${text}`)
      expect(found.json.items).toEqual([])
    }
    expect(await titles(vi, world.docs, { conditions: [{ field: 'photos', is: 'not_empty' }] })).toEqual(['Plain'])
    expect(entry.id).toBeDefined()
  })
})

/** Whatever happened, a file is kept while something uses it, and only then, and it is where it should be. */
async function consistent(world: World) {
  const database = world.db
  const all = await rows(database)
  for (const each of all) {
    const uses = [
      ...(await database.selectFrom('file_uses').select('file_id').where('file_id', '=', each.id).execute()),
      ...(await database.selectFrom('log_files').select('file_id').where('file_id', '=', each.id).execute()),
      ...(await database.selectFrom('revision_files').select('file_id').where('file_id', '=', each.id).execute()),
    ]
    expect([each.name, each.remove_at === null], 'kept for as long as it is used').toEqual([each.name, uses.length > 0])
    expect([each.name, await there(world, each.id)]).toEqual([each.name, true])
  }
  const folder = places(folderOf(world.tools))
  const stored = existsSync(folder.files)
    ? readdirSync(folder.files, { recursive: true, withFileTypes: true })
        .filter(each => each.isFile())
        .map(each => each.name)
    : []
  const known = new Set(all.map(each => each.id))
  expect(
    stored.filter(each => !known.has(each)),
    'nothing is kept that nobody knows of',
  ).toEqual([])
  expect(readdirSync(folder.uploads)).toEqual([])
}

onBothEngines('files and what goes wrong', db => {
  test('are only kept by what is saved, not by a try that failed', async () => {
    const world = await setUp(db())
    const { ed, peek } = world
    const [one, two, three] = [
      await put(world, ed, '1.txt'),
      await put(world, ed, '2.txt'),
      await put(world, ed, '3.txt'),
    ]
    const entry = await makeEntry(ed, world.docs, {})
    const stale = await look(ed, entry)
    await edit(peek, entry, { values: { name: 'Changed' } })
    expect((await change(ed, stale, { values: { photos: [one] } })).codes).toEqual(['changed'])
    expect((await edit(ed, await look(ed, entry), { values: { photos: [two] } })).values.photos).toEqual([two])
    const now = await look(ed, entry)
    // Something else wrong in the same save, and nothing of it counts.
    const wrong = await change(ed, now, { values: { photos: [one, two], name: '' } })
    expect(wrong.codes).toEqual(['required values.name'])
    expect((await look(ed, entry)).values.photos).toEqual([two])
    expect((await row(db(), one))?.remove_at).not.toBeNull()
    await closedTo(world, [world.vi], one)
    // In the trash nothing can be put in.
    await trash(ed, entry)
    expect((await change(ed, now, { values: { photos: [three] } })).codes).toEqual(['in_trash'])
    expect((await row(db(), three))?.remove_at).not.toBeNull()
    await consistent(world)
  })

  test('are added once to what is added once, however often it is sent', async () => {
    const world = await setUp(db())
    const { ed, vi } = world
    const file = await put(world, ed)
    const once = newId()
    const first = await makeEntry(ed, world.docs, { photos: [file] }, { once })
    const again = await makeEntry(ed, world.docs, { photos: [file] }, { once })
    expect(again).toEqual(first)
    expect((await world.sam.ask('GET', `/entries?type=${world.docs.id}`)).json.items).toHaveLength(1)
    expect(await db().selectFrom('file_uses').select('file_id').execute()).toHaveLength(1)

    const item = { text: picture(file), once: newId() }
    const [note1, note2] = [await note(ed, first, item), await note(ed, first, item)]
    expect(note2.id).toBe(note1.id)
    expect(await db().selectFrom('log_files').select('file_id').execute()).toHaveLength(1)
    expect(await opens(world, vi, file)).toBe(true)
    await consistent(world)
  })

  test('go with the access of those who open them, when that changes', async () => {
    const world = await setUp(db())
    const { sam, ed, vi, keeper } = world
    const file = await put(world, ed)
    await makeEntry(ed, world.docs, { photos: [file] })
    const vaulted = await put(world, keeper)
    await makeEntry(keeper, world.vault, { papers: [vaulted] })
    expect(await opens(world, vi, file)).toBe(true)

    const set = async (who: { id: string }, access: object) => {
      const found = (await sam.ask('GET', `/members/${who.id}`)).json
      const done = await sam.ask('PATCH', `/members/${who.id}`, { marker: found.marker, access })
      expect([done.status, done.codes]).toEqual([200, []])
    }
    await set(vi, { ...viewer, usual: 'none' })
    await closedTo(world, [vi], file)
    await set(vi, { ...viewer, types: { [world.docs.id]: 'view' }, usual: 'none' })
    expect(await opens(world, vi, file)).toBe(true)
    // Opening a private type to everybody opens what is in it, and shutting it again shuts it.
    await closedTo(world, [vi], vaulted)
    const type = (await sam.ask('GET', `/types/${world.vault.id}`)).json
    await sam.ask('PATCH', `/types/${world.vault.id}`, { marker: type.marker, private: false })
    await set(vi, viewer)
    expect(await opens(world, vi, vaulted)).toBe(true)
    await sam.ask('PATCH', `/types/${world.vault.id}`, { marker: type.marker + 1, private: true })
    await closedTo(world, [vi], vaulted)
    // Someone who is taken out of the team can no longer get in, and what they added is still there.
    expect((await sam.ask('DELETE', `/members/${ed.id}`)).status).toBe(204)
    expect((await send(world, ed, 'GET', `/files/${file}`)).status).toBe(401)
    expect((await info(world, sam, file)).json.added.by.name).toBe('Ed')
    expect(await opens(world, world.peek, file)).toBe(true)
  })

  test('are used by a text in a field that is hidden by nobody, and by nobody once it is', async () => {
    const world = await setUp(db())
    const { sam, ed, vi } = world
    const file = await put(world, ed, 'a.png', sample.png())
    await makeEntry(ed, world.docs, { body: picture(file) })
    expect(await opens(world, vi, file)).toBe(true)
    await hide(sam, world.docs, 'Body', true)
    await closedTo(world, [vi, ed, sam], file)
    await hide(sam, world.docs, 'Body', false)
    expect(await opens(world, vi, file)).toBe(true)
  })

  test('are added by many at once, and one at a time they are all different', async () => {
    const world = await setUp(db())
    const people = [world.ed, world.peek, world.keeper, world.sam, world.purger]
    const added = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        upload(world, people[i % people.length]!, `same-${i % 3}.txt`, `content ${i}`),
      ),
    )
    expect(new Set(added.map(each => each.id)).size).toBe(20)
    for (const [i, each] of added.entries()) {
      const answer = await content(world, people[i % people.length]!, each.id)
      expect([i, (await answer.text()).toString()]).toEqual([i, `content ${i}`])
    }
    // Sending the same again is a new file, and nothing is shared between them.
    const [a, b] = [await upload(world, world.ed, 'x.txt', 'same'), await upload(world, world.ed, 'x.txt', 'same')]
    expect(a.id).not.toBe(b.id)
    await world.sam.ask('GET', '/session')
    await consistent(world)
  })

  test('are kept right when people attach, remove and delete the same ones at the same moment', async () => {
    const world = await setUp(db())
    const { sam, ed, peek, purger } = world
    for (let round = 0; round < 6; round++) {
      const file = await put(world, ed, `r${round}.txt`)
      const [a, b] = [
        await makeEntry(ed, world.docs, { name: 'A', photos: [file] }),
        await makeEntry(ed, world.docs, { name: 'B' }),
      ]
      const ours = [
        change(peek, await look(peek, b), { values: { photos: [file] } }),
        change(ed, await look(ed, a), { values: { photos: [] } }),
        send(world, purger, 'POST', `/files/${file}/delete-for-good`),
        send(world, purger, 'POST', `/files/${file}/delete-for-good`),
        send(world, ed, 'PATCH', `/files/${file}`, JSON.stringify({ name: 'new' })),
        content(world, ed, file),
      ]
      const answers = await Promise.all(ours)
      for (const each of answers)
        expect([round, each.status], 'something went wrong that should not').not.toEqual([round, 500])
      const gone = (await row(db(), file)) === undefined
      for (const entry of [a, b]) {
        const now = await look(sam, entry)
        if (gone) expect(now.values.photos ?? [], 'a file that is gone is nowhere').toEqual([])
      }
      await consistent(world)
    }
  })

  test('are changed by one of two who save at once, and the other is told', async () => {
    const world = await setUp(db())
    const { ed, peek } = world
    const [one, two] = [await put(world, ed, '1.txt'), await put(world, peek, '2.txt')]
    for (let round = 0; round < 4; round++) {
      const entry = await makeEntry(ed, world.docs, { name: `Round ${round}` })
      const answers = await Promise.all([
        change(ed, entry, { values: { photos: [one] } }),
        change(peek, entry, { values: { photos: [two] } }),
      ])
      expect(answers.map(each => each.status).sort()).toEqual([200, 409])
      const now = await look(ed, entry)
      expect(now.values.photos).toHaveLength(1)
      expect(now.files.map(each => each.id)).toEqual(now.values.photos)
      await edit(ed, now, { values: { photos: [] } })
    }
    await consistent(world)
  })
})

onBothEngines('where a file is used', db => {
  test('is told to each person, naming and counting only what they can see', async () => {
    const world = await setUp(db())
    const { sam, ed, vi, keeper } = world
    const file = await put(world, keeper, 'a.png', sample.png())
    const shown = await makeEntry(keeper, world.docs, { name: 'Shown', photos: [file] })
    const sunk = await makeEntry(ed, world.docs, { name: 'Sunk', old: [file] })
    const binned = await makeEntry(ed, world.docs, { name: 'Binned', cover: file })
    const mentioned = await makeEntry(ed, world.docs, { name: 'Mentioned' })
    const said = await note(ed, mentioned, { text: picture(file) })
    const removed = await makeEntry(ed, world.docs, { name: 'Removed' })
    const gone = await note(ed, removed, { text: picture(file) })
    const secret = await makeEntry(keeper, world.vault, { name: 'Secret', papers: [file] })
    await hide(sam, world.docs, 'Old', true)
    await trash(ed, binned)
    await ed.ask('DELETE', `/entries/${removed.id}/log/${gone.id}`)

    const uses = async (who: Browser) => {
      const { json } = await info(world, who, file)
      return { names: json.uses.map(each => each.title).sort(), entries: json.entries }
    }
    expect(await uses(vi)).toEqual({ names: ['Mentioned', 'Shown'], entries: 2 })
    // Those who can bring things back also see the trash and what was removed, but not what is hidden.
    expect(await uses(ed)).toEqual({ names: ['Binned', 'Mentioned', 'Removed', 'Shown'], entries: 4 })
    expect(await uses(keeper)).toEqual({
      names: ['Binned', 'Mentioned', 'Removed', 'Secret', 'Shown'],
      entries: 5,
    })
    expect(await uses(sam)).toEqual({
      names: ['Binned', 'Mentioned', 'Removed', 'Secret', 'Shown'],
      entries: 5,
    })
    // Each is told how it uses the file.
    const mine = (await info(world, ed, file)).json.uses
    expect(mine.find(each => each.title === 'Shown')).toMatchObject({
      id: shown.id,
      fields: ['Photos'],
      inNotes: false,
    })
    expect(mine.find(each => each.title === 'Binned')).toMatchObject({ trashed: true, fields: ['Cover'] })
    expect(mine.find(each => each.title === 'Mentioned')).toMatchObject({ id: mentioned.id, fields: [], inNotes: true })
    expect(mine.map(each => each.id)).not.toContain(sunk.id)
    expect((await info(world, sam, file)).json.uses.map(each => each.id)).toContain(secret.id)
    expect(said.id).toBeDefined()
  })

  test('is only the first 50, with the number of all', async () => {
    const world = await setUp(db())
    const { ed, vi } = world
    const file = await put(world, ed)
    for (let i = 0; i < 55; i++) await makeEntry(ed, world.docs, { name: `E${i}`, photos: [file] })
    const { json } = await info(world, vi, file)
    expect(json.entries).toBe(55)
    expect(json.uses).toHaveLength(50)
    expect(new Set(json.uses.map(each => each.id)).size).toBe(50)
  })

  test('is not used by a text once the text is empty, and then goes after the time', async () => {
    const world = await setUp(db())
    const { ed, vi } = world
    const file = await put(world, ed, 'a.png', sample.png())
    const entry = await makeEntry(ed, world.docs, { body: picture(file) })
    expect(await opens(world, vi, file)).toBe(true)
    await edit(ed, entry, { values: { body: null } })
    await closedTo(world, [vi], file)
    expect(await opens(world, ed, file)).toBe(true)
    expect((await row(db(), file))?.let_go_by).toBe(ed.id)
    await wait(db(), file, -1)
    await cleanFiles(world.tools.files).run(db(), undefined)
    expect(cleanFiles(world.tools.files).every).toBe(60 * 60 * 1000)
    expect(await row(db(), file)).toBeUndefined()
    expect(await there(world, file)).toBe(false)
  })
})
