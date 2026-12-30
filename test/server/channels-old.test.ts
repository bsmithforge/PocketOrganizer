// An install from before channels.

import { expect, test } from 'vitest'
import { checkVersion, update } from '../../src/server/data/database.ts'
import { readJson } from '../../src/server/data/tables.ts'
import { setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'

onBothEngines('an install from before channels', db => {
  test('gives Send to Admins and Editors who were there, and not to Viewers', async () => {
    const { owner, add } = await setUpInstall(db())
    const level = { usual: 'view', types: {} }
    const people = {
      admin: await add('Ad', { role: 'admin', ...level, permissions: ['types', 'people'] }),
      editor: await add('Ed', { role: 'editor', usual: 'edit', types: {}, permissions: [] }),
      viewer: await add('Vi', { role: 'viewer', ...level, permissions: ['people'] }),
    }
    const invited = await owner.ask('POST', '/invitations', {
      email: 'later@example.com',
      access: { role: 'editor', usual: 'edit', types: {}, permissions: [] },
    })
    expect(invited.status).toBe(201)
    const invitedViewer = await owner.ask('POST', '/invitations', {
      email: 'later2@example.com',
      access: { role: 'viewer', ...level, permissions: [] },
    })
    // Make it look like it did before: without Send, and without the tables of this step.
    const members = () => db().selectFrom('members').select(['user_id', 'access']).execute()
    for (const row of await members()) {
      const access = readJson(row.access) as { permissions: string[]; role: string }
      if (access.role === 'owner') continue
      const stored = { ...access, permissions: access.permissions.filter(each => each !== 'send') }
      await db()
        .updateTable('members')
        .set({ access: JSON.stringify(stored) })
        .where('user_id', '=', row.user_id)
        .execute()
    }
    for (const row of await db().selectFrom('invitations').select(['id', 'access']).execute()) {
      const access = readJson(row.access) as { permissions: string[] }
      const stored = { ...access, permissions: access.permissions.filter(each => each !== 'send') }
      await db()
        .updateTable('invitations')
        .set({ access: JSON.stringify(stored) })
        .where('id', '=', row.id)
        .execute()
    }
    // The calendar, boards, downloads and the files of several languages came after, so they go first.
    await db().schema.dropIndex('log_once').execute()
    await db().schema.createIndex('log_once').on('log').columns(['brand_id', 'once']).unique().execute()
    for (const table of ['collection_files', 'collections'] as const) await db().schema.dropTable(table).execute()
    for (const table of ['log', 'sends'] as const) await db().schema.alterTable(table).dropColumn('writer').execute()
    await db().schema.alterTable('types').dropColumn('language_files').execute()
    await db().schema.dropTable('downloads').execute()
    await db().schema.alterTable('types').dropColumn('lanes').execute()
    await db().schema.alterTable('entries').dropColumn('place').execute()
    await db().schema.dropIndex('sends_at').execute()
    for (const column of ['calendar', 'dates']) await db().schema.alterTable('types').dropColumn(column).execute()
    // Sends came after channels, so they go first.
    await db().schema.dropTable('send_files').execute()
    await db().schema.dropTable('sends').execute()
    await db().schema.dropTable('releases').execute()
    await db().schema.dropTable('channels').execute()
    await db().schema.alterTable('types').dropColumn('sending').execute()
    await db().schema.alterTable('types').dropColumn('channels').execute()
    await db()
      .withTables<{ kysely_migration: { name: string } }>()
      .deleteFrom('kysely_migration')
      .where('name', 'in', [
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
      ])
      .execute()
    expect(await checkVersion(db())).toBe('old')
    await update(db())
    expect(await checkVersion(db())).toBe('current')

    const sends = async (id: string) => {
      const row = await db().selectFrom('members').select('access').where('user_id', '=', id).executeTakeFirstOrThrow()
      return (readJson(row.access) as { permissions: string[] }).permissions
    }
    expect(await sends(people.admin.id)).toEqual(expect.arrayContaining(['types', 'people', 'send']))
    expect(await sends(people.editor.id)).toEqual(['send'])
    expect(await sends(people.viewer.id)).toEqual(['people'])
    const waiting = await db().selectFrom('invitations').select('access').execute()
    const roles = waiting.map(each => readJson(each.access) as { role: string; permissions: string[] })
    expect(roles.find(each => each.role === 'editor')!.permissions).toContain('send')
    expect(roles.find(each => each.role === 'viewer')!.permissions).not.toContain('send')
    expect(invitedViewer.status).toBe(201)
    expect((await owner.ask('GET', '/channels')).json.items).toEqual([])
    expect((await owner.ask('GET', '/types')).json.items ?? []).toEqual([])
    // Running it again changes nothing.
    await update(db())
    expect(await sends(people.editor.id)).toEqual(['send'])
  })
})
