// What others did since an import, so that Undo never takes back what someone else changed or came to rely on.

import { sql } from 'kysely'
import type { Database } from './database.ts'

/**
 * Whether anything apart from these entries, and those that are put back as they were, links to them, in a field, a
 * text or a note. Or whether what was made with them has anything else in it now: entries or views in their types, or
 * plans and sends on their channels.
 */
export async function anythingElseAt(
  db: Database,
  brand: string,
  { entries, back, types, views, channels }: Record<'entries' | 'back' | 'types' | 'views' | 'channels', string[]>,
): Promise<boolean> {
  const ours = new Set([...entries, ...back])
  for (let i = 0; i < entries.length; i += 500) {
    const part = entries.slice(i, i + 500)
    const linked = await db
      .selectFrom('links')
      .select('from_id as id')
      .where('brand_id', '=', brand)
      .where('to_id', 'in', part)
      .execute()
    const noted = await db
      .selectFrom('log_links')
      .innerJoin('log', 'log.id', 'log_links.log_id')
      .select('log.entry_id as id')
      .where('log_links.brand_id', '=', brand)
      .where('log_links.to_id', 'in', part)
      .execute()
    if ([...linked, ...noted].some(each => !ours.has(each.id))) return true
  }
  if (channels.length) {
    for (const table of ['releases', 'sends'] as const) {
      const on = await db
        .selectFrom(table)
        .select('entry_id as id')
        .where('brand_id', '=', brand)
        .where('channel_id', 'in', channels)
        .execute()
      if (on.some(each => !ours.has(each.id))) return true
    }
  }
  if (!types.length) return false
  const inTypes = await db
    .selectFrom('entries')
    .select('id')
    .where('brand_id', '=', brand)
    .where('type_id', 'in', types)
    .execute()
  const seen = await db
    .selectFrom('views')
    .select('id')
    .where('brand_id', '=', brand)
    .where('type_id', 'in', types)
    .execute()
  return inTypes.some(each => !ours.has(each.id)) || seen.some(each => !views.includes(each.id))
}

/** The markers of what an import made besides entries, which change when someone changes any of it. */
export async function markersOf(
  db: Database,
  brand: string,
  made: Record<'views' | 'channels' | 'collections', string[]>,
) {
  const all: [string, number][] = []
  for (const table of ['views', 'channels', 'collections'] as const)
    if (made[table].length)
      for (const each of await db
        .selectFrom(table)
        .select(['id', 'marker'])
        .where('brand_id', '=', brand)
        .where('id', 'in', made[table])
        .orderBy('id')
        .execute())
        all.push([each.id, each.marker])
  return all
}

/** The entries of a type that say something in one of these fields, in any language, also in the trash. */
export async function entriesWith(db: Database, brand: string, type: string, fields: string[]): Promise<string[]> {
  const found = new Set<string>()
  for (const field of fields) {
    const { rows } = await sql<{ id: string }>`
      select entries.id as id from entries where entries.brand_id = ${brand} and entries.type_id = ${type} and (
        ${sql.ref('entries.values')} ->> cast(${field} as text) is not null
        or exists (select 1 from versions where versions.entry_id = entries.id
          and ${sql.ref('versions.values')} ->> cast(${field} as text) is not null)
        or exists (select 1 from texts where texts.entry_id = entries.id and texts.field_id = ${field})
        or exists (select 1 from links where links.from_id = entries.id and links.field_id = ${field})
        or exists (select 1 from file_uses where file_uses.entry_id = entries.id and file_uses.field_id = ${field}))`.execute(
      db,
    )
    for (const { id } of rows) found.add(id)
  }
  return [...found]
}
