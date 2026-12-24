import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>) {
  // The single choice field whose options are the lanes of a type's boards. Without one, they take the field that
  // shows as steps, or else the first.
  await db.schema.alterTable('types').addColumn('lanes', 'text').execute()
  // Where an entry was put on the boards of its type, among the others. An entry that was never put anywhere is
  // where its ID puts it, newest first, so nothing has to be written for it.
  await db.schema.alterTable('entries').addColumn('place', 'text').execute()
}
