import type { Kysely } from 'kysely'
import { json } from '../column-types.ts'

type LegacyTranslation = string | Record<string, Record<string, string>>
type LegacyField = { id: string; translations?: LegacyTranslation; options?: LegacyOption[] }
type LegacyOption = { id: string; translations?: LegacyTranslation }

const read = (value: LegacyTranslation | undefined) => {
  if (value === undefined) return {}
  return typeof value === 'string' ? JSON.parse(value) : value
}

const nonempty = (value: LegacyTranslation | undefined) => {
  const translations = read(value)
  return Object.keys(translations).length ? translations : undefined
}

export async function up(db: Kysely<unknown>) {
  await db.schema
    .createTable('setup_translation_archive')
    .addColumn('brand_id', 'text', column => column.notNull().references('brands.id').onDelete('cascade'))
    .addColumn('path', 'text', column => column.notNull())
    .addColumn('translations', json(db), column => column.notNull())
    .addColumn('archived_at', 'text', column => column.notNull())
    .addPrimaryKeyConstraint('setup_translation_archive_key', ['brand_id', 'path'])
    .execute()

  const source = db as Kysely<{
    types: { brand_id: string; id: string; translations: LegacyTranslation; fields: LegacyTranslation }
    views: { brand_id: string; id: string; translations: LegacyTranslation }
    channels: { brand_id: string; id: string; translations: LegacyTranslation }
    setup_translation_archive: {
      brand_id: string
      path: string
      translations: string
      archived_at: string
    }
  }>
  const archived: {
    brand_id: string
    path: string
    translations: string
    archived_at: string
  }[] = []
  const archivedAt = new Date().toISOString()
  const add = (brand_id: string, path: string, translations: LegacyTranslation | undefined) => {
    const value = nonempty(translations)
    if (value) archived.push({ brand_id, path, translations: JSON.stringify(value), archived_at: archivedAt })
  }

  for (const each of await source.selectFrom('types').select(['brand_id', 'id', 'translations', 'fields']).execute()) {
    add(each.brand_id, `type/${each.id}`, each.translations)
    for (const field of read(each.fields) as LegacyField[]) {
      add(each.brand_id, `field/${each.id}/${field.id}`, field.translations)
      for (const option of field.options ?? [])
        add(each.brand_id, `option/${each.id}/${field.id}/${option.id}`, option.translations)
    }
  }
  for (const each of await source.selectFrom('views').select(['brand_id', 'id', 'translations']).execute())
    add(each.brand_id, `view/${each.id}`, each.translations)
  for (const each of await source.selectFrom('channels').select(['brand_id', 'id', 'translations']).execute())
    add(each.brand_id, `channel/${each.id}`, each.translations)

  if (archived.length) await source.insertInto('setup_translation_archive').values(archived).execute()
}
