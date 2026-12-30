// What a cell keeps about its sends, so that lists can ask about it: how many, the last, and whether it changed since.

import { expect, test } from 'vitest'
import { checkVersion, update } from '../../src/server/data/database.ts'
import { onBothEngines } from './engines.ts'
import { setUp } from './sends-tools.ts'

onBothEngines('what a cell keeps about its sends', db => {
  test('compares with the send before, once the last is removed or made earlier', async () => {
    const { owner, make, write, blog, mark, cell, correct } = await setUp(db())
    const entry = await make({ name: 'Hi', code: 'C' })
    const sent = async () => (await cell(entry.id, 'en', blog.id))?.sent
    const first = await mark(entry.id, 'en', blog.id, { at: '2026-12-10T10:00:00Z' })
    await write(entry.id, { name: 'Hello' })
    const second = await mark(entry.id, 'en', blog.id, { at: '2026-12-12T10:00:00Z' })
    expect(await sent()).toEqual({ times: 2, last: '2026-12-12T10:00:00.000Z', changed: false })
    // The first is the last now, and it said "Hi".
    expect((await correct(owner, second, { at: '2026-12-09T10:00:00Z' })).status).toBe(200)
    expect(await sent()).toEqual({ times: 2, last: '2026-12-10T10:00:00.000Z', changed: true })
    expect((await owner.ask('DELETE', `/sends/${first.id}`)).status).toBe(200)
    expect(await sent()).toEqual({ times: 1, last: '2026-12-09T10:00:00.000Z', changed: false })
    expect((await owner.ask('DELETE', `/sends/${second.id}`)).status).toBe(200)
    expect(await sent()).toBeUndefined()
  })

  test('is not changed any more once what went out is written back', async () => {
    const { make, write, blog, mark, cell } = await setUp(db())
    const entry = await make({ name: 'Hi', code: 'C' })
    await mark(entry.id, 'en', blog.id)
    await write(entry.id, { name: 'Hello' })
    expect((await cell(entry.id, 'en', blog.id))!.sent!.changed).toBe(true)
    await write(entry.id, { name: 'Hi' })
    expect((await cell(entry.id, 'en', blog.id))!.sent!.changed).toBe(false)
  })

  test('is worked out again when its type sends again, after a change while it did not', async () => {
    const { owner, make, write, blog, mark, cell, article } = await setUp(db())
    const entry = await make({ name: 'Hi', code: 'C' })
    await mark(entry.id, 'en', blog.id)
    const turn = async (sending: boolean) => {
      const { marker } = (await owner.ask('GET', `/types/${article.id}`)).json
      expect((await owner.ask('PATCH', `/types/${article.id}`, { marker, sending })).status).toBe(200)
    }
    await turn(false)
    await write(entry.id, { name: 'Hello' })
    await turn(true)
    expect((await cell(entry.id, 'en', blog.id))!.sent!.changed).toBe(true)
  })

  test("changes with a running field's newest value", async () => {
    const { owner, make, blog, mark, cell, retype, article } = await setUp(db())
    await retype(article, fields => [...fields, { name: 'Status', kind: 'text', running: true }])
    const entry = await make({ name: 'Hi', code: 'C' })
    await mark(entry.id, 'en', blog.id)
    expect((await owner.ask('POST', `/entries/${entry.id}/log`, { field: 'status', value: 'Out' })).status).toBe(201)
    expect((await cell(entry.id, 'en', blog.id))!.sent!.changed).toBe(true)
  })

  test('changes when a field of its own becomes a shared field of its type', async () => {
    const { owner, blog, mark, cell, article } = await setUp(db())
    const extra = [{ name: 'Horn', kind: 'number', value: 4 }]
    const made = await owner.ask('POST', '/entries', { type: article.id, values: { name: 'Hi', code: 'C' }, extra })
    await mark(made.json.id, 'en', blog.id)
    const { marker } = (await owner.ask('GET', `/types/${article.id}`)).json
    const done = await owner.ask('POST', `/types/${article.id}/extra-fields/adopt`, {
      ref: 'extra:number:horn',
      marker,
    })
    expect([done.status, done.codes]).toEqual([200, []])
    expect((await cell(made.json.id, 'en', blog.id))!.sent!.changed).toBe(true)
  })

  test('is worked out for sends recorded before it was kept', async () => {
    const { make, write, blog, social, mark, cell } = await setUp(db())
    const entry = await make({ name: 'Hi', code: 'C' })
    await mark(entry.id, 'en', blog.id, { at: '2026-12-10T10:00:00Z' })
    await mark(entry.id, 'en', blog.id, { at: '2026-12-11T10:00:00Z' })
    await mark(entry.id, 'en', social.id, { at: '2026-12-12T10:00:00Z' })
    // Everything from the calendar on came after, so it goes first.
    await db().schema.dropIndex('log_once').execute()
    await db().schema.createIndex('log_once').on('log').columns(['brand_id', 'once']).unique().execute()
    for (const table of ['collection_files', 'collections'] as const) await db().schema.dropTable(table).execute()
    for (const table of ['log', 'sends']) await db().schema.alterTable(table).dropColumn('writer').execute()
    await db().schema.alterTable('types').dropColumn('language_files').execute()
    await db().schema.dropTable('downloads').execute()
    await db().schema.alterTable('types').dropColumn('lanes').execute()
    await db().schema.alterTable('entries').dropColumn('place').execute()
    await db().schema.dropIndex('sends_at').execute()
    for (const column of ['calendar', 'dates']) await db().schema.alterTable('types').dropColumn(column).execute()
    for (const column of ['sent_times', 'sent_last', 'sent_print', 'print'])
      await db().schema.alterTable('releases').dropColumn(column).execute()
    await db()
      .withTables<{ kysely_migration: { name: string } }>()
      .deleteFrom('kysely_migration')
      .where('name', 'in', [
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
    expect((await cell(entry.id, 'en', blog.id))!.sent).toEqual({
      times: 2,
      last: '2026-12-11T10:00:00.000Z',
      changed: false,
    })
    expect((await cell(entry.id, 'en', social.id))!.sent).toMatchObject({ times: 1, changed: false })
    // It goes on from there.
    await write(entry.id, { name: 'Hello' })
    expect((await cell(entry.id, 'en', blog.id))!.sent!.changed).toBe(true)
  })
})
