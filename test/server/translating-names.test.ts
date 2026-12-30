// What a file is called in other languages, and the names that have only one: of types, fields, choices, views
// and channels.

import { expect, test } from 'vitest'
import { type Database, update } from '../../src/server/data/database.ts'
import { readJson } from '../../src/server/data/tables.ts'
import type { Entry } from '../../src/shared/entries.ts'
import type { FileDetails } from '../../src/shared/files.ts'
import type { Channel } from '../../src/shared/sending.ts'
import type { Field } from '../../src/shared/types.ts'
import type { View } from '../../src/shared/views.ts'
import type { Browser } from './browser.ts'
import { onBothEngines } from './engines.ts'
import * as sample from './file-samples.ts'
import { upload } from './file-tools.ts'
import { makeType } from './history-tools.ts'
import { setUp } from './translating-tools.ts'

const title = { name: 'Name', kind: 'text', title: true }
const fr = (name: string) => ({ fr: { name } })

/** A type with a choice, a view of it, a channel and an entry. */
async function setUpPicks(db: Database) {
  const world = await setUp(db)
  const { owner } = world
  const pick = await makeType(owner, {
    ...{ name: 'Pick', plural: 'Picks', languages: true },
    fields: [title, { name: 'Mood', kind: 'choice', options: [{ name: 'Glad' }, { name: 'Sad' }] }],
  })
  const mood = pick.fields[1] as Field
  const view = (await owner.ask('POST', '/views', { type: pick.id, name: 'Board' })).json as View
  const channel = (await owner.ask('POST', '/channels', { name: 'Blog' })).json as Channel
  const entry = (
    await owner.ask('POST', '/entries', { type: pick.id, values: { name: 'One', mood: mood.options![0]!.id } })
  ).json as Entry
  return { ...world, pick, mood, glad: mood.options![0]!, view, channel, entry }
}

onBothEngines('the name of a file in other languages', db => {
  const read = async (who: Browser, id: string) => (await who.ask('GET', `/files/${id}`)).json as FileDetails

  test('keeps the ending of the file, and is merged', async () => {
    const world = await setUp(db())
    const { owner } = world
    const file = await upload(world, owner, 'beach.jpg', sample.jpeg())
    expect(file.translations).toEqual({})
    const ask = (body: object) => owner.ask('PATCH', `/files/${file.id}`, body)
    const first = await ask({ translations: { fr: { name: 'Plage', description: 'Une plage' } } })
    expect(first.status).toBe(200)
    expect(first.json.translations).toEqual({ fr: { name: 'Plage.jpg', description: 'Une plage' } })
    expect(first.json).toMatchObject({ name: 'beach.jpg', description: '' })
    // One that has the ending already is left as it is.
    expect((await ask({ translations: { de: { name: 'Strand.jpg' } } })).json.translations).toEqual({
      fr: { name: 'Plage.jpg', description: 'Une plage' },
      de: { name: 'Strand.jpg' },
    })
    const less = await ask({ translations: { fr: { description: '' }, de: { name: '' } } })
    expect(less.json.translations).toEqual({ fr: { name: 'Plage.jpg' } })
    expect((await read(owner, file.id)).translations).toEqual({ fr: { name: 'Plage.jpg' } })
    // Changing only the name leaves the translations.
    const renamed = await ask({ name: 'sea' })
    expect(renamed.json).toMatchObject({ name: 'sea.jpg', translations: { fr: { name: 'Plage.jpg' } } })
  })

  test('is made safe like the name is, and refused for a language that is not there, and nothing is saved', async () => {
    const world = await setUp(db())
    const { owner } = world
    const file = await upload(world, owner, 'beach.jpg', sample.jpeg())
    const ask = (translations: object) => owner.ask('PATCH', `/files/${file.id}`, { translations })
    // The ending of the file is added, so a name cannot make it into a program.
    const same = await owner.ask('PATCH', `/files/${file.id}`, { name: 'run.exe' })
    expect(same.json.name).toBe('run.exe.jpg')
    expect((await ask({ fr: { name: 'run.exe' } })).json.translations).toEqual({ fr: { name: 'run.exe.jpg' } })
    expect((await ask({ fr: { name: 'a/b\\c.svg' } })).json.translations.fr.name).toBe('c.svg.jpg')

    expect((await ask({ it: { name: 'Spiaggia' } })).codes).toEqual(['invalid_value translations.it'])
    expect((await ask({ de: { name: 'x'.repeat(300) } })).status).toBe(400)
    expect((await ask({ de: { color: 'x' } })).status).toBe(400)
    expect((await read(owner, file.id)).translations).toEqual({ fr: { name: 'c.svg.jpg' } })
  })
})

