import type { Kysely } from 'kysely'
import { json } from '../column-types.ts'

export async function up(db: Kysely<unknown>) {
  // Whether a type's dates are on the calendar, and which of them, each with its end, its place, and whether it
  // comes every year.
  const types = () => db.schema.alterTable('types')
  await types()
    .addColumn('calendar', 'integer', column => column.notNull().defaultTo(0))
    .execute()
  await types()
    .addColumn('dates', json(db), column => column.notNull().defaultTo('[]'))
    .execute()
  // What went out on some days, across the place.
  await db.schema.createIndex('sends_at').on('sends').columns(['brand_id', 'at']).execute()
}
