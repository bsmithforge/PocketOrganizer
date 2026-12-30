import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from 'node:fs'
import { setImmediate as pause } from 'node:timers/promises'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { makeBackup, restoreBackup } from '../../src/server/backup.ts'
import type { Database } from '../../src/server/data/database.ts'
import { looksTemporary, openFolder, places } from '../../src/server/data/folder.ts'
import { migrations } from '../../src/server/data/migrations/index.ts'
import { temporaryFolder } from './temporary.ts'

vi.spyOn(console, 'log').mockImplementation(() => {})

const put = (db: Database, name: string) => db.insertInto('install_settings').values({ name, value: '{}' }).execute()
const everyName = async (db: Database) =>
  (await db.selectFrom('install_settings').select('name').orderBy('name').execute()).map(each => each.name)
/** Without the one that the app adds by itself. */
const names = async (db: Database) => (await everyName(db)).filter(each => each !== 'copies')

/** Makes an install with one setting and one uploaded file, then stops it. */
async function install(name = 'kept') {
  const folder = temporaryFolder()
  const opened = await openFolder(folder)
  await put(opened.db, name)
  writeFileSync(`${places(folder).files}/photo.jpg`, name)
  await opened.close()
  return { folder, place: places(folder), secret: opened.secret }
}

async function contents(folder: string) {
  const { db, secret, close } = await openFolder(folder)
  const found = { names: await names(db), secret, photo: readFileSync(`${places(folder).files}/photo.jpg`, 'utf8') }
  await close()
  return found
}

describe('opening the data folder', () => {
  test('everything is still there the next time', async () => {
    const { folder, place, secret } = await install()
    expect(secret).toHaveLength(43)
    expect(statSync(place.secret).mode & 0o777).toBe(0o600)
    expect(await contents(folder)).toEqual({ names: ['kept'], secret, photo: 'kept' })
  })

  test('what lists and searches need is made before anyone can ask for it', async () => {
    const { db, close } = await openFolder(temporaryFolder())
    expect(await everyName(db)).toEqual(['copies'])
    await close()
  })

  test('only one copy of the app can use it', async () => {
    const folder = temporaryFolder()
    const { close } = await openFolder(folder)
    await expect(restoreBackup(folder, folder)).rejects.toThrow('already running')
    await close()
    await (await openFolder(folder)).close()
  })

  test.each(['database-missing', 'database-empty', 'only-helper-files'])(
    'refuses to start with nothing: %s',
    async how => {
      const { folder, place } = await install()
      if (how === 'database-empty') truncateSync(place.database)
      else rmSync(place.database)
      if (how === 'only-helper-files') {
        rmSync(place.secret)
        rmSync(place.files, { recursive: true })
        writeFileSync(`${place.database}-wal`, 'x')
      }
      await expect(openFolder(folder)).rejects.toThrow('missing or empty')
    },
  )

  test('refuses a damaged database, and leaves it as it was', async () => {
    for (const damage of ['start', 'middle'] as const) {
      const { folder, place } = await install()
      const bytes = readFileSync(place.database)
      bytes.fill(0x5a, ...((damage === 'start' ? [0, 64] : [4096, bytes.length - 4096]) as [number, number]))
      writeFileSync(place.database, bytes)
      await expect(openFolder(folder), damage).rejects.toThrow('damaged')
      expect(readFileSync(place.database).equals(bytes)).toBe(true)
    }
  })
})

describe('updating the database', () => {
  afterEach(() => {
    delete migrations['9000-test']
  })

  test('keeps a copy from before, and only the newest three', async () => {
    const { folder, place } = await install()
    for (const day of [1, 2, 3]) {
      await makeBackup(folder)
      writeFileSync(`${place.backups}/before-update-2020-01-0${day}-000000.db`, '')
    }
    migrations['9000-test'] = { up: db => db.schema.createTable('extra').addColumn('a', 'text').execute() }
    expect((await contents(folder)).names).toEqual(['kept'])
    const copies = readdirSync(place.backups)
      .filter(name => name.startsWith('before-update-'))
      .sort()
    expect(copies).toHaveLength(3)
    expect(readdirSync(place.backups).filter(name => /-(wal|shm)$/.test(name))).toEqual([])
    expect(copies[0]).toContain('2020-01-02')

    // The copy can be put back, and has none of the update in it.
    await restoreBackup(folder, copies[2]!)
    delete migrations['9000-test']
    expect((await contents(folder)).names).toEqual(['kept'])
  })

  test('an update that fails changes nothing', async () => {
    const { folder } = await install()
    migrations['9000-test'] = {
      async up(db) {
        await db.schema.createTable('extra').addColumn('a', 'text').execute()
        await db.deleteFrom('install_settings').execute()
        throw new Error('bad update')
      },
    }
    await expect(openFolder(folder)).rejects.toThrow('bad update')
    delete migrations['9000-test']
    const { db, close } = await openFolder(folder)
    expect(await names(db)).toEqual(['kept'])
    expect((await db.introspection.getTables()).map(table => table.name)).not.toContain('extra')
    await close()
  })

  test('refuses a database from a newer version', async () => {
    const { folder } = await install()
    migrations['9000-test'] = { up: async () => {} }
    await (await openFolder(folder)).close()
    delete migrations['9000-test']
    await expect(openFolder(folder)).rejects.toThrow('newer version')
  })
})

