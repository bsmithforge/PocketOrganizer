// The order of the entries of a type on its boards: one for each type, shared by every board of it.

import { type RawBuilder, sql } from 'kysely'
import { isPostgres } from './column-types.ts'
import type { Database } from './database.ts'

/** Where an entry is: where it was put, or else its ID, which puts the newest first. */
const at = sql<string>`coalesce(entries.place, entries.id)`

/** Text compared by its characters, so that both databases give the same order. */
const exact = (db: Database, text: RawBuilder<string>) => (isPostgres(db) ? sql<string>`(${text}) collate "C"` : text)

/** Where the boards of a type show an entry. Nothing for one that isn't of that type, or is in the trash. */
export async function placeOf(db: Database, brand: string, type: string, id: string): Promise<string | undefined> {
  const { rows } = await sql<{ place: string }>`select ${at} as place from entries
    where brand_id = ${brand} and type_id = ${type} and id = ${id} and trashed_at is null`.execute(db)
  return rows[0]?.place
}

/** The next place below another, or the highest of all, among the entries of a type apart from one. */
export async function placeBelow(
  db: Database,
  brand: string,
  type: string,
  above: string | null,
  apart: string,
): Promise<string | undefined> {
  const { rows } = await sql<{ place: string | null }>`select max(${exact(db, at)}) as place from entries
    where brand_id = ${brand} and type_id = ${type} and trashed_at is null and id <> ${apart}
    ${above === null ? sql`` : sql`and ${exact(db, at)} < ${above}`}`.execute(db)
  return rows[0]?.place ?? undefined
}

export async function putAt(db: Database, brand: string, id: string, place: string) {
  await db.updateTable('entries').set({ place }).where('brand_id', '=', brand).where('id', '=', id).execute()
}

/** Where entries of these types were put on their boards, by their short names, in that order, for each type. */
export async function boardsOf(db: Database, brand: string, types: string[]) {
  const boards = new Map<string, [key: string, place: string][]>(types.map(each => [each, []]))
  if (!types.length) return boards
  const { rows } = await sql<{ type_id: string; key: string; place: string }>`select type_id, key, place from entries
    where brand_id = ${brand} and type_id in (${sql.join(types)}) and trashed_at is null and place is not null
    order by ${exact(db, sql<string>`place`)}`.execute(db)
  for (const each of rows) boards.get(each.type_id)?.push([each.key, each.place])
  return boards
}

/** Puts many entries in their places at once, in one query for each 500. */
export async function putAll(db: Database, brand: string, places: [id: string, place: string][]) {
  for (let i = 0; i < places.length; i += 500) {
    const some = places.slice(i, i + 500)
    await sql`update entries set place = case id ${sql.join(
      some.map(([id, place]) => sql`when ${id} then ${place}`),
      sql` `,
    )} end where brand_id = ${brand} and id in (${sql.join(some.map(([id]) => id))})`.execute(db)
  }
}
