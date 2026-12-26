import { DatabaseSync } from 'node:sqlite'
import { setTimeout as pause } from 'node:timers/promises'
import { PGlite } from '@electric-sql/pglite'
import { PGliteDialect } from 'kysely'
import { Migrator } from 'kysely/migration'
import { expect, test } from 'vitest'
import { json } from '../../src/server/data/column-types.ts'
import { checkVersion, connect, type Database, save, update } from '../../src/server/data/database.ts'
import { migrations } from '../../src/server/data/migrations/index.ts'
import { NodeSqliteDialect } from '../../src/server/data/sqlite.ts'
import { readJson, type Tables } from '../../src/server/data/tables.ts'
import { inWords } from '../../src/shared/fields/index.ts'
import type { Field } from '../../src/shared/types.ts'
import { setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { upload } from './file-tools.ts'
import {
  changed,
  edit,
  history,
  kindsOf,
  look,
  make,
  opens,
  put as putFile,
  restore,
  setUp,
  version,
} from './history-tools.ts'

const put = (db: Database, name: string, value: unknown = {}) =>
  db
    .insertInto('install_settings')
    .values({ name, value: JSON.stringify(value) })
    .execute()
/** Makes it an install from before these migrations, without their tables. */
async function goBack(db: Database, tables: (keyof Tables)[], names: string[]) {
  // The home screens, the settings, the languages, the translations, sending, the calendar and boards came after
  // history, so they go first.
  if (names.includes('0025-log-once')) {
    await db.schema.dropIndex('log_once').execute()
    await db.schema.createIndex('log_once').on('log').columns(['brand_id', 'once']).unique().execute()
  }
  if (names.includes('0024-collections'))
    for (const table of ['collection_files', 'collections'] as const) await db.schema.dropTable(table).execute()
  if (names.includes('0023-writers'))
    for (const table of ['log', 'sends'] as const) await db.schema.alterTable(table).dropColumn('writer').execute()
  if (names.includes('0022-language-files')) await db.schema.alterTable('types').dropColumn('language_files').execute()
  if (names.includes('0021-downloads')) await db.schema.dropTable('downloads').execute()
  if (names.includes('0019-boards')) await dropBoards(db)
  if (names.includes('0017-calendar')) {
    await db.schema.dropIndex('sends_at').execute()
    for (const column of ['calendar', 'dates']) await db.schema.alterTable('types').dropColumn(column).execute()
  }
  if (names.includes('0015-sends'))
    for (const table of ['send_files', 'sends'] as const) await db.schema.dropTable(table).execute()
  if (names.includes('0014-sending')) await dropSending(db)
  if (names.includes('0013-translations')) await dropTranslations(db)
  if (names.includes('0012-languages')) await dropLanguages(db)
  if (names.includes('0010-home')) await db.schema.dropTable('homes').execute()
  if (names.includes('0011-settings'))
    for (const column of ofSettings) await db.schema.alterTable('brands').dropColumn(column).execute()
  for (const table of tables) await db.schema.dropTable(table).execute()
  const done = db.withTables<{ kysely_migration: { name: string } }>().deleteFrom('kysely_migration')
  await done.where('name', 'in', names).execute()
}
async function dropBoards(db: Database) {
  await db.schema.alterTable('types').dropColumn('lanes').execute()
  await db.schema.alterTable('entries').dropColumn('place').execute()
}
async function dropSending(db: Database) {
  for (const table of ['releases', 'channels'] as const) await db.schema.dropTable(table).execute()
  for (const column of ['sending', 'channels']) await db.schema.alterTable('types').dropColumn(column).execute()
}
const ofLanguages = ['languages', 'language'] as const
const withTranslations = ['types', 'views', 'files', 'log'] as const
async function dropTranslations(db: Database) {
  const there = (await db.introspection.getTables()).map(table => table.name)
  for (const table of withTranslations)
    if (there.includes(table)) await db.schema.alterTable(table).dropColumn('translations').execute()
}
async function dropLanguages(db: Database) {
  await db.schema.dropTable('languages').execute()
  for (const column of ofLanguages) await db.schema.alterTable('types').dropColumn(column).execute()
}
const ofSettings = ['color', 'logo', 'versions', 'marker'] as const
const ofHome = [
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
/** Sets up an install on a database from before the settings, which the code of today can't read without their columns. */
async function setUpOld(db: Database) {
  const brands = () => db.schema.alterTable('brands')
  await brands().addColumn('color', 'text').execute()
  await brands().addColumn('logo', 'text').execute()
  await brands()
    .addColumn('versions', 'integer', column => column.notNull().defaultTo(50))
    .execute()
  await brands()
    .addColumn('marker', 'integer', column => column.notNull().defaultTo(1))
    .execute()
  // Today's code also lists the languages of a place and says which a type was written in.
  await db.schema
    .createTable('languages')
    .addColumn('brand_id', 'text', column => column.notNull())
    .addColumn('code', 'text', column => column.notNull())
    .addColumn('place', 'integer', column => column.notNull())
    .addColumn('removed_at', 'text')
    .execute()
  const types = () => db.schema.alterTable('types')
  await types()
    .addColumn('languages', 'integer', column => column.notNull().defaultTo(0))
    .execute()
  await types()
    .addColumn('language', 'text', column => column.notNull().defaultTo('en'))
    .execute()
  // And what each of them says in other languages.
  const there = (await db.introspection.getTables()).map(table => table.name)
  for (const table of withTranslations)
    if (there.includes(table))
      await db.schema
        .alterTable(table)
        .addColumn('translations', json(db as never), column => column.notNull().defaultTo('{}'))
        .execute()
  const install = await setUpInstall(db)
  for (const column of ofSettings) await brands().dropColumn(column).execute()
  await dropLanguages(db)
  await dropTranslations(db)
  return install
}
const ofHistory = ['revision_files', 'revisions', 'conversions'] as const
const ofFiles = ['log_files', 'file_uses', 'files'] as const
const names = async (db: Database) =>
  (await db.selectFrom('install_settings').select('name').orderBy('name').execute()).map(each => each.name)

onBothEngines('saving', db => {
  test('a save that fails leaves nothing behind', async () => {
    await expect(
      save(db(), async db => {
        await put(db, 'a')
        await pause(5)
        await put(db, 'b')
        throw new Error('stop')
      }),
    ).rejects.toThrow('stop')
    expect(await names(db())).toEqual([])
  })

  test('a save inside another one joins it', async () => {
    await expect(
      save(db(), async inside => {
        await put(inside, 'a')
        await save(db(), async db => {
          await put(db, 'b')
        })
        throw new Error('stop')
      }),
    ).rejects.toThrow('stop')
    expect(await names(db())).toEqual([])
  })

  test('one save failing does not undo another at the same time', async () => {
    const fails = save(db(), async db => {
      await put(db, 'a')
      await pause(20)
      throw new Error('stop')
    })
    await pause(5)
    const works = save(db(), async db => {
      await put(db, 'b')
    })
    await expect(fails).rejects.toThrow('stop')
    await works
    expect(await names(db())).toEqual(['b'])
  })

  // What PostgreSQL says when another save got in the way. Nothing in SQLite does, but the rule is the same.
  const inTheWay = (code: string) => Object.assign(new Error(`in the way ${code}`), { code })

  test.each(['23503', '23505', '40P01'])('a save that another got in the way of (%s) runs again, whole', async code => {
    let tries = 0
    const done = await save(db(), async db => {
      await put(db, `try${++tries}`)
      if (tries < 3) throw inTheWay(code)
      return 'done'
    })
    expect([done, tries]).toEqual(['done', 3])
    // Nothing from the two that failed is left.
    expect(await names(db())).toEqual(['try3'])
  })

  test('a save gives up after three tries and passes on the error', async () => {
    let tries = 0
    await expect(
      save(db(), async db => {
        await put(db, 'a')
        tries++
        throw inTheWay('23503')
      }),
    ).rejects.toThrow('in the way 23503')
    expect(tries).toBe(3)
    expect(await names(db())).toEqual([])
  })

  test('a save that fails for any other reason is not tried again', async () => {
    for (const error of [new Error('plain'), inTheWay('23502'), inTheWay('40001'), 'text', null]) {
      let tries = 0
      await expect(
        save(db(), async () => {
          tries++
          throw error
        }),
      ).rejects.toBe(error)
      expect(tries).toBe(1)
    }
  })

  test('a save inside another does not repeat by itself, only the outer one does', async () => {
    let [outer, inner] = [0, 0]
    await expect(
      save(db(), async db => {
        outer++
        await put(db, 'a')
        await save(db, async () => {
          inner++
          throw inTheWay('23505')
        })
      }),
    ).rejects.toThrow('in the way')
    expect([outer, inner]).toEqual([3, 3])
    expect(await names(db())).toEqual([])
  })

  test('a query that goes around an open save fails at once, instead of waiting for ever', async () => {
    await expect(
      save(db(), async () => {
        await put(db(), 'a')
      }),
    ).rejects.toThrow('inside a save')
    await put(db(), 'b')
    expect(await names(db())).toEqual(['b'])
  })

  test('stored details come back as they were', async () => {
    const value = { text: '[not a list] {"nor": this}', list: [1, null, 'é'], deep: { on: true } }
    await put(db(), 'a', value)
    const { value: stored } = await db().selectFrom('install_settings').select('value').executeTakeFirstOrThrow()
    expect(readJson(stored)).toEqual(value)
  })
})

onBothEngines('updating', db => {
  test('does nothing when there is nothing to do', async () => {
    await put(db(), 'a')
    expect(await checkVersion(db())).toBe('current')
    await update(db())
    expect(await names(db())).toEqual(['a'])
  })

  test('refuses a database from a newer version', async () => {
    await db()
      .withTables<{ kysely_migration: { name: string; timestamp: string } }>()
      .insertInto('kysely_migration')
      .values({ name: '9999-future', timestamp: 'now' })
      .execute()
    await expect(checkVersion(db())).rejects.toThrow('newer version')
  })
})

onBothEngines('an install from before names were spelled the American way', db => {
  test('calls what was cancelled canceled, and nothing else changes', async () => {
    await setUpInstall(db())
    const { brand_id, user_id } = await db()
      .selectFrom('members')
      .select(['brand_id', 'user_id'])
      .executeTakeFirstOrThrow()
    const old = db().withTables<{ invitations: Record<string, unknown>; activity: Record<string, unknown> }>()
    const invitation = (id: string, ended: string | null) => ({
      ...{ id, brand_id, email: `${id}@example.org`, access: '{}', hash: id, made_by: user_id },
      ...{ created_at: '2026-12-01', expires_at: '2026-12-08', ended, ended_at: ended && '2026-12-02' },
    })
    await old
      .insertInto('invitations')
      .values([invitation('a', 'cancelled'), invitation('b', 'used'), invitation('c', null)])
      .execute()
    const done = ['invitation_cancelled', 'password_link_cancelled', 'invitation_sent']
    await old
      .insertInto('activity')
      .values(done.map(action => ({ id: action, brand_id, user_id, action, details: '{}', at: '2026-12-02' })))
      .execute()
    await db().schema.dropIndex('log_once').execute()
    await db().schema.createIndex('log_once').on('log').columns(['brand_id', 'once']).unique().execute()
    for (const table of ['collection_files', 'collections'] as const) await db().schema.dropTable(table).execute()
    for (const table of ['log', 'sends'] as const) await db().schema.alterTable(table).dropColumn('writer').execute()
    await db().schema.alterTable('types').dropColumn('language_files').execute()
    await db().schema.dropTable('downloads').execute()
    await dropBoards(db())
    await db()
      .withTables<{ kysely_migration: { name: string } }>()
      .deleteFrom('kysely_migration')
      .where('name', 'in', [
        '0018-spelling',
        '0019-boards',
        '0020-names-in-one-language',
        '0021-downloads',
        '0022-language-files',
        '0023-writers',
        '0024-collections',
        '0025-log-once',
      ])
      .execute()
    expect(await checkVersion(db())).toBe('old')
    await update(db())

    const ended = await db()
      .selectFrom('invitations')
      .select(['id', 'ended'])
      .where('id', 'in', ['a', 'b', 'c'])
      .orderBy('id')
      .execute()
    expect(ended).toEqual([
      { id: 'a', ended: 'canceled' },
      { id: 'b', ended: 'used' },
      { id: 'c', ended: null },
    ])
    const actions = await db()
      .selectFrom('activity')
      .select(['id', 'action'])
      .where('id', 'in', done)
      .orderBy('id')
      .execute()
    expect(actions).toEqual([
      { id: 'invitation_cancelled', action: 'invitation_canceled' },
      { id: 'invitation_sent', action: 'invitation_sent' },
      { id: 'password_link_cancelled', action: 'password_link_canceled' },
    ])
  })
})

test.each([
  ['SQLite', () => new NodeSqliteDialect(new DatabaseSync(':memory:'))],
  ['PostgreSQL', () => new PGliteDialect({ pglite: new PGlite() })],
])('types made before there were entries know which field is their title (%s)', async (_, dialect) => {
  const db = connect(dialect())
  await new Migrator({ db, provider: { getMigrations: async () => migrations } }).migrateTo('0003-types')
  await setUpOld(db)
  const { brand_id, user_id } = await db.selectFrom('members').select(['brand_id', 'user_id']).executeTakeFirstOrThrow()
  const fields = [
    { id: 'f1', title: false },
    { id: 'f2', title: true },
  ]
  await db
    .withTables<{ types: Record<string, unknown> }>()
    .insertInto('types')
    .values({
      ...{ id: 't', brand_id, key: 't', name: 'T', plural: 'Ts', icon: 'star', color: 'blue', private: 0 },
      ...{ fields: JSON.stringify(fields), guidance: '', marker: 1, created_by: user_id, created_at: '2026-01-01' },
    })
    .execute()
  await update(db)
  expect(await db.selectFrom('types').select('title_field').execute()).toEqual([{ title_field: 'f2' }])
  await db.destroy()
})

onBothEngines('notes written before they were formatted text', db => {
  test('say exactly the same afterwards, also in what they said before a correction', async () => {
    const { owner } = await setUpInstall(db())
    const goat = { name: 'Goat', plural: 'Goats', icon: 'star', color: 'green', private: false }
    const fields = [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Weight', kind: 'number', running: true },
    ]
    const { json: type } = await owner.ask('POST', '/types', { ...goat, fields })
    const { json: entry } = await owner.ask('POST', '/entries', { type: type.id, values: { name: 'Juniper' } })
    const log = `/entries/${entry.id}/log`
    const said = ['1. one', '*x*', 'one\ntwo', 'a\n\n- b\n\n# c', '<b>x</b> [y](z) \\ _w_', 'fine']
    const ids: string[] = []
    for (const text of said) ids.push((await owner.ask('POST', log, { text })).json.id)
    const remark = (await owner.ask('POST', log, { field: 'weight', value: 6, text: '*x* 1. one' })).json.id

    // Make it look like it did before: plain text, also in what a note said before it was corrected.
    const rows = () => db().selectFrom('log').select(['id', 'text', 'earlier']).orderBy('id').execute()
    for (const [i, id] of ids.entries())
      await db().updateTable('log').set({ text: said[i]! }).where('id', '=', id).execute()
    const earlier = [{ at: '2026-12-01T10:00:00Z', text: '1. old', links: [], by: { id: 'x', name: 'Sam' } }]
    await db()
      .updateTable('log')
      .set({ earlier: JSON.stringify(earlier) })
      .where('id', '=', ids[1]!)
      .execute()
    // Files and the history came after notes, so an install from before notes has none of what they added.
    await goBack(db(), [...ofHistory, ...ofFiles], ['0007-notes', '0008-files', '0009-history', ...ofHome])
    const before = await rows()
    await update(db())

    const after = await rows()
    const read = (markdown: string) => inWords(markdown, { kind: 'rich_text' } as Field, 'UTC')
    const text = (id: string) => after.find(each => each.id === id)!.text
    // Each of them reads as it did, but is not mistaken for a list, a heading or formatting.
    expect(ids.map(text).map(each => read(each))).toEqual(said)
    expect(ids.slice(0, 3).map(text)).toEqual(['1\\. one', '\\*x\\*', 'one\\\ntwo'])
    expect(read(readJson(after.find(each => each.id === ids[1])!.earlier)[0]!.text)).toBe('1. old')
    // A remark beside a value is plain text, and the same as before.
    expect(text(remark)).toBe('*x* 1. one')
    expect(after.filter(each => !ids.includes(each.id)).map(each => each.text)).toEqual(
      before.filter(each => !ids.includes(each.id)).map(each => each.text),
    )
    await update(db())
    expect(await rows()).toEqual(after)
  })
})

test.each([
  ['SQLite', () => new NodeSqliteDialect(new DatabaseSync(':memory:'))],
  ['PostgreSQL', () => new PGliteDialect({ pglite: new PGlite() })],
])('an install that was made with the last version before files is updated by this one (%s)', async (_, dialect) => {
  const db = connect(dialect())
  await new Migrator({ db, provider: { getMigrations: async () => migrations } }).migrateTo('0007-notes')
  const { owner, app } = await setUpOld(db)
  expect(await checkVersion(db)).toBe('old')
  await update(db)
  expect(await checkVersion(db)).toBe('current')
  const goat = { name: 'Goat', plural: 'Goats', icon: 'star', color: 'green', private: false }
  const fields = [{ name: 'Name', kind: 'text', title: true }]
  const { json: type } = await owner.ask('POST', '/types', { ...goat, fields })
  const { json: entry } = await owner.ask('POST', '/entries', { type: type.id, values: { name: 'Juniper' } })
  expect((await owner.ask('POST', `/entries/${entry.id}/log`, { text: 'Hello' })).status).toBe(201)
  expect((await upload({ app }, owner, 'a.txt', 'hello')).name).toBe('a.txt')
  await db.destroy()
})

onBothEngines('an install from before there were files', db => {
  test('has what it had, and can use files from then on', async () => {
    const { owner, app } = await setUpInstall(db())
    const goat = { name: 'Goat', plural: 'Goats', icon: 'star', color: 'green', private: false }
    const fields = [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Weight', kind: 'number', running: true },
      { name: 'Photos', kind: 'file', many: true },
    ]
    const { json: type } = await owner.ask('POST', '/types', { ...goat, fields })
    const { json: entry } = await owner.ask('POST', '/entries', { type: type.id, values: { name: 'Juniper' } })
    const log = `/entries/${entry.id}/log`
    const note = (await owner.ask('POST', log, { text: 'first' })).json
    const fixed = (await owner.ask('PATCH', `${log}/${note.id}`, { marker: note.marker, text: 'second' })).json
    await owner.ask('POST', log, { field: 'weight', value: 5 })

    // Back to how it was: no tables for files, and a correction that was kept before notes could have files.
    await goBack(db(), [...ofHistory, ...ofFiles], ['0008-files', '0009-history', ...ofHome])
    // Take the correction as it is kept (what the log shows has other names), without its files.
    const kept = await db().selectFrom('log').select('earlier').where('id', '=', note.id).executeTakeFirstOrThrow()
    const old = (typeof kept.earlier === 'string' ? JSON.parse(kept.earlier) : kept.earlier).map(
      ({ files: _, ...each }: { files?: string[] }) => each,
    )
    await db()
      .updateTable('log')
      .set({ earlier: JSON.stringify(old) })
      .where('id', '=', note.id)
      .execute()
    await update(db())

    const now = (await owner.ask('GET', log)).json
    expect(now.files).toEqual([])
    expect(now.items.map((each: { text: string }) => each.text)).toEqual(['', 'second'])
    expect(now.items[1].earlier).toHaveLength(1)
    const after = (await owner.ask('GET', `/entries/${entry.id}`)).json
    expect(after.files).toEqual([])
    expect((await owner.ask('PATCH', `${log}/${note.id}`, { marker: fixed.marker, text: 'third' })).status).toBe(200)

    const file = await upload({ app }, owner, 'a.txt', 'hello')
    const used = await owner.ask('PATCH', `/entries/${entry.id}`, {
      marker: after.marker,
      values: { photos: [file.id] },
    })
    expect(used.status).toBe(200)
    expect(used.json.files.map((each: { id: string }) => each.id)).toEqual([file.id])
    await update(db())
    expect((await owner.ask('GET', `/files/${file.id}`)).status).toBe(200)
  })
})

onBothEngines('an install from before there was a history', db => {
  test('starts with one version of each entry, and nothing else changes', async () => {
    const world = await setUp(db())
    const { sam, ed, jo, vi, goats, vault } = world
    const photo = await putFile(world, ed)
    const gold = await make(sam, vault, { name: 'Gold' })
    const untouched = await make(ed, goats, { name: 'Untouched', nick: 'a' })
    const full = { body: `**x** ![p](file:${photo})`, weight: 2, mood: 'shy', friends: [untouched.id], photos: [photo] }
    const entry = await make(ed, goats, full, { extra: [{ name: 'Horn', kind: 'number', value: 1 }] })
    await edit(jo, entry, { nick: 'b' })
    const binned = await make(ed, goats, { name: 'Binned' })
    await ed.ask('DELETE', `/entries/${binned.id}`)
    const hourAgo = new Date(Date.now() - 3_600_000).toISOString()
    await db().updateTable('entries').set({ created_at: hourAgo }).where('id', '=', entry.id).execute()

    const tables = (await db().introspection.getTables())
      .map(each => each.name)
      .filter(
        each =>
          !/^(kysely|sqlite)_/.test(each) &&
          ![
            ...ofHistory,
            ...['homes', 'languages', 'channels', 'releases', 'sends', 'send_files', 'downloads'],
            ...['collections', 'collection_files'],
          ].includes(each),
      )
    const everything = async () => {
      const all: Record<string, unknown[]> = {}
      for (const name of tables) {
        const rows = await db()
          .selectFrom(name as 'entries')
          .selectAll()
          .execute()
        // The settings, the languages, the translations, sending, the calendar, boards, the files of several
        // languages and who wrote what was brought in are only there after the update.
        const later: Record<string, readonly string[]> = {
          brands: ofSettings,
          types: [
            ...ofLanguages,
            'translations',
            'sending',
            'channels',
            'calendar',
            'dates',
            'lanes',
            'language_files',
          ],
          entries: ['place'],
          views: ['translations'],
          files: ['translations'],
          log: ['translations', 'writer'],
        }
        // Admins and Editors may also plan what is sent, from then on.
        const withoutSend = ([key, value]: [string, unknown]) => {
          if (key !== 'access') return [key, value]
          const access = typeof value === 'string' ? JSON.parse(value) : value
          return [key, { ...access, permissions: access.permissions.filter((each: string) => each !== 'send') }]
        }
        const kept = (row: object) =>
          Object.entries(row)
            .filter(([key]) => !later[name]?.includes(key))
            .map(withoutSend)
        all[name] = rows.map(each => JSON.stringify(kept(each))).sort()
      }
      return all
    }
    await goBack(db(), [...ofHistory], ['0009-history', ...ofHome])
    const before = await everything()
    expect(before.entries).toHaveLength(4)
    expect(before.file_uses).not.toEqual([])
    expect(await checkVersion(db())).toBe('old')
    await update(db())
    expect(await everything()).toEqual(before)

    expect(await db().selectFrom('revisions').select('entry_id').execute()).toHaveLength(4)
    // What was never changed began with nothing. What was there before the others isn't known.
    for (const each of [untouched, binned]) expect(await kindsOf(sam, each)).toEqual(['added'])
    expect(await kindsOf(sam, gold)).toEqual(['added'])
    const { items } = await history(vi, entry)
    const now = await look(vi, entry)
    expect(items).toMatchObject([
      { kind: 'earliest', by: { name: 'Jo' }, since: hourAgo, at: now.changed.at, changes: [] },
    ])
    const { mood: _, ...values } = now.values
    const only = await version(vi, entry, 0)
    expect(only).toMatchObject({ kind: 'earliest', isNow: true, values })
    expect(only).not.toHaveProperty('was')

    // From then on it is like any other.
    await edit(ed, entry, { nick: 'c', photos: null, body: null })
    expect(await kindsOf(vi, entry)).toEqual(['changed', 'earliest'])
    expect((await changed(vi, entry)).map(each => each.name)).toEqual(['Nick', 'Body', 'Photos'])
    expect(await opens(jo, photo)).toBe(true)
    expect((await restore(jo, entry, 1)).values).toEqual(now.values)
    await update(db())
    expect(await kindsOf(vi, entry)).toHaveLength(3)
  })
})

onBothEngines('an install from before the home screens and settings', db => {
  test('keeps its place, with the usual versions and a first marker, and can use both from then on', async () => {
    const { owner } = await setUpInstall(db())
    const brand = () => db().selectFrom('brands').select(['id', 'name', 'time_zone']).executeTakeFirstOrThrow()
    const before = await brand()
    await goBack(db(), [], ofHome)
    expect(await checkVersion(db())).toBe('old')
    await update(db())

    expect(await checkVersion(db())).toBe('current')
    expect(await brand()).toEqual(before)
    const row = await db()
      .selectFrom('brands')
      .select(['color', 'logo', 'versions', 'marker'])
      .executeTakeFirstOrThrow()
    expect(row).toEqual({ color: null, logo: null, versions: 50, marker: 1 })
    expect(await db().selectFrom('homes').selectAll().execute()).toEqual([])
    const session = (await owner.ask('GET', '/session')).json
    expect(session).toMatchObject({ place: 'Harbour', look: { color: null, logo: null } })
    expect((await owner.ask('GET', '/brand')).json).toMatchObject({ versions: 50, marker: 1, timeZone: 'Europe/Paris' })
    expect((await owner.ask('PUT', '/home', { widgets: [{ id: 'r', kind: 'recent' }] })).status).toBe(200)
    await update(db())
    expect((await owner.ask('GET', '/home')).json.widgets).toHaveLength(1)
  })

  test('has a table of homes that goes with the person, and nothing else', async () => {
    const { owner, add } = await setUpInstall(db())
    const jo = await add('Jo')
    for (const who of [owner, jo]) await who.ask('PUT', '/home', { widgets: [{ id: 'r', kind: 'recent' }] })
    expect(await db().selectFrom('homes').select('user_id').execute()).toHaveLength(2)
    expect((await owner.ask('DELETE', `/members/${jo.id}`)).status).toBe(204)
    expect(await db().selectFrom('homes').select('user_id').execute()).toHaveLength(1)
  })
})
