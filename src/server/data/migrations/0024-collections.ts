import type { Kysely } from 'kysely'
import { json } from '../column-types.ts'

export async function up(db: Kysely<unknown>) {
  // A folder someone brought as it is, kept as the shape its files are written in, so that they can go back out in it.
  await db.schema
    .createTable('collections')
    .addColumn('id', 'text', column => column.primaryKey())
    .addColumn('brand_id', 'text', column => column.notNull().references('brands.id'))
    .addColumn('type_id', 'text', column => column.notNull())
    .addColumn('name', 'text', column => column.notNull())
    .addColumn('shape', json(db), column => column.notNull())
    .addColumn('made_by', 'text', column => column.notNull())
    .addColumn('made_at', 'text', column => column.notNull())
    .addColumn('marker', 'integer', column => column.notNull())
    .addForeignKeyConstraint('collections_type', ['type_id'], 'types', ['id'], each => each.onDelete('cascade'))
    .execute()
  // Each of its files as it last matched its entry, word for word, so that what didn't change stays as it was.
  await db.schema
    .createTable('collection_files')
    .addColumn('collection_id', 'text', column => column.notNull().references('collections.id').onDelete('cascade'))
    .addColumn('brand_id', 'text', column => column.notNull())
    .addColumn('entry_id', 'text', column => column.notNull())
    .addColumn('language', 'text', column => column.notNull())
    // The entry's short name then, which its file's name may follow.
    .addColumn('entry_key', 'text', column => column.notNull())
    .addColumn('path', 'text', column => column.notNull())
    .addColumn('file', 'text', column => column.notNull())
    // What the file held when it last matched, as the app keeps it.
    .addColumn('state', json(db), column => column.notNull())
    .addColumn('fingerprint', 'text', column => column.notNull())
    .addColumn('marker', 'integer', column => column.notNull())
    .addPrimaryKeyConstraint('collection_files_key', ['collection_id', 'entry_id', 'language'])
    .addUniqueConstraint('collection_files_path', ['collection_id', 'path'])
    .addForeignKeyConstraint('collection_files_entry', ['brand_id', 'entry_id'], 'entries', ['brand_id', 'id'], each =>
      each.onDelete('cascade'),
    )
    .execute()
  // Otherwise deleting an entry reads every file of every collection.
  await db.schema.createIndex('collection_files_of_entry').on('collection_files').column('entry_id').execute()
}
