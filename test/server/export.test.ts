// Everything someone can see, or one list, as a zip of Markdown files, with a copy kept of each one given out.

import { posix } from 'node:path'
import { expect, test } from 'vitest'
import { findDownload } from '../../src/server/data/as-file.ts'
import { connect, update } from '../../src/server/data/database.ts'
import { NodeSqliteDialect } from '../../src/server/data/sqlite.ts'
import { versionOf } from '../../src/server/markdown/shape.ts'
import { openZip, pathProblem, zipLimits } from '../../src/server/zip/read.ts'
import { writeZip } from '../../src/server/zip/write.ts'
import { emptyShape } from '../../src/shared/shape.ts'
import { fullGoat } from './as-file-tools.ts'
import type { Browser } from './browser.ts'
import { Counting } from './counting.ts'
import { onBothEngines } from './engines.ts'
import { field, make, put, setUp } from './history-tools.ts'
import { setUp as setUpSending } from './sends-tools.ts'
import { inMemory } from './zip-making.ts'

/** What an export holds: each path, and what each file says. */
async function exported(who: Browser, query = '') {
  const { status, bytes, headers, codes } = await who.ask('GET', `/export${query}`)
  if (status !== 200) throw new Error(`Not given: ${status} ${codes}`)
  expect(headers.get('content-type')).toBe('application/zip')
  const zip = await openZip(inMemory(Buffer.from(bytes)), zipLimits(10 * 1024 * 1024))
  const files = new Map<string, string>()
  for (const each of zip.files) files.set(each.path, (await zip.read(each)).toString())
  return { files, paths: [...files.keys()], name: headers.get('content-disposition'), bytes }
}

const shaped = (shape: object) => encodeURIComponent(JSON.stringify({ ...emptyShape, ...shape }))

/** Every path that a file of an entry leads to, from where the file is. */
function ledTo(path: string, file: string) {
  const top = file.split('\n---\n')[0]!
  const inTop = [...top.matchAll(/(?<=[[\s:,]) ?((?:\.\.\/)*[\w-]+(?:\/[\w .-]+)*\.(?:md|txt))(?=[\],\n])/g)]
  const inText = [...file.matchAll(/\]\(([^)]+)\)/g)]
  return [...inTop, ...inText].map(each => posix.join(posix.dirname(path), decodeURI(each[1]!.trim())))
}