onBothEngines('the names of types, fields, choices, views and channels', db => {
  test('have no translations: one that is sent is refused, and nothing is saved', async () => {
    const { owner, pick, mood, view, channel } = await setUpPicks(db())
    const all = async () =>
      JSON.stringify(
        await Promise.all(['/types', '/views', '/channels'].map(async path => (await owner.ask('GET', path)).json)),
      )
    const before = await all()
    const type = { marker: pick.marker }
    const answers = [
      await owner.ask('POST', '/types', {
        ...{ name: 'Song', plural: 'Songs', icon: 'star', color: 'green', private: false, fields: [title] },
        translations: fr('Chanson'),
      }),
      await owner.ask('PATCH', `/types/${pick.id}`, { ...type, translations: fr('Choix') }),
      await owner.ask('PATCH', `/types/${pick.id}`, {
        ...type,
        fields: [pick.fields[0], { ...mood, translations: fr('Humeur') }],
      }),
      await owner.ask('PATCH', `/types/${pick.id}`, {
        ...type,
        fields: [pick.fields[0], { ...mood, options: [{ ...mood.options![0], translations: fr('Joyeux') }] }],
      }),
      await owner.ask('POST', '/views', { type: pick.id, name: 'Big', translations: fr('Gros') }),
      await owner.ask('PATCH', `/views/${view.id}`, { marker: view.marker, translations: fr('Tableau') }),
      await owner.ask('POST', '/channels', { name: 'Social', translations: fr('Réseau') }),
      await owner.ask('PATCH', `/channels/${channel.id}`, { marker: channel.marker, translations: fr('Blogue') }),
    ]
    expect(answers.map(each => [each.status, ...each.codes])).toEqual([
      [400, 'unknown_name translations'],
      [400, 'unknown_name translations'],
      [400, 'unknown_name fields.1.translations'],
      [400, 'unknown_name fields.1.options.0.translations'],
      [400, 'unknown_name translations'],
      [400, 'unknown_name translations'],
      [400, 'unknown_name translations'],
      [400, 'unknown_name translations'],
    ])
    expect(await all()).toBe(before)
  })
})

