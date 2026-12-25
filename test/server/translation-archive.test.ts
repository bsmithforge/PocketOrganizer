// Legacy setup translations are kept for recovery when the pre-release schema stops exposing them.

import { expect, test } from 'vitest'
import { update } from '../../src/server/data/database.ts'
import { newId } from '../../src/server/data/ids.ts'
import { readJson } from '../../src/server/data/tables.ts'
import type { EntryType } from '../../src/shared/types.ts'
import { setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'

onBothEngines(
  'setup translation archive',
  db => {
    test('archives type, field, option, view and channel translations before hiding them', async () => {
      const { owner } = await setUpInstall(db())
      const made = await owner.ask('POST', '/types', {
        name: 'Pick',
        plural: 'Picks',
        icon: 'star',
        color: 'green',
        private: false,
        fields: [
          { name: 'Name', kind: 'text', title: true },
          { name: 'Mood', kind: 'choice', options: [{ name: 'Glad' }] },
        ],
      })
      const type = made.json as EntryType
      const stored = await db()
        .selectFrom('types')
        .select(['id', 'brand_id', 'fields'])
        .where('id', '=', type.id)
        .executeTakeFirstOrThrow()
      const fields = readJson(stored.fields) as unknown as (Record<string, unknown> & {
        id: string
        options?: { id: string }[]
      })[]
      const translatedFields = fields.map((field, index) => ({
        ...field,
        ...(index === 0 ? { translations: { fr: { name: 'Nom' } } } : {}),
        ...(field.options
          ? { options: field.options.map(option => ({ ...option, translations: { fr: { name: 'Joyeux' } } })) }
          : {}),
      }))
      await db()
        .updateTable('types')
        .set({
          translations: JSON.stringify({ fr: { name: 'Choix', plural: 'Choix' } }),
          fields: JSON.stringify(translatedFields),
        })
        .where('id', '=', type.id)
        .execute()

      const view = newId()
      await db()
        .insertInto('views')
        .values({
          id: view,
          brand_id: stored.brand_id,
          type_id: type.id,
          user_id: (await db().selectFrom('users').select('id').executeTakeFirstOrThrow()).id,
          name: 'Board',
          shared: 0,
          shape: JSON.stringify({ match: 'all', conditions: [], sort: [], group: null, columns: null }),
          translations: JSON.stringify({ fr: { name: 'Tableau' } }),
          marker: 1,
          created_at: new Date().toISOString(),
        })
        .execute()
      const channel = newId()
      await db()
        .insertInto('channels')
        .values({
          id: channel,
          brand_id: stored.brand_id,
          name: 'Social',
          translations: JSON.stringify({ fr: { name: 'Sociale' } }),
          languages: JSON.stringify([]),
          formatted: 1,
          marker: 1,
          created_at: new Date().toISOString(),
          removed_at: null,
        })
        .execute()

      await update(db())
      const archived = await db()
        .selectFrom('setup_translation_archive')
        .select(['path', 'translations'])
        .where('brand_id', '=', stored.brand_id)
        .orderBy('path')
        .execute()
      expect(archived.map(each => each.path)).toEqual([
        `channel/${channel}`,
        `field/${type.id}/${fields[0]!.id}`,
        `option/${type.id}/${fields[1]!.id}/${fields[1]!.options![0]!.id}`,
        `type/${type.id}`,
        `view/${view}`,
      ])
      expect(readJson(archived[3]!.translations)).toEqual({ fr: { name: 'Choix', plural: 'Choix' } })
      expect((await owner.ask('GET', `/types/${type.id}`)).json).not.toHaveProperty('translations')
      expect((await owner.ask('GET', '/views')).json.items[0]).not.toHaveProperty('translations')
      expect((await owner.ask('GET', '/channels')).json.items[0]).not.toHaveProperty('translations')
    })
  },
  '0019-boards',
)
