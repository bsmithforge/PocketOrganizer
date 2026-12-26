// Accounts, and who belongs to which brand.

import { sql } from 'kysely'
import { type Access, tidyAccess } from '../../shared/access.ts'
import type { Member, User } from '../../shared/people.ts'
import { isPostgres } from './column-types.ts'
import type { Database } from './database.ts'
import { newId } from './ids.ts'
import { readJson } from './tables.ts'

export type StoredMember = Omit<Member, 'canChange' | 'passwordLink'>

/** Adds an account. The password arrives already hashed. */
export async function addUser(db: Database, { name, email, hash }: { name: string; email: string; hash: string }) {
  const id = newId()
  const now = new Date().toISOString()
  const times = { created_at: now, updated_at: now }
  await db
    .insertInto('users')
    .values({ id, name, email, email_verified: isPostgres(db) ? false : 0, ...times })
    .execute()
  await db
    .insertInto('accounts')
    .values({ id: newId(), user_id: id, account_id: id, provider_id: 'credential', password: hash, ...times })
    .execute()
  return id
}

export const findUser = (db: Database, by: { id: string } | { email: string }): Promise<User | undefined> =>
  db
    .selectFrom('users')
    .select(['id', 'name', 'email'])
    .where(where => where.and(by))
    .executeTakeFirst()

export async function changeUser(db: Database, id: string, change: { name?: string; email?: string }) {
  await db
    .updateTable('users')
    .set({ ...change, updated_at: new Date().toISOString() })
    .where('id', '=', id)
    .execute()
}

export interface Brand {
  id: string
  name: string
  timeZone: string
  color: string | null
  /** The ID of a file. */
  logo: string | null
  versions: number
  marker: number
  /** The code of the language that is shown first, and that new types start in. */
  language: string
  /** The codes of every language it writes in, in order. */
  languages: string[]
}

/** The brands someone belongs to, oldest first. */
export async function brandsOf(db: Database, user: string): Promise<Brand[]> {
  const brands = await db
    .selectFrom('members')
    .innerJoin('brands', 'brands.id', 'members.brand_id')
    .select(['brands.id', 'brands.name', 'brands.time_zone as timeZone', 'brands.color', 'brands.logo'])
    .select(['brands.versions', 'brands.marker', 'brands.default_language as language'])
    // In the same query, because every request needs them. A code never has a comma.
    .select(
      sql<string | null>`(select string_agg(code, ',' order by place) from languages
        where languages.brand_id = brands.id and languages.removed_at is null)`.as('codes'),
    )
    .where('members.user_id', '=', user)
    .orderBy('brands.id')
    .execute()
  return brands.map(({ codes, ...each }) => ({ ...each, languages: codes ? codes.split(',') : [each.language] }))
}

const members = (db: Database, brand: string) =>
  db
    .selectFrom('members')
    .innerJoin('users', 'users.id', 'members.user_id')
    .select(['users.id', 'users.name', 'users.email', 'members.access', 'members.marker'])
    .where('members.brand_id', '=', brand)

const readMember = (row: User & { access: string | Access; marker: number }): StoredMember => ({
  ...row,
  access: tidyAccess(readJson(row.access)),
})

export async function findMember(db: Database, brand: string, user: string): Promise<StoredMember | undefined> {
  const row = await members(db, brand).where('users.id', '=', user).executeTakeFirst()
  return row && readMember(row)
}

export async function listMembers(db: Database, brand: string, after: string, limit: number): Promise<StoredMember[]> {
  const rows = await members(db, brand).where('users.id', '>', after).orderBy('users.id').limit(limit).execute()
  return rows.map(readMember)
}

export async function addMember(db: Database, brand: string, user: string, access: Access) {
  await db
    .insertInto('members')
    .values({
      brand_id: brand,
      user_id: user,
      role: access.role,
      access: JSON.stringify(tidyAccess(access)),
      marker: 1,
      created_at: new Date().toISOString(),
    })
    .execute()
}

/** Returns false when someone else changed this person first. */
export async function changeMember(db: Database, brand: string, user: string, access: Access, marker: number) {
  const { numUpdatedRows } = await db
    .updateTable('members')
    .set({ role: access.role, access: JSON.stringify(tidyAccess(access)), marker: marker + 1 })
    .where('brand_id', '=', brand)
    .where('user_id', '=', user)
    .where('marker', '=', marker)
    .executeTakeFirst()
  return numUpdatedRows > 0n
}

/** Ends someone's access. Their account stays, so their name remains on their work, but the files they were given go. */
export async function removeMember(db: Database, brand: string, user: string) {
  await db.deleteFrom('downloads').where('brand_id', '=', brand).where('user_id', '=', user).execute()
  await db.deleteFrom('members').where('brand_id', '=', brand).where('user_id', '=', user).execute()
}

export async function addBrand(db: Database, { name, timeZone }: { name: string; timeZone: string }) {
  const id = newId()
  await db
    .insertInto('brands')
    .values({ id, name, time_zone: timeZone, default_language: 'en', created_at: new Date().toISOString() })
    .execute()
  await db.insertInto('languages').values({ brand_id: id, code: 'en', place: 0, removed_at: null }).execute()
  return id
}

export const firstBrand = (db: Database) =>
  db.selectFrom('brands').select(['id', 'name', 'color', 'logo']).orderBy('id').limit(1).executeTakeFirst()

/** What these people are called, by their IDs. */
export async function namesOf(db: Database, ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map()
  const rows = await db.selectFrom('users').select(['id', 'name']).where('id', 'in', ids).execute()
  return new Map(rows.map(each => [each.id, each.name]))
}
