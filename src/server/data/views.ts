// Saved views.

import type { Shape } from '../../shared/views.ts'
import type { Database } from './database.ts'
import { newId } from './ids.ts'
import { readJson } from './tables.ts'

export interface StoredView {
  id: string
  type: string
  name: string
  shared: boolean
  shape: Shape
  marker: number
  by: { id: string; name: string }
}

/** The views of some types that this person made, or that someone shared. */
export async function listViews(
  db: Database,
  brand: string,
  { person, types, id }: { person: string; types: string[]; id?: string },
): Promise<StoredView[]> {
  if (!types.length) return []
  const rows = await db
    .selectFrom('views')
    .innerJoin('users', 'users.id', 'views.user_id')
    .select(['views.id', 'type_id', 'views.name', 'shared', 'shape', 'marker', 'user_id', 'users.name as by'])
    .where('brand_id', '=', brand)
    .where('type_id', 'in', types)
    .where(({ or, eb }) => or([eb('user_id', '=', person), eb('shared', '=', 1)]))
    .$if(id !== undefined, query => query.where('views.id', '=', id!))
    .orderBy('views.id')
    .execute()
  return rows.map(each => ({
    id: each.id,
    type: each.type_id,
    name: each.name,
    shared: each.shared === 1,
    shape: readJson(each.shape),
    marker: each.marker,
    by: { id: each.user_id, name: each.by },
  }))
}

type Content = Pick<StoredView, 'name' | 'shared' | 'shape'>
const columns = ({ name, shared, shape }: Content) => ({
  name,
  shared: shared ? 1 : 0,
  shape: JSON.stringify(shape),
})

export async function addView(db: Database, brand: string, person: string, type: string, view: Content) {
  const id = newId()
  await db
    .insertInto('views')
    .values({
      id,
      brand_id: brand,
      type_id: type,
      user_id: person,
      ...columns(view),
      marker: 1,
      created_at: new Date().toISOString(),
    })
    .execute()
  return id
}

/** Returns false when someone else changed it first. */
export async function changeView(db: Database, brand: string, { id, marker, ...view }: StoredView) {
  const { numUpdatedRows } = await db
    .updateTable('views')
    .set({ ...columns(view), marker: marker + 1 })
    .where('brand_id', '=', brand)
    .where('id', '=', id)
    .where('marker', '=', marker)
    .executeTakeFirst()
  return numUpdatedRows > 0n
}

/** Keeps views working when what they mention is called something else. */
export async function renameInViews(db: Database, type: string, names: Record<string, string>) {
  const now = (name: string) => names[name] ?? name
  const rename = <T extends { field: string }>(each: T): T => ({ ...each, field: now(each.field) })
  const rows = await db.selectFrom('views').select(['id', 'shape']).where('type_id', '=', type).execute()
  for (const { id, shape: stored } of rows) {
    const before = readJson(stored)
    const shape: Shape = {
      ...before,
      conditions: before.conditions.map(rename),
      sort: before.sort.map(rename),
      group: before.group && rename(before.group),
      columns: before.columns?.map(now) ?? null,
    }
    if (JSON.stringify(shape) === JSON.stringify(before)) continue
    await db
      .updateTable('views')
      .set(({ eb }) => ({ shape: JSON.stringify(shape), marker: eb('marker', '+', 1) }))
      .where('id', '=', id)
      .execute()
  }
}

export async function removeView(db: Database, brand: string, id: string) {
  await db.deleteFrom('views').where('brand_id', '=', brand).where('id', '=', id).execute()
}
