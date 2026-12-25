import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>) {
  // How a type with languages writes its entries as files, when it isn't the default, one file for each language.
  await db.schema.alterTable('types').addColumn('language_files', 'text').execute()
}