describe('backups', () => {
  test('are complete, even while the app is saving', async () => {
    const { folder, secret } = await install()
    const { db, close } = await openFolder(folder)
    let saving = true
    const busy = (async () => {
      for (let i = 0; saving; i++) {
        await put(db, `later-${i}`)
        await pause()
      }
    })()
    const backup = await makeBackup(folder)
    saving = false
    await busy
    await close()

    const elsewhere = temporaryFolder()
    expect(await restoreBackup(elsewhere, backup)).toBeUndefined()
    const restored = await contents(elsewhere)
    expect(restored).toMatchObject({ secret, photo: 'kept' })
    expect(restored.names).toContain('kept')
    expect(readdirSync(elsewhere).sort()).toEqual([
      'backups',
      'database.db',
      'files',
      'running.lock',
      'secret',
      'themes',
      'uploads',
    ])
  })

  test('one of a database from before there were files works, and leaves nothing beside it', async () => {
    const { folder } = await install()
    const opened = await openFolder(folder)
    await opened.db.schema.dropIndex('log_once').execute()
    await opened.db.schema.createIndex('log_once').on('log').columns(['brand_id', 'once']).unique().execute()
    for (const table of ['collection_files', 'collections'] as const) await opened.db.schema.dropTable(table).execute()
    for (const table of ['log', 'sends'] as const)
      await opened.db.schema.alterTable(table).dropColumn('writer').execute()
    await opened.db.schema.alterTable('types').dropColumn('language_files').execute()
    await opened.db.schema.dropTable('downloads').execute()
    await opened.db.schema.alterTable('types').dropColumn('lanes').execute()
    await opened.db.schema.alterTable('entries').dropColumn('place').execute()
    for (const table of ['send_files', 'sends', 'releases', 'channels'])
      await opened.db.schema.dropTable(table).execute()
    for (const column of ['sending', 'channels', 'calendar', 'dates'])
      await opened.db.schema.alterTable('types').dropColumn(column).execute()
    for (const table of ['types', 'views', 'files', 'log'])
      await opened.db.schema.alterTable(table).dropColumn('translations').execute()
    await opened.db.schema.dropTable('languages').execute()
    for (const column of ['languages', 'language'])
      await opened.db.schema.alterTable('types').dropColumn(column).execute()
    await opened.db.schema.dropTable('homes').execute()
    for (const column of ['color', 'logo', 'versions', 'marker'])
      await opened.db.schema.alterTable('brands').dropColumn(column).execute()
    const later = ['revision_files', 'revisions', 'conversions', 'log_files', 'file_uses', 'files'] as const
    for (const table of later) await opened.db.schema.dropTable(table).execute()
    const migration = opened.db.withTables<{ kysely_migration: { name: string } }>().deleteFrom('kysely_migration')
    const ended = [
      '0008-files',
      '0009-history',
      '0010-home',
      '0011-settings',
      '0012-languages',
      '0013-translations',
      '0014-sending',
      '0015-sends',
      '0016-sent-cells',
      '0017-calendar',
      '0018-spelling',
      '0019-boards',
      '0020-names-in-one-language',
      '0021-downloads',
      '0022-language-files',
      '0023-writers',
      '0024-collections',
      '0025-log-once',
    ]
    await migration.where('name', 'in', ended).execute()
    const backup = await makeBackup(folder)
    await opened.close()

    expect(readdirSync(backup).sort()).toEqual(['database.db', 'files', 'secret', 'themes'])
    const elsewhere = temporaryFolder()
    await restoreBackup(elsewhere, backup)
    const restored = await openFolder(elsewhere)
    expect(await names(restored.db)).toEqual(['kept'])
    expect((await restored.db.introspection.getTables()).map(table => table.name)).toContain('files')
    await restored.close()
  })

  test('hold the themes, as they are and without their history, and bring them back', async () => {
    const { folder, place } = await install()
    const linked = temporaryFolder()
    writeFileSync(`${linked}/theme.css`, 'linked')
    mkdirSync(`${place.themes}/mine/.git`, { recursive: true })
    writeFileSync(`${place.themes}/mine/.git/HEAD`, 'history')
    writeFileSync(`${place.themes}/mine/theme.css`, 'mine')
    symlinkSync(linked, `${place.themes}/away`)
    const backup = await makeBackup(folder)

    expect(readdirSync(`${backup}/themes`).sort()).toEqual(['away', 'mine'])
    expect(readdirSync(`${backup}/themes/mine`)).toEqual(['theme.css'])
    // Not a link any more, so that it stays whatever happens to the folder it came from.
    expect(lstatSync(`${backup}/themes/away`).isSymbolicLink()).toBe(false)
    expect(readFileSync(`${backup}/themes/away/theme.css`, 'utf8')).toBe('linked')

    const elsewhere = temporaryFolder()
    await restoreBackup(elsewhere, backup)
    expect(readFileSync(`${places(elsewhere).themes}/mine/theme.css`, 'utf8')).toBe('mine')
    expect(readFileSync(`${places(elsewhere).themes}/away/theme.css`, 'utf8')).toBe('linked')
  })

  test('from before there were themes leave the present ones alone when restored', async () => {
    const { folder, place } = await install()
    const backup = await makeBackup(folder)
    rmSync(`${backup}/themes`, { recursive: true })
    mkdirSync(`${place.themes}/mine`)
    writeFileSync(`${place.themes}/mine/theme.css`, 'mine')

    await restoreBackup(folder, backup)
    expect(readFileSync(`${place.themes}/mine/theme.css`, 'utf8')).toBe('mine')
    expect(await contents(folder)).toMatchObject({ names: ['kept'] })
  })

  test('restoring keeps what was there before', async () => {
    const { folder } = await install('first')
    const backup = (await makeBackup(folder)).split('/').at(-1)!
    const { db, close } = await openFolder(folder)
    await put(db, 'second')
    writeFileSync(`${places(folder).files}/photo.jpg`, 'changed')
    await close()

    const replaced = await restoreBackup(folder, backup)
    expect(await contents(folder)).toMatchObject({ names: ['first'], photo: 'first' })
    await restoreBackup(folder, replaced!)
    expect(await contents(folder)).toMatchObject({ names: ['first', 'second'], photo: 'changed' })
  })

  test('a bad backup never replaces anything', async () => {
    const { folder } = await install()
    const other = await install('other')
    const bad = await makeBackup(other.folder)
    const database = readFileSync(`${bad}/database.db`)
    writeFileSync(`${bad}/database.db`, database.fill(0x5a, 4096, database.length - 4096))
    await expect(restoreBackup(folder, bad)).rejects.toThrow('damaged')
    writeFileSync(`${bad}/database.db`, '')
    await expect(restoreBackup(folder, bad)).rejects.toThrow('empty')
    await expect(restoreBackup(folder, temporaryFolder())).rejects.toThrow("isn't a PocketOrganizer backup")
    await expect(restoreBackup(folder, 'nowhere')).rejects.toThrow('There is no backup')
    expect((await contents(folder)).names).toEqual(['kept'])
    expect(existsSync(`${folder}/restoring`)).toBe(false)
  })
})

test('knows when the folder would vanish with its container', () => {
  const root = '1 0 0:1 / / rw - overlay overlay rw'
  const volume = '2 1 8:1 /volumes/x /data rw,relatime - ext4 /dev/sda1 rw'
  expect(looksTemporary('/data', [root])).toBe(true)
  expect(looksTemporary('/data', [root, volume])).toBe(false)
  expect(looksTemporary('/data/inside', [root, volume])).toBe(false)
  expect(looksTemporary('/database', [root, volume])).toBe(true)
  expect(looksTemporary('/data', [root, volume.replace('ext4', 'tmpfs')])).toBe(true)
  expect(looksTemporary('/home/me/data', [root.replaceAll('overlay', 'ext4')])).toBe(false)
  expect(looksTemporary('/data', [])).toBe(false)
})