onBothEngines('an export', db => {
  test('holds everything someone can see, with links as paths to the files they lead to', async () => {
    const world = await setUp(db())
    const { keeper, goats, vault } = world
    const juniper = await fullGoat(world)
    for (const each of [juniper.a, juniper.b])
      expect((await keeper.ask('PUT', `/entries/${each.id}/place`, { after: null })).status).toBe(204)
    const { files, paths, name } = await exported(keeper)
    expect(name).toBe(`attachment; filename="harbour.zip"; filename*=UTF-8''harbour.zip`)
    const fileOf = (id: string) => paths.find(each => each.startsWith(`files/${id}/`))!
    const { photo, scan } = juniper
    expect(paths).toEqual([
      'settings.md',
      'types/goat.md',
      'types/vault.md',
      'content/goat/juniper.md',
      'content/goat/bo.md',
      'content/goat/ada.md',
      'content/vault/secret.md',
      `files/${photo}/juniper.txt`,
      `files/${scan}/scan one.txt`,
      '.pocketorganizer/export.json',
    ])
    expect(files.get('settings.md')).toBe('---\ntime_zone: Europe/Paris\nlanguage: en\nlanguages: [en]\n---\n')
    expect(files.get('types/vault.md')).toContain('type: vault\nname: Vault\nplural: Vaults\n')
    // Ada and then Bo were put on the board, in that order.
    expect(files.get('types/goat.md')).toMatch(/\nboard:\n {2}ada: \S+\n {2}bo: \S+\n---\n$/)
    expect(files.get(fileOf(photo))).toBe('hello')

    const file = files.get('content/goat/juniper.md')!
    for (const line of [
      'friends: [bo.md, ../vault/secret.md, ada.md]',
      'home: ada.md',
      `photos: [../../files/${photo}/juniper.txt]`,
      `scans: [../../files/${scan}/scan one.txt]`,
      `**Bold** ![p](../../files/${photo}/juniper.txt) [Ada](ada.md)`,
    ])
      expect(file).toContain(line)
    // Every link leads to a file in the zip.
    expect(ledTo('content/goat/juniper.md', file).filter(each => !files.has(each))).toEqual([])
    expect(ledTo('content/goat/juniper.md', file)).toContain('content/vault/secret.md')

    // Which file is which entry, and the version of each, which is the copy kept for whoever was given it.
    const given = JSON.parse(files.get('.pocketorganizer/export.json')!)
    expect(Object.keys(given.files)).toEqual(paths.filter(each => each.startsWith('content/')))
    for (const [path, { id, language, version }] of Object.entries<Record<string, string>>(given.files)) {
      expect(version).toBe(versionOf(files.get(path)!))
      const kept = await findDownload(world.db, { entry: id!, language: language!, user: keeper.id, version: version! })
      expect([path, kept?.file]).toEqual([path, files.get(path)])
    }
    expect(given.files['content/goat/juniper.md'].id).toBe(juniper.id)
    expect([goats.id, vault.id].every(id => !paths.some(each => each.includes(id)))).toBe(true)
  })

  test('says whether it would be given, without making anything, when asked for its head alone', async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    await make(ed, goats, { name: 'Pip' })
    const head = await ed.ask('HEAD', '/export')
    expect([head.status, head.bytes.byteLength]).toEqual([200, 0])
    expect(await db().selectFrom('downloads').selectAll().execute()).toEqual([])
    expect((await ed.ask('HEAD', `/export?type=${crypto.randomUUID()}`)).status).toBe(404)
  })

  test('leaves out what someone cannot see, and never names it', async () => {
    const world = await setUp(db())
    const { ed, vault } = world
    const juniper = await fullGoat(world)
    const { secret } = juniper
    const { files, paths, bytes } = await exported(ed)
    expect(paths.filter(each => !each.startsWith('files/'))).toEqual([
      'settings.md',
      'types/goat.md',
      'content/goat/juniper.md',
      'content/goat/bo.md',
      'content/goat/ada.md',
      '.pocketorganizer/export.json',
    ])
    const all = [...files.values()].join('\n')
    for (const hidden of [vault.id, secret.id, 'Secret', 'Vault', 'vault/'])
      expect([hidden, all.includes(hidden) || Buffer.from(bytes).includes(hidden)]).toEqual([hidden, false])
    expect(files.get('content/goat/juniper.md')).toContain('friends: [bo.md, ada.md]')
    // The same as their file of the entry by itself, apart from the links, which lead to the files beside it.
    const alone = (await ed.ask('GET', `/entries/${juniper.id}/file`)).text
    const bare = (file: string) =>
      file
        .replace(/_version: "?\w+"?\n/, '')
        .replace(/(\.\.\/)*(files\/[\w-]+\/[^\])\n,]+|goat\/\w+|\w+\.md|(file|entry):[\w-]+)/g, 'link')
        .replace(/%20/g, ' ')
    expect(bare(files.get('content/goat/juniper.md')!)).toBe(bare(alone))
  })

  test('one list, as its view, filters and words find it, by someone who may only look', async () => {
    const world = await setUp(db())
    const { vi, ed, goats, vault } = world
    const juniper = await fullGoat(world)
    const [nick, status] = [field(goats, 'Nick'), field(goats, 'Status')]
    await make(ed, goats, { name: 'Pip', nick: 'June' })
    await make(ed, goats, { name: 'Moss', nick: 'Rob' })
    const shape = shaped({ conditions: [{ field: nick.id, is: 'is', value: 'June' }] })
    const list = await exported(vi, `?type=${goats.id}&shape=${shape}`)
    expect(list.name).toContain('filename="goats.zip"')
    expect(list.paths.filter(each => !each.startsWith('files/'))).toEqual([
      'types/goat.md',
      'content/goat/pip.md',
      'content/goat/juniper.md',
      '.pocketorganizer/export.json',
    ])
    // An entry that isn't in the zip is named as in a file by itself.
    expect(list.files.get('content/goat/juniper.md')).toContain('friends: [goat/bo, goat/ada]')
    expect(list.files.get('content/goat/juniper.md')).toContain(`[Ada](entry:${juniper.a.id})`)
    expect((await exported(vi, `?type=${goats.id}&text=Moss`)).paths).toEqual([
      'types/goat.md',
      'content/goat/moss.md',
      '.pocketorganizer/export.json',
    ])
    expect(status.id).toBeTruthy()

    // A type someone can't see is not there, as one that never was.
    for (const id of [vault.id, '01a2afb5-0000-7000-8000-000000000000']) {
      const { status, codes } = await vi.ask('GET', `/export?type=${id}`)
      expect([status, codes]).toEqual([404, ['not_found']])
    }
    const wrong = await vi.ask('GET', `/export?type=${goats.id}&shape=${shaped({ sort: [{ field: 'nothing' }] })}`)
    expect(wrong.status).toBe(400)
  })

  test('a type file never names a removed field, in its dates, its lanes or its views', async () => {
    const world = await setUp(db())
    const { sam, vi, goats } = world
    const [born, seen, status, weight] = ['Born', 'Seen', 'Status', 'Weight'].map(name => field(goats, name))
    const changed = await sam.ask('PATCH', `/types/${goats.id}`, {
      ...{ marker: goats.marker, calendar: true, lanes: status!.key },
      dates: [{ field: born!.key }, { field: seen!.key }],
    })
    expect(changed.status, String(changed.codes)).toBe(200)
    const shape = {
      ...emptyShape,
      conditions: [{ field: weight!.id, is: 'above', value: 3 }],
      sort: [{ field: weight!.id }, { field: seen!.id }],
      group: { field: status!.id },
      columns: [weight!.id, seen!.id],
    }
    const view = await sam.ask('POST', '/views', { type: goats.id, name: 'Heavy', shared: true, shape })
    expect(view.status, String(view.codes)).toBe(201)
    const removing = ['Born', 'Status', 'Weight']
    const removed = await sam.ask('PATCH', `/types/${goats.id}`, {
      marker: changed.json.marker,
      fields: changed.json.fields.map((each: { name: string }) => ({ ...each, hidden: removing.includes(each.name) })),
    })
    expect(removed.status, String(removed.codes)).toBe(200)
    for (const who of [vi, sam]) {
      const file = (await exported(who, `?type=${goats.id}`)).files.get('types/goat.md')!
      for (const gone of [born!, status!, weight!])
        for (const word of [gone.id, gone.key, gone.name]) expect([word, file.includes(word)]).toEqual([word, false])
      // What uses only fields that are still there stays.
      expect(file).toContain('calendar: true\ndates:\n  - { field: seen }\n')
      expect(file).toContain('views:\n  - name: Heavy\n    shared: true\n    shape:\n')
      expect(file).toContain('sort:\n        - { field: seen }\n      columns: [seen]\n---\n')
    }
  })

  test('a type with a file for each language has a folder for each entry', async () => {
    const world = await setUpSending(db())
    const { owner, make, write, author } = world
    const ada = await make({ name: 'Ada', bio: 'Writes' }, author)
    const post = await make({ name: 'Hello', body: `By [Ada](entry:${ada.id})`, authors: [ada.id] })
    await write(post.id, { name: 'Bonjour', body: `Par [Ada](entry:${ada.id})` }, 'fr')
    const { files, paths } = await exported(owner)
    expect(paths.filter(each => each.startsWith('content/'))).toEqual(
      expect.arrayContaining([
        'content/article/hello/en.md',
        'content/article/hello/fr.md',
        'content/author/ada/en.md',
      ]),
    )
    // Ada has nothing in French yet, so she has no French file, and one can be added beside the other.
    expect(paths).not.toContain('content/author/ada/fr.md')
    expect(files.get('content/article/hello/en.md')).toContain('authors: [../../author/ada/en.md]')
    expect(files.get('content/article/hello/en.md')).toContain('By [Ada](../../author/ada/en.md)')
    expect(files.get('content/article/hello/fr.md')).toContain('Par [Ada](../../author/ada/en.md)')
    const given = JSON.parse(files.get('.pocketorganizer/export.json')!).files
    expect([given['content/article/hello/en.md'].language, given['content/article/hello/fr.md'].language]).toEqual([
      'main',
      'fr',
    ])
  })

  test('names that could lead elsewhere still give safe paths', async () => {
    const world = await setUp(db())
    const { sam, goats } = world
    const photo = await put(world, sam, 'photo.txt')
    const [ada, bo, con] = [
      await make(sam, goats, { name: 'Ada', photos: [photo] }),
      await make(sam, goats, { name: 'Bo' }),
      await make(sam, goats, { name: 'Con' }),
    ]
    // What the app would never save itself, to be sure that nothing in a name reaches a path.
    const unsafe = ['../../etc/passwd', 'a\\..\\b', 'Bo!', '\u202egpj.exe', 'x\u200b\u0007y', '..', 'ＮＵＬ']
    await world.db.updateTable('types').set({ key: '../..\\goat' }).where('id', '=', goats.id).execute()
    await world.db.updateTable('entries').set({ key: unsafe[0]! }).where('id', '=', ada.id).execute()
    await world.db.updateTable('entries').set({ key: 'con' }).where('id', '=', con.id).execute()
    for (const [i, key] of unsafe.slice(1).entries())
      await make(sam, goats, { name: `Other ${i}` }).then(({ id }) =>
        world.db.updateTable('entries').set({ key }).where('id', '=', id).execute(),
      )
    await world.db.updateTable('files').set({ name: '..\\..\\evil\u202egpj.exe/../con.txt.' }).execute()

    const { paths, files } = await exported(sam)
    for (const path of paths) {
      expect([path, pathProblem(path, { depth: 20 })]).toEqual([path, undefined])
      expect(path).toMatch(
        /^(settings\.md|types\/[a-z0-9-]+\.md|content\/[a-z0-9-]+\/[a-z0-9-]+\.md|files\/[\w-]+\/[^\\/]+|\.pocketorganizer\/export\.json)$/,
      )
      expect(path).not.toMatch(/[\p{Cc}\p{Cf}]|(^|\/)\.\.?(\/|$)/u)
    }
    const content = paths.filter(each => each.startsWith('content/'))
    expect(new Set(content).size).toBe(content.length)
    // Bo keeps his own name, and the one that would be the same gets a number. So does Con, which Windows keeps.
    expect(content).toEqual(
      expect.arrayContaining(['content/goat/bo.md', 'content/goat/bo-2.md', 'content/goat/con-2.md']),
    )
    expect(files.get('content/goat/bo.md')).toContain(`id: ${bo.id}`)
    expect(content.every(each => each.startsWith('content/goat/'))).toBe(true)
    expect(paths).toContain(`files/${photo}/_con.txt`)
    expect(files.get(content.find(each => files.get(each)!.includes(`id: ${ada.id}`))!)).toContain(
      `photos: [../../files/${photo}/_con.txt]`,
    )
    expect(bo.id).toBeTruthy()
  })

  test('the zip is never written with a path that could lead elsewhere', async () => {
    const time = new Date()
    for (const path of ['../a.md', '/a.md', 'a\\b.md', 'a/../b.md', 'a\u0000.md', 'C:/a.md']) {
      const writing = async () => {
        for await (const _ of writeZip([{ path, time, bytes: Buffer.from('x') }]));
      }
      await expect(writing(), path).rejects.toThrow(path)
    }
  })
})

