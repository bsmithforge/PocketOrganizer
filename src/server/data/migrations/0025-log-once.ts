import { type Kysely, sql } from 'kysely'

export async function up(db: Kysely<unknown>) {
  // SQLite looked up an entry's log through this index, by its place alone, and so read the whole place's log for each
  // entry deleted. Only what was sent with "once" needs it.
  await db.schema.dropIndex('log_once').execute()
  await db.schema
    .createIndex('log_once')
    .on('log')
    .columns(['brand_id', 'once'])
    .unique()
    .where(sql.ref('once'), 'is not', null)
    .execute()
}
