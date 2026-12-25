import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>) {
  // Types, fields, choices, views and channels have one name from here on, the same in every language. What they
  // were called in other languages is kept, unread, so that nothing someone wrote is lost. Types, views and
  // channels keep theirs where they are, in a column that nothing writes any more. Fields and choices kept theirs
  // inside the type's fields, which every save of the type writes again, so they move to the type's column, under
  // "fields", which no language code can be.
  const types = db as Kysely<{ types: { id: string; fields: string | Field[]; translations: string | object } }>
  for (const each of await types.selectFrom('types').select(['id', 'fields', 'translations']).execute()) {
    const fields = read(each.fields)
    const named = fields.filter(field => field.translations || field.options?.some(option => option.translations))
    if (!named.length) continue
    const kept = named.map(({ id, translations, options = [] }) => ({
      id,
      ...(translations ? { translations } : {}),
      options: options.flatMap(({ id, translations }) => (translations ? [{ id, translations }] : [])),
    }))
    const without = fields.map(({ translations: _, ...field }) =>
      field.options ? { ...field, options: field.options.map(({ translations: _, ...option }) => option) } : field,
    )
    await types
      .updateTable('types')
      .set({
        fields: JSON.stringify(without),
        translations: JSON.stringify({ ...read(each.translations), fields: kept }),
      })
      .where('id', '=', each.id)
      .execute()
  }
}

/** As they were stored before this change. */
interface Field {
  id: string
  translations?: object
  options?: { id: string; translations?: object }[]
}

const read = <T>(value: string | T): T => (typeof value === 'string' ? JSON.parse(value) : value)
