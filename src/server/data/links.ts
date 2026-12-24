// Invitations and password links. Each works once, for 7 days. Only a hash of it is kept,
// so reading the database doesn't give anyone a working link.

import { createHash, randomBytes } from 'node:crypto'
import { type Access, tidyAccess } from '../../shared/access.ts'
import type { Invitation } from '../../shared/people.ts'
import type { Database } from './database.ts'
import { newId } from './ids.ts'
import { readJson } from './tables.ts'

const hashOf = (token: string) => createHash('sha256').update(token).digest('hex')
const inSevenDays = () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()

function newToken() {
  const token = randomBytes(24).toString('base64url')
  return { token, hash: hashOf(token), expires: inSevenDays() }
}

export type StoredInvitation = Omit<Invitation, 'canChange'>

/** Invitations that were neither used nor canceled. They may have run out. */
const waiting = (db: Database) =>
  db
    .selectFrom('invitations')
    .innerJoin('users', 'users.id', 'invitations.made_by')
    .select(['invitations.id', 'invitations.brand_id', 'invitations.email', 'invitations.access'])
    .select(['invitations.expires_at', 'invitations.made_by', 'users.name as maker'])
    .where('invitations.ended', 'is', null)

type Row = Awaited<ReturnType<ReturnType<typeof waiting>['executeTakeFirstOrThrow']>>
const readInvitation = (row: Row): StoredInvitation => ({
  id: row.id,
  email: row.email,
  access: tidyAccess(readJson(row.access)),
  expires: row.expires_at,
  madeBy: { id: row.made_by, name: row.maker },
})

export async function addInvitation(db: Database, brand: string, email: string, access: Access, madeBy: string) {
  const { token, hash, expires } = newToken()
  const id = newId()
  await db
    .insertInto('invitations')
    .values({
      id,
      brand_id: brand,
      email,
      access: JSON.stringify(tidyAccess(access)),
      hash,
      made_by: madeBy,
      created_at: new Date().toISOString(),
      expires_at: expires,
    })
    .execute()
  return { id, token, expires }
}

export async function findInvitation(db: Database, brand: string, by: { id: string } | { email: string }) {
  const row = await waiting(db)
    .where('invitations.brand_id', '=', brand)
    .where(where => ('id' in by ? where('invitations.id', '=', by.id) : where('invitations.email', '=', by.email)))
    .executeTakeFirst()
  return row && readInvitation(row)
}

export async function listInvitations(db: Database, brand: string, after: string, limit: number) {
  const rows = await waiting(db)
    .where('invitations.brand_id', '=', brand)
    .where('invitations.id', '>', after)
    .orderBy('invitations.id')
    .limit(limit)
    .execute()
  return rows.map(readInvitation)
}

export async function invitationsMadeBy(db: Database, brand: string, user: string) {
  const rows = await waiting(db)
    .where('invitations.brand_id', '=', brand)
    .where('invitations.made_by', '=', user)
    .execute()
  return rows.map(readInvitation)
}

/** Finds the invitation behind a link that still works. */
export async function openInvitation(db: Database, token: string) {
  const row = await waiting(db)
    .innerJoin('brands', 'brands.id', 'invitations.brand_id')
    .select('brands.name as place')
    .where('invitations.hash', '=', hashOf(token))
    .where('invitations.expires_at', '>', new Date().toISOString())
    .executeTakeFirst()
  return row && { ...readInvitation(row), brand: row.brand_id, place: row.place }
}

/** Returns false when it had already ended, so a link can't be used twice. */
export async function endInvitation(db: Database, id: string, ended: 'used' | 'canceled') {
  const { numUpdatedRows } = await db
    .updateTable('invitations')
    .set({ ended, ended_at: new Date().toISOString() })
    .where('id', '=', id)
    .where('ended', 'is', null)
    .executeTakeFirst()
  return numUpdatedRows > 0n
}

/** Makes a link for setting a new password. Any earlier one for the same person stops working. */
export async function addPasswordLink(db: Database, user: string, madeBy: string | null) {
  const { token, hash, expires } = newToken()
  await removePasswordLink(db, user)
  await db.insertInto('password_links').values({ user_id: user, hash, made_by: madeBy, expires_at: expires }).execute()
  return { token, expires }
}

/** Returns false when there was none, so a link can't be used twice. */
export async function removePasswordLink(db: Database, user: string) {
  const { numDeletedRows } = await db.deleteFrom('password_links').where('user_id', '=', user).executeTakeFirst()
  return numDeletedRows > 0n
}

export async function removePasswordLinksMadeBy(db: Database, user: string) {
  await db.deleteFrom('password_links').where('made_by', '=', user).execute()
}

/** Finds whose password a link may change, if it still works. */
export const openPasswordLink = (db: Database, token: string) =>
  db
    .selectFrom('password_links')
    .innerJoin('users', 'users.id', 'password_links.user_id')
    .select(['users.id', 'users.name', 'users.email'])
    .where('password_links.hash', '=', hashOf(token))
    .where('password_links.expires_at', '>', new Date().toISOString())
    .executeTakeFirst()

/** People with a password link that still works, and when each runs out. */
export async function passwordLinksFor(db: Database, users: string[]) {
  if (!users.length) return new Map<string, string>()
  const rows = await db
    .selectFrom('password_links')
    .select(['user_id', 'expires_at'])
    .where('user_id', 'in', users)
    .where('expires_at', '>', new Date().toISOString())
    .execute()
  return new Map(rows.map(row => [row.user_id, row.expires_at]))
}