test('an export takes as many queries for 40 entries as for 10', async () => {
  const sqlite = new Counting(':memory:')
  const db = connect(new NodeSqliteDialect(sqlite))
  await update(db)
  const world = await setUp(db)
  const { sam, goats } = world
  const scans = field(goats, 'Scans').id
  /** Entries that link to each other, each with a picture, a note with a file, and a field of its own. */
  const some = async (n: number, name: string) => {
    let before: string | undefined
    for (let i = 0; i < n; i++) {
      const photo = await put(world, sam, `${name} ${i}.txt`)
      const values = { name: `${name} ${i}`, photos: [photo], body: `See [it](file:${photo})` }
      const made = await make(
        sam,
        goats,
        { ...values, ...(before ? { friends: [before] } : {}) },
        {
          extra: [{ name: 'Horn', kind: 'number', value: i }],
        },
      )
      const scan = await put(world, sam, `scan ${i}.txt`)
      await sam.ask('POST', `/entries/${made.id}/log`, { field: scans, value: [scan], text: 'Seen', at: '2026-12-01' })
      before = made.id
    }
  }
  const count = async () => {
    sqlite.asked = []
    const { status, bytes } = await sam.ask('GET', `/export?type=${goats.id}`)
    expect(status).toBe(200)
    return { queries: sqlite.asked.filter(each => !/^(begin|commit|rollback)/i.test(each)).length, bytes }
  }
  await some(10, 'Few')
  const few = await count()
  await some(30, 'Many')
  const many = await count()
  expect(many.queries).toBe(few.queries)
  expect(many.bytes.length).toBeGreaterThan(few.bytes.length * 3)
  console.info(JSON.stringify({ few: few.queries, many: many.queries }))
})
