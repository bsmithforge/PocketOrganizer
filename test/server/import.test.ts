// Bringing in a zip in the app's own shape: what it would do, all of it or none of it, and Undo.

import { DatabaseSync } from 'node:sqlite'
import { PGlite } from '@electric-sql/pglite'
import { PGliteDialect } from 'kysely'
import { expect, test } from 'vitest'
import { isPostgres } from '../../src/server/data/column-types.ts'
import { connect, type Database, update } from '../../src/server/data/database.ts'
import { NodeSqliteDialect } from '../../src/server/data/sqlite.ts'
import { openZip, zipLimits } from '../../src/server/zip/read.ts'
import { writeZip } from '../../src/server/zip/write.ts'
import type { ImportDone, ImportPreview } from '../../src/shared/imports.ts'
import { fullGoat } from './as-file-tools.ts'
import { type Browser, setUpInstall } from './browser.ts'
import { Counting } from './counting.ts'
import { onBothEngines } from './engines.ts'
import { asJson, send } from './file-tools.ts'
import { edit, field, make, setUp } from './history-tools.ts'
import { setUp as setUpSending } from './sends-tools.ts'
import { inMemory } from './zip-making.ts'

/** Another install, on the same kind of database, with nothing in it yet. */
async function emptyInstall(db: Database) {
  const other = isPostgres(db)
    ? connect(new PGliteDialect({ pglite: new PGlite() }))
    : connect(new NodeSqliteDialect(new DatabaseSync(':memory:')))
  await update(other)
  return { ...(await setUpInstall(other)), db: other }
}

async function exported(who: Browser) {
  const { status, bytes, codes } = await who.ask('GET', '/export')
  if (status !== 200) throw new Error(`Not given: ${status} ${codes}`)
  return Buffer.from(bytes)
}

async function unzipped(bytes: Buffer) {
  const zip = await openZip(inMemory(bytes), zipLimits(10 * 1024 * 1024))
  const files = new Map<string, string>()
  for (const each of zip.files) files.set(each.path, (await zip.read(each)).toString())
  return files
}

async function zipOf(files: Map<string, string>) {
  const parts: Buffer[] = []
  const time = new Date()
  async function* sources() {
    for (const [path, text] of files) yield { path, time, bytes: Buffer.from(text) }
  }
  for await (const part of writeZip(sources())) parts.push(Buffer.from(part))
  return Buffer.concat(parts)
}

type Place = { app: Parameters<typeof send>[0]['app'] }

/** Sends a zip, and gives the preview. */
async function sent(place: Place, who: Browser, zip: Buffer) {
  const answer = await send(place, who, 'POST', '/imports', new Uint8Array(zip))
  const json = await asJson(answer)
  if (answer.status !== 201) throw new Error(`Not read: ${answer.status} ${JSON.stringify(json)}`)
  return json as ImportPreview
}

async function brought(who: Browser, preview: ImportPreview, choices: object = {}) {
  const { status, json, codes } = await who.ask('POST', `/imports/${preview.id}`, {
    marker: preview.marker,
    ...choices,
  })
  if (status !== 200) throw new Error(`Not brought in: ${status} ${codes} ${JSON.stringify(json)}`)
  return json as ImportDone
}

/** What an export holds, apart from when it was made and the place it came from. */
const comparable = (files: Map<string, string>) =>
  new Map(
    [...files].map(([path, text]) =>
      path === '.pocketorganizer/export.json' ? [path, JSON.stringify(JSON.parse(text).files)] : [path, text],
    ),
  )

