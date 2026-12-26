import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>) {
  // A note or a send that came with an entry brought in from a file keeps the name of whoever wrote it there.
  await db.schema.alterTable('log').addColumn('writer', 'text').execute()
  await db.schema.alterTable('sends').addColumn('writer', 'text').execute()
}