onBothEngines('names that were translated before they had one language', db => {
  test('stay in the database after the update and after saving, and are in no answer', async () => {
    const { owner, pick, mood, glad, view, channel, entry } = await setUpPicks(db())
    // As the version before kept them.
    const { fields } = await db()
      .selectFrom('types')
      .select('fields')
      .where('id', '=', pick.id)
      .executeTakeFirstOrThrow()
    const translated = readJson(fields).map(each =>
      each.id === mood.id
        ? {
            ...each,
            translations: { fr: { name: 'Humeur', help: 'Votre état' } },
            options: each.options!.map(one => (one.id === glad.id ? { ...one, translations: fr('Joyeux') } : one)),
          }
        : each,
    )
    const type = { fr: { name: 'Choix', plural: 'Choix', guidance: 'Écrire' } }
    await db()
      .updateTable('types')
      .set({ translations: JSON.stringify(type), fields: JSON.stringify(translated) })
      .where('id', '=', pick.id)
      .execute()
    await db()
      .updateTable('views')
      .set({ translations: JSON.stringify(fr('Tableau')) })
      .where('id', '=', view.id)
      .execute()
    const blog = JSON.stringify(fr('Blogue'))
    await db().updateTable('channels').set({ translations: blog }).where('id', '=', channel.id).execute()
    // The changes since then go, with what they made.
    await db().schema.dropIndex('log_once').execute()
    await db().schema.createIndex('log_once').on('log').columns(['brand_id', 'once']).unique().execute()
    for (const table of ['collection_files', 'collections'] as const) await db().schema.dropTable(table).execute()
    for (const table of ['log', 'sends'] as const) await db().schema.alterTable(table).dropColumn('writer').execute()
    await db().schema.alterTable('types').dropColumn('language_files').execute()
    await db().schema.dropTable('downloads').execute()
    await db()
      .withTables<{ kysely_migration: { name: string } }>()
      .deleteFrom('kysely_migration')
      .where('name', 'in', [
        '0020-names-in-one-language',
        '0021-downloads',
        '0022-language-files',
        '0023-writers',
        '0024-collections',
        '0025-log-once',
      ])
      .execute()

    await update(db())
    const kept = {
      type: {
        ...type,
        fields: [
          {
            id: mood.id,
            translations: { fr: { name: 'Humeur', help: 'Votre état' } },
            options: [{ id: glad.id, translations: fr('Joyeux') }],
          },
        ],
      },
      view: fr('Tableau'),
      channel: fr('Blogue'),
    }
    const stored = async () => {
      const one = (table: 'types' | 'views' | 'channels', id: string) =>
        db().selectFrom(table).select('translations').where('id', '=', id).executeTakeFirstOrThrow()
      const { fields } = await db()
        .selectFrom('types')
        .select('fields')
        .where('id', '=', pick.id)
        .executeTakeFirstOrThrow()
      expect(JSON.stringify(readJson(fields))).not.toContain('translations')
      return {
        type: readJson((await one('types', pick.id)).translations),
        view: readJson((await one('views', view.id)).translations),
        channel: readJson((await one('channels', channel.id)).translations),
      }
    }
    expect(await stored()).toEqual(kept)

    const answers = async () => {
      const grouped = encodeURIComponent(JSON.stringify({ group: { field: mood.id } }))
      const paths = [
        ...['/types', `/types/${pick.id}`, '/views', '/channels', `/entries/${entry.id}?language=fr`],
        ...[`/entries?type=${pick.id}&language=fr&shape=${grouped}`, `/board?type=${pick.id}&language=fr`],
        ...['/search?text=joyeux', '/search?text=humeur', `/entries/${entry.id}/story?language=fr`],
      ]
      const all = await Promise.all(paths.map(path => owner.ask('GET', path)))
      expect(all.map(each => each.status)).toEqual(paths.map(() => 200))
      return JSON.stringify(all.map(each => each.json))
    }
    const french = /Choix|Écrire|Humeur|Votre|Joyeux|Tableau|Blogue/
    expect(await answers()).not.toMatch(french)

    // Saving each again keeps them.
    const now = (await owner.ask('GET', `/types/${pick.id}`)).json
    const saved = await owner.ask('PATCH', `/types/${pick.id}`, {
      ...{ marker: now.marker, name: 'Choice', guidance: 'Write' },
      fields: now.fields.map((each: Field) => (each.id === mood.id ? { ...each, help: 'How' } : each)),
    })
    expect(saved.status).toBe(200)
    expect((await owner.ask('PATCH', `/views/${view.id}`, { marker: view.marker, name: 'Lanes' })).status).toBe(200)
    const renamed = await owner.ask('PATCH', `/channels/${channel.id}`, { marker: channel.marker, name: 'Site' })
    expect(renamed.status).toBe(200)
    expect(await stored()).toEqual(kept)
    expect(JSON.stringify([saved.json, renamed.json])).not.toMatch(french)
    expect(await answers()).not.toMatch(french)
  })
})