onBothEngines('bringing in a zip', db => {
  test('a whole install goes into an empty one and comes out the same', async () => {
    const world = await setUp(db())
    const { keeper, goats } = world
    const juniper = await fullGoat(world)
    for (const each of [juniper.a, juniper.b])
      expect((await keeper.ask('PUT', `/entries/${each.id}/place`, { after: null })).status).toBe(204)
    const status = field(goats, 'Status')
    const view = await keeper.ask('POST', '/views', {
      type: goats.id,
      name: 'Wild ones',
      shared: true,
      shape: {
        match: 'all',
        conditions: [{ field: status.id, is: 'any_of', value: [status.options![0]!.id] }],
        sort: [{ field: field(goats, 'Weight').id, down: true }],
        group: null,
        columns: [field(goats, 'Weight').id, field(goats, 'Seen').id],
        display: 'cards',
      },
    })
    expect([view.status, view.codes]).toEqual([201, []])
    const described = { description: 'A goat' }
    expect((await keeper.ask('PATCH', `/files/${juniper.photo}`, described)).status).toBe(200)
    const zip = await exported(keeper)
    expect((await unzipped(zip)).get('files.md')).toContain('description: A goat')

    const empty = await emptyInstall(db())
    const preview = await sent(empty, empty.owner, zip)
    expect(preview.counts).toEqual({ added: 4, changed: 0, clashes: 0, same: 0, missing: 0, unreadable: 0 })
    expect(preview.types.map(each => [each.key, each.id, each.refused])).toEqual([
      ['goat', undefined, undefined],
      ['vault', undefined, undefined],
    ])
    expect(preview.files).toBe(2)
    const done = await brought(empty.owner, preview)
    expect(done).toMatchObject({ added: 4, types: 2, trashed: 0, notices: [] })

    const before = comparable(await unzipped(zip))
    const after = comparable(await unzipped(await exported(empty.owner)))
    expect([...after.keys()]).toEqual([...before.keys()])
    for (const [path, text] of before) expect([path, after.get(path)]).toEqual([path, text])

    // Undo leaves the place as empty as it was.
    expect((await empty.owner.ask('POST', `/imports/${preview.id}/undo`)).status).toBe(204)
    expect((await empty.owner.ask('GET', '/types')).json.items).toEqual([])
    expect((await empty.owner.ask('GET', '/views')).json.items).toEqual([])
    expect((await empty.owner.ask('GET', `/files/${juniper.photo}`)).status).toBe(404)
  })

  test('types with languages and channels go into an empty install and come out the same', async () => {
    const world = await setUpSending(db())
    const { owner, make: add, write, author } = world
    const ada = await add({ name: 'Ada', bio: 'Writes' }, author)
    const post = await add({ name: 'Hello', body: `By [Ada](entry:${ada.id})`, authors: [ada.id] })
    await write(post.id, { name: 'Bonjour', body: `Par [Ada](entry:${ada.id})` }, 'fr')
    const zip = await exported(owner)

    const empty = await emptyInstall(db())
    const preview = await sent(empty, empty.owner, zip)
    expect(preview.counts.unreadable).toBe(0)
    await brought(empty.owner, preview)
    const before = comparable(await unzipped(zip))
    const after = comparable(await unzipped(await exported(empty.owner)))
    expect([...after.keys()]).toEqual([...before.keys()])
    for (const [path, text] of before) expect([path, after.get(path)]).toEqual([path, text])
  })

  test('an export brought back shows what changed, what clashes, what is missing and what is new', async () => {
    const world = await setUp(db())
    const { keeper, ed, goats } = world
    const juniper = await fullGoat(world)
    const files = await unzipped(await exported(keeper))
    const path = 'content/goat/juniper.md'
    files.set(path, files.get(path)!.replace('nick: June', 'nick: Junie'))
    files.set(
      'content/goat/ada.md',
      files.get('content/goat/ada.md')!.replace(/\nname: Ada\n/, '\nname: Ada Two\nhorns: 2\n'),
    )
    files.delete('content/goat/bo.md')
    files.set('content/goat/cleo.md', '---\ntype: goat\nkey: cleo\nname: Cleo\nweight: 3\n---\n')
    files.set('content/goat/dot.md', '---\ntype: goat\nkey: dot\nname: Dot\nweight: heavy\n---\n')
    // Changed here too, since it was given out.
    await edit(ed, juniper.a, { name: 'Ada Here' })

    const preview = await sent(world, keeper, await zipOf(files))
    expect(preview.counts).toEqual({ added: 1, changed: 2, clashes: 1, same: 1, missing: 1, unreadable: 1 })
    // What waits for a choice comes first.
    expect(preview.cards.map(each => each.path)).toEqual([
      'content/goat/ada.md',
      'content/goat/cleo.md',
      'content/goat/juniper.md',
      'content/goat/bo.md',
      'content/goat/dot.md',
      'content/vault/secret.md',
    ])
    const ada = preview.cards.find(each => each.path === 'content/goat/ada.md')!
    expect(ada.changes?.find(each => each.clash)).toMatchObject({ field: 'name', was: 'Ada Here', becomes: 'Ada Two' })
    expect(ada.unknown?.map(each => each.name)).toEqual(['horns'])
    expect(preview.types[0]!.unknown).toEqual([{ name: 'horns', kind: 'number', count: 1 }])
    expect(preview.cards.find(each => each.path === 'content/goat/dot.md')).toMatchObject({
      is: 'unreadable',
      mistakes: [{ line: 5, field: 'weight' }],
    })
    expect(preview.cards.find(each => each.is === 'missing')).toMatchObject({ path: 'content/goat/bo.md', title: 'Bo' })

    const checked = await keeper.ask('POST', `/imports/${preview.id}/choices`, { unknown: { goat: { horn: 'keep' } } })
    expect(checked.codes).toEqual(['required unknown.goat.horns', 'unknown_name unknown.goat.horn'])
    const later = await keeper.ask('GET', `/imports/${preview.id}/cards?after=2`)
    expect(later.json).toEqual({ cards: preview.cards.slice(2), next: null })
    // Nothing comes in until every clash and every name has a choice.
    const missingChoices = await keeper.ask('POST', `/imports/${preview.id}`, { marker: preview.marker })
    expect(missingChoices.codes).toEqual(['required unknown.goat.horns'])
    const part = ada.changes!.find(each => each.clash)!.part
    const done = await brought(keeper, preview, {
      keep: { 'content/goat/ada.md': { [part]: 'file' } },
      unknown: { goat: { horns: 'keep' } },
      trash: ['content/goat/bo.md'],
    })
    expect(done).toMatchObject({ added: 1, changed: 2, trashed: 1, types: 0 })
    const look = async (id: string) => (await keeper.ask('GET', `/entries/${id}`)).json
    expect((await look(juniper.id)).values.nick).toBe('Junie')
    const adaNow = await look(juniper.a.id)
    expect([adaNow.title, adaNow.extra.map((each: { name: string }) => each.name)]).toEqual(['Ada Two', ['horns']])
    expect((await look(juniper.b.id)).trashed).toBeTruthy()

    // Undo takes all of it back.
    expect((await keeper.ask('POST', `/imports/${preview.id}/undo`)).status).toBe(204)
    expect((await look(juniper.id)).values.nick).toBe('June')
    expect((await look(juniper.a.id)).title).toBe('Ada Here')
    expect((await look(juniper.b.id)).trashed).toBeFalsy()
    const listed = await keeper.ask('GET', `/entries?type=${goats.id}`)
    expect(listed.json.items.map((each: { title: string }) => each.title).sort()).toEqual(['Ada Here', 'Bo', 'Juniper'])
    // Only once.
    expect((await keeper.ask('POST', `/imports/${preview.id}/undo`)).status).toBe(404)
  })

  test('nothing comes in when a picture in it is damaged, and nothing of it is kept', async () => {
    const world = await setUp(db())
    const { keeper } = world
    await fullGoat(world)
    const files = await unzipped(await exported(keeper))
    const empty = await emptyInstall(db())
    const id = '0190a0b0-0000-7000-8000-000000000001'
    files.set(`files/${id}/photo.png`, 'not a picture at all')
    files.set(
      'content/goat/juniper.md',
      files.get('content/goat/juniper.md')!.replace('photos: [', `photos: [../../files/${id}/photo.png, `),
    )
    const preview = await sent(empty, empty.owner, await zipOf(files))
    const answer = await empty.owner.ask('POST', `/imports/${preview.id}`, { marker: preview.marker })
    expect([answer.status, answer.codes]).toEqual([400, [`file_disguised files/${id}/photo.png`]])
    expect((await empty.owner.ask('GET', '/types')).json.items).toEqual([])
    expect((await empty.owner.ask('GET', `/files/${id}`)).status).toBe(404)
  })

  test('only whoever sent a zip can look at it, bring it in or let it go, and someone who may only look sends none', async () => {
    const world = await setUp(db())
    const { keeper, ed, vi } = world
    await make(ed, world.goats, { name: 'Ada' })
    const zip = await exported(keeper)
    const refused = await send(world, vi, 'POST', '/imports', new Uint8Array(zip))
    expect([refused.status, (await asJson(refused)).errors[0].code]).toEqual([403, 'not_allowed'])
    const preview = await sent(world, ed, zip)
    for (const [method, path] of [
      ['GET', `/imports/${preview.id}/cards`],
      ['POST', `/imports/${preview.id}`],
      ['DELETE', `/imports/${preview.id}`],
    ] as const)
      expect((await keeper.ask(method, path, method === 'POST' ? { marker: preview.marker } : undefined)).status).toBe(
        404,
      )
    expect((await ed.ask('DELETE', `/imports/${preview.id}`)).status).toBe(204)
    expect((await ed.ask('GET', `/imports/${preview.id}/cards`)).status).toBe(404)
  })

  test('someone who cannot see a type learns nothing of it, and what they may not do is said', async () => {
    const world = await setUp(db())
    const { keeper, ed, boss, vault } = world
    await fullGoat(world)
    const zip = await exported(keeper)
    // Ed may change goats, but not make types, and doesn't know that vaults are here.
    const preview = await sent(world, ed, zip)
    const text = JSON.stringify(preview)
    expect(text).not.toContain(vault.id)
    expect(preview.types.find(each => each.key === 'vault')).toMatchObject({
      refused: [{ code: 'not_allowed', message: 'Only people who may change types can make "Vaults".' }],
    })
    expect(preview.counts).toMatchObject({ same: 3, unreadable: 1 })
    // Boss may make types, so the vault of the zip is a new type, with other IDs than the hidden one has.
    const theirs = await sent(world, boss, zip)
    expect(JSON.stringify(theirs)).not.toContain(vault.id)
    expect(theirs.types.find(each => each.key === 'vault')).toMatchObject({ name: 'Vault' })
    expect(theirs.types.find(each => each.key === 'vault')?.id).toBeUndefined()
    expect(theirs.cards.find(each => each.path === 'content/vault/secret.md')).toMatchObject({ is: 'added' })
    expect(theirs.cards.find(each => each.path === 'content/vault/secret.md')?.entry).toBeUndefined()
  })
})

