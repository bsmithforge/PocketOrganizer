import type { Kysely } from 'kysely'
import { json } from '../column-types.ts'

export async function up(db: Kysely<unknown>) {
  // Each file of an entry given out by itself, kept for whoever downloaded it, so that when it comes back what changed
  // in the file can be told from what changed in the app since. Only the last few of each are kept.
  await db.schema
    .createTable('downloads')
    .addColumn('id', 'text', column => column.primaryKey())
    .addColumn('brand_id', 'text', column => column.notNull())
    .addColumn('entry_id', 'text', column => column.notNull())
    .addColumn('language', 'text', column => column.notNull())
    .addColumn('user_id', 'text', column => column.notNull().references('users.id'))
    // The start of a fingerprint of the file, which it says at its top.
    .addColumn('version', 'text', column => column.notNull())
    .addColumn('file', 'text', column => column.notNull())
    // What the file held, as the app keeps it.
    .addColumn('state', json(db), column => column.notNull())
    .addColumn('made_at', 'text', column => column.notNull())
    .addUniqueConstraint('downloads_version', ['entry_id', 'language', 'user_id', 'version'])
    .addForeignKeyConstraint('downloads_entry', ['brand_id', 'entry_id'], 'entries', ['brand_id', 'id'], each =>
      each.onDelete('cascade'),
    )
    .execute()
}
