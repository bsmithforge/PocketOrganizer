// Bringing in a zip in the app's own shape: what it would do, all of it or none of it, and Undo.

import { DatabaseSync } from 'node:sqlite'
import { PGlite } from '@electric-sql/pglite'
import { PGliteDialect } from 'kysely'
import { expect, test } from 'vitest'
import { isPostgres } from '../../src/server/data/column-types.ts'
import { connect, type Database, update } from '../../src/server/data/database.ts'
import { newId } from '../../src/server/data/ids.ts'
import { NodeSqliteDialect } from '../../src/server/data/sqlite.ts'
import { openZip, zipLimits } from '../../src/server/zip/read.ts'
import { writeZip } from '../../src/server/zip/write.ts'
import { startingAccess } from '../../src/shared/access.ts'
import type { ImportDone, ImportPreview } from '../../src/shared/imports.ts'
import { fullGoat } from './as-file-tools.ts'
import { type Browser, setUpInstall } from './browser.ts'
import { Counting } from './counting.ts'
import { onBothEngines } from './engines.ts'
import { png } from './file-samples.ts'
import { asJson, send, upload } from './file-tools.ts'
import { edit, field, make, makeType, setUp } from './history-tools.ts'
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

  test("a place with no entries yet takes the zip's time zone, and one with entries keeps its own", async () => {
    const world = await setUp(db())
    const files = await unzipped(await exported(world.keeper))
    const settings = files.get('settings.md')!
    expect(settings).toMatch(/^time_zone: /m)
    files.set('settings.md', settings.replace(/^time_zone: .*$/m, 'time_zone: Asia/Tokyo'))
    const zip = await zipOf(files)

    const empty = await emptyInstall(db())
    await makeType(empty.owner, {
      name: 'Note',
      plural: 'Notes',
      fields: [{ name: 'Name', kind: 'text', title: true }],
    })
    expect((await sent(empty, empty.owner, zip)).place.timeZone).toBe('Asia/Tokyo')
    expect((await sent(world, world.keeper, zip)).place.timeZone).toBeUndefined()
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

  test("an ID that doesn't look like one is never given to an entry", async () => {
    const world = await setUp(db())
    const pip = await make(world.ed, world.goats, { name: 'Pip' })
    const files = await unzipped(await exported(world.keeper))
    const odd = `${pip.id}#`
    // The list says an ID that isn't one, so the list is set aside. The file says one too, which is a mistake in it.
    files.set('content/goat/kid.md', '---\ntype: goat\nkey: kid\nname: Kid\n---\n')
    files.set('content/goat/lu.md', `---\ntype: goat\nid: ${odd}\nkey: lu\nname: Lu\n---\n`)
    const list = JSON.parse(files.get('.pocketorganizer/export.json')!)
    list.files['content/goat/kid.md'] = { id: odd, language: 'main', version: '1' }
    files.set('.pocketorganizer/export.json', JSON.stringify(list))

    const empty = await emptyInstall(db())
    const preview = await sent(empty, empty.owner, await zipOf(files))
    expect(preview.counts).toMatchObject({ added: 2, unreadable: 1 })
    expect(preview.cards.find(each => each.path === 'content/goat/lu.md')).toMatchObject({
      is: 'unreadable',
      mistakes: [
        {
          line: 3,
          field: 'id',
          message: 'This isn’t the ID of an entry. Without this line, it comes in as a new one.',
        },
      ],
    })
    await brought(empty.owner, preview)
    const goat = (await empty.owner.ask('GET', '/types')).json.items.find(
      (each: { key: string }) => each.key === 'goat',
    )
    const ids = (await empty.owner.ask('GET', `/entries?type=${goat.id}`)).json.items.map(
      (each: { id: string }) => each.id,
    )
    expect(ids).toHaveLength(2)
    expect(ids).toContain(pip.id)
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/)
  })

  test('only a place with no entries yet keeps the IDs of a zip, and the same zip again finds what it brought', async () => {
    const world = await setUp(db())
    const { keeper, ed, goats } = world
    const juniper = await fullGoat(world)
    const zip = await exported(keeper)

    // Into a place that has entries, nothing new takes the ID it had, whether or not anything here has it.
    const other = await emptyInstall(db())
    const dogs = await makeType(other.owner, {
      ...{ name: 'Dog', plural: 'Dogs' },
      fields: [{ name: 'Name', kind: 'text', title: true }],
    })
    await make(other.owner, dogs, { name: 'Rex' })
    const first = await sent(other, other.owner, zip)
    expect(first.counts).toMatchObject({ added: 4, same: 0 })
    await brought(other.owner, first)
    const goat = (await other.owner.ask('GET', '/types')).json.items.find(
      (each: { key: string }) => each.key === 'goat',
    )
    const ids = (await other.owner.ask('GET', `/entries?type=${goat.id}`)).json.items.map(
      (each: { id: string }) => each.id,
    )
    expect(ids).toHaveLength(3)
    for (const id of [juniper.id, juniper.a.id, juniper.b.id]) expect(ids).not.toContain(id)
    expect((await other.owner.ask('GET', `/files/${juniper.photo}`)).status).toBe(404)
    const again = await sent(other, other.owner, zip)
    expect(again.counts).toMatchObject({ added: 0, same: 4, changed: 0 })

    // Back where it came from, each is found by the ID it has.
    const home = await sent(world, ed, zip)
    expect(home.counts).toMatchObject({ added: 0, same: 3 })
    expect(home.cards.find(each => each.path === 'content/goat/juniper.md')).toMatchObject({ entry: juniper.id })
    expect(goats.id).toBeTruthy()
  })

  test("Undo is refused once something it didn't bring links to what it added, and doesn't say what", async () => {
    const world = await setUp(db())
    const { ed, jo, goats } = world
    const pip = await make(ed, goats, { name: 'Pip' })
    const files = await unzipped(await exported(ed))
    const pipPath = 'content/goat/pip.md'
    files.set(pipPath, files.get(pipPath)!.replace('name: Pip\n', 'name: Pip\nfriends: [kid.md]\n'))
    files.set('content/goat/kid.md', '---\ntype: goat\nkey: kid\nname: Kid\n---\n')
    const zip = await zipOf(files)
    const kidOf = async () =>
      (await ed.ask('GET', `/entries?type=${goats.id}`)).json.items.find(
        (each: { title: string }) => each.title === 'Kid',
      )
    const undo = (preview: ImportPreview) => ed.ask('POST', `/imports/${preview.id}/undo`)
    const refused = {
      code: 'changed',
      message: 'Something now links to what it brought in, or was added to it, so it can’t be undone.',
    }

    // Pip links to Kid because of the zip itself, and Undo puts Pip back as it was.
    const first = await sent(world, ed, zip)
    expect(first.counts).toMatchObject({ added: 1, changed: 1 })
    await brought(ed, first)
    expect((await undo(first)).status).toBe(204)
    expect(await kidOf()).toBeUndefined()
    expect((await ed.ask('GET', `/entries/${pip.id}`)).json.values.friends ?? []).toEqual([])

    // A note that Jo wrote on her own goat.
    const second = await sent(world, ed, zip)
    await brought(ed, second)
    const kid = await kidOf()
    const jos = await make(jo, goats, { name: 'Jo’s goat' })
    expect((await jo.ask('POST', `/entries/${jos.id}/log`, { text: 'Met Kid', links: [kid.id] })).status).toBe(201)
    const noted = await undo(second)
    expect([noted.status, noted.json.errors]).toEqual([409, [refused]])
    expect(JSON.stringify(noted.json)).not.toContain(jos.id)
    expect((await kidOf())?.id).toBe(kid.id)

    // A link in a field of Jo's goat, once the note is gone.
    files.set('content/goat/lu.md', '---\ntype: goat\nkey: lu\nname: Lu\n---\n')
    files.delete('content/goat/kid.md')
    files.set(pipPath, files.get(pipPath)!.replace('friends: [kid.md]\n', ''))
    const third = await sent(world, ed, await zipOf(files))
    expect(third.counts).toMatchObject({ added: 1 })
    await brought(ed, third)
    const lu = (await ed.ask('GET', `/entries?type=${goats.id}`)).json.items.find(
      (each: { title: string }) => each.title === 'Lu',
    )
    await edit(jo, jos, { home: lu.id })
    const linked = await undo(third)
    expect([linked.status, linked.json.errors]).toEqual([409, [refused]])
    expect((await jo.ask('GET', `/entries/${jos.id}`)).json.values.home).toEqual([lu.id])
  })

  test('Undo is refused once whoever brought it in may no longer change what it touched', async () => {
    const world = await setUp(db())
    const { sam, keeper, vault } = world
    const files = await unzipped(await exported(keeper))
    files.set('content/vault/box.md', '---\ntype: vault\nkey: box\nname: Box\n---\n')
    const preview = await sent(world, keeper, await zipOf(files))
    expect(preview.counts).toMatchObject({ added: 1 })
    await brought(keeper, preview)
    const found = (await sam.ask('GET', `/members/${keeper.id}`)).json
    const done = await sam.ask('PATCH', `/members/${keeper.id}`, {
      marker: found.marker,
      access: { ...startingAccess.editor, types: {} },
    })
    expect(done.status).toBe(200)
    const undone = await keeper.ask('POST', `/imports/${preview.id}/undo`)
    expect([undone.status, undone.json.errors]).toEqual([
      403,
      [{ code: 'not_allowed', message: 'You may no longer change all that it brought in, so it can’t be undone.' }],
    ])
    const boxes = (await sam.ask('GET', `/entries?type=${vault.id}`)).json.items
    expect(boxes.map((each: { title: string }) => each.title)).toEqual(['Box'])
  })

  test('the preview takes a link by ID, and names a file that is hidden or missing as bringing it in would', async () => {
    const world = await setUp(db())
    const { ed, keeper, goats, vault } = world
    const pip = await make(ed, goats, { name: 'Pip' })
    const secret = await make(keeper, vault, { name: 'Secret' })
    // A file nothing uses yet is only for whoever added it.
    const hidden = await upload(world, keeper, 'hidden.png', png())
    const files = await unzipped(await exported(ed))
    // Each is new, as the first is brought in.
    let n = 0
    const cards = async (more: string) => {
      const path = `content/goat/kid${++n}.md`
      const zip = new Map([...files, [path, `---\ntype: goat\nkey: kid${n}\nname: kid\n${more}---\n`]])
      const preview = await sent(world, ed, await zipOf(zip))
      const card = preview.cards.find(each => each.path === path)!
      return { preview, card: { ...card, path: '' } }
    }

    // A link by the ID of an entry Ed can see is taken, as bringing it in takes it.
    const linked = await cards(`friends: ["${pip.id}"]\n`)
    expect([linked.card.is, linked.card.mistakes ?? []]).toEqual(['added', []])
    await brought(ed, linked.preview)
    const kid = (await ed.ask('GET', `/entries?type=${goats.id}`)).json.items.find(
      (each: { title: string }) => each.title === 'kid',
    )
    expect((await ed.ask('GET', `/entries/${kid.id}`)).json.values.friends).toEqual([pip.id])

    // One by the ID of a hidden entry is as if it weren't there.
    const toHidden = await cards(`friends: ["${secret.id}"]\n`)
    const toNothing = await cards(`friends: ["${newId()}"]\n`)
    expect(toHidden.card.mistakes).toEqual(toNothing.card.mistakes)
    expect(toHidden.card.mistakes).toMatchObject([{ line: 5, field: 'friends' }])

    // A picture in a field that is hidden from Ed, or isn't there, is named on its line, the same both ways.
    const inHidden = await cards(`photos: ["files/${hidden.id}/hidden.png"]\n`)
    const inNothing = await cards(`photos: ["files/${newId()}/hidden.png"]\n`)
    expect([inHidden.card.is, inHidden.card.mistakes]).toEqual([
      'unreadable',
      [{ code: 'invalid_value', line: 5, field: 'photos', message: '"Photos" has a file that isn\'t there.' }],
    ])
    expect(inNothing.card).toEqual(inHidden.card)
  })

  test("a link to a heading keeps it as it was written, so it can't end the link or the line", async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    const files = await unzipped(await exported(ed))
    files.set('content/goat/pip.md', '---\ntype: goat\nkey: pip\nname: Pip\n---\n')
    files.set('content/goat/kid.md', '---\ntype: goat\nkey: kid\nname: Kid\n---\n\n[Pip](pip.md#a%29b%0Ac)\n')
    await brought(ed, await sent(world, ed, await zipOf(files)))
    const items = (await ed.ask('GET', `/entries?type=${goats.id}`)).json.items
    const id = (title: string) => items.find((each: { title: string }) => each.title === title).id
    const body = (await ed.ask('GET', `/entries/${id('Kid')}`)).json.values.body
    expect(body).toBe(`[Pip](entry:${id('Pip')}#a%29b%0Ac)`)
  })

  test("a time zone that isn't one is a mistake in settings.md, and the place keeps its own", async () => {
    const world = await setUp(db())
    const files = await unzipped(await exported(world.keeper))
    files.set('settings.md', files.get('settings.md')!.replace(/^time_zone: .*$/m, 'time_zone: Not/AZone'))
    const empty = await emptyInstall(db())
    const zone = (await empty.owner.ask('GET', '/brand')).json.timeZone
    const preview = await sent(empty, empty.owner, await zipOf(files))
    expect(preview.place.timeZone).toBeUndefined()
    expect(preview.cards.find(each => each.path === 'settings.md')).toMatchObject({
      is: 'unreadable',
      mistakes: [{ line: 2, field: 'time_zone' }],
    })
    await brought(empty.owner, preview)
    expect((await empty.owner.ask('GET', '/brand')).json.timeZone).toBe(zone)
  })

  test("a link field in a type's file that names a hidden type is as if that type weren't there", async () => {
    const world = await setUp(db())
    const { boss } = world
    const pen = (to: string) =>
      `---\ntype: pen\nname: Pen\nplural: Pens\nicon: star\ncolor: green\nlanguage: en\nfields:\n  name: { name: Name, kind: text, title: true }\n  holds: { name: Holds, kind: link, to: [${to}] }\n---\n`
    const zipWith = (to: string) =>
      zipOf(
        new Map([
          ['types/pen.md', pen(to)],
          ['content/pen/one.md', '---\ntype: pen\nkey: one\nname: One\n---\n'],
        ]),
      )
    // Boss may make types, and can't see vaults.
    const hidden = await sent(world, boss, await zipWith('vault'))
    const missing = await sent(world, boss, await zipWith('nothing'))
    const shown = (preview: ImportPreview) => ({ counts: preview.counts, types: preview.types, cards: preview.cards })
    expect(shown(hidden)).toEqual(shown(missing))
    expect(hidden.counts).toMatchObject({ added: 1, unreadable: 0 })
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