test('a preview of new or unchanged entries takes as many queries for 40 as for 10', async () => {
  const from = connect(new NodeSqliteDialect(new DatabaseSync(':memory:')))
  await update(from)
  const world = await setUp(from)
  const { sam, goats } = world
  const some = async (n: number, name: string) => {
    let before: string | undefined
    for (let i = 0; i < n; i++) {
      const values = { name: `${name} ${i}`, body: `See **it**`, weight: i, mood: 'Calm' }
      const made = await make(sam, goats, { ...values, ...(before ? { friends: [before] } : {}) })
      await sam.ask('POST', `/entries/${made.id}/log`, { text: 'Seen', at: '2026-12-01' })
      before = made.id
    }
  }
  const count = async () => {
    const sqlite = new Counting(':memory:')
    const db = connect(new NodeSqliteDialect(sqlite))
    await update(db)
    const empty = await setUpInstall(db)
    const zip = await exported(sam)
    sqlite.asked = []
    const preview = await sent(empty, empty.owner, zip)
    const looked = sqlite.asked.filter(each => !/^(begin|commit|rollback)/i.test(each)).length
    sqlite.asked = []
    const started = performance.now()
    await brought(empty.owner, preview)
    const time = performance.now() - started
    const queries = sqlite.asked.filter(each => !/^(begin|commit|rollback)/i.test(each)).length
    // Brought back as it was given out, nothing in it is read again.
    const again = await exported(empty.owner)
    sqlite.asked = []
    const back = await sent(empty, empty.owner, again)
    expect(back.counts.same).toBe(preview.counts.added)
    const same = sqlite.asked.filter(each => !/^(begin|commit|rollback)/i.test(each)).length
    return { looked, queries, same, time, entries: preview.counts.added }
  }
  await some(10, 'Few')
  const few = await count()
  await some(30, 'Many')
  const many = await count()
  expect(many.looked).toBe(few.looked)
  expect(many.same).toBe(few.same)
  console.info(
    JSON.stringify({
      preview: few.looked,
      same: few.same,
      each: (many.queries - few.queries) / (many.entries - few.entries),
      ms: (many.time - few.time) / (many.entries - few.entries),
    }),
  )
})
