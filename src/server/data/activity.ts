// The record of who did what. Written in the same save as the change itself.

import { sql } from 'kysely'
import { type Told, told } from '../../shared/activity.ts'
import { changes, type RecentChange } from '../../shared/home.ts'
import type { Database } from './database.ts'
import { newId } from './ids.ts'
import { readJson } from './tables.ts'

export type Action =
  | 'setup'
  | 'signed_in'
  | 'account_changed'
  | 'password_changed'
  | 'invited'
  | 'invitation_canceled'
  | 'joined'
  | 'access_changed'
  | 'person_removed'
  | 'password_link_made'
  | 'password_link_canceled'
  | 'type_added'
  | 'type_changed'
  | 'type_removed'
  | 'field_converted'
  | 'field_deleted'
  | 'entry_added'
  | 'entry_changed'
  | 'entry_trashed'
  | 'entry_restored'
  | 'version_restored'
  | 'entry_deleted'
  | 'log_added'
  | 'log_corrected'
  | 'log_removed'
  | 'log_restored'
  | 'log_deleted'
  | 'file_added'
  | 'file_changed'
  | 'file_deleted'
  | 'release_changed'
  | 'sent'
  | 'send_changed'
  | 'send_removed'
  | 'view_added'
  | 'view_changed'
  | 'view_deleted'
  | 'settings_changed'

export interface Activity {
  action: Action
  brand?: string
  user?: string
  /** Who or what it happened to. */
  subject?: string
  /** What changed, but never someone's personal details. */
  details?: Record<string, unknown>
}

export const record = (db: Database, activity: Activity) => recordAll(db, [activity])

/** Several at once, a thousand to a query. */
export async function recordAll(db: Database, all: Activity[]) {
  const at = new Date().toISOString()
  // A query can only take so many values.
  for (let i = 0; i < all.length; i += 1000)
    await db
      .insertInto('activity')
      .values(
        all.slice(i, i + 1000).map(({ action, brand, user, subject, details = {} }) => ({
          id: newId(),
          brand_id: brand ?? null,
          user_id: user ?? null,
          action,
          subject: subject ?? null,
          details: JSON.stringify(details),
          at,
        })),
      )
      .execute()
}

/** What the record of something that happened lately says about it, such as the field a board was made with. */
export async function detailsOf(
  db: Database,
  brand: string,
  { action, subject, since }: { action: Action; subject: string; since: string },
): Promise<Record<string, unknown> | undefined> {
  const row = await db
    .selectFrom('activity')
    .select('details')
    .where('brand_id', '=', brand)
    .where('at', '>', since)
    .where('action', '=', action)
    .where('subject', '=', subject)
    .executeTakeFirst()
  return row && readJson(row.details)
}

/** Nothing says that something was in a log once it was taken out, except to those who can put it back. */
const isStillThere = sql<boolean>`(activity.details ->> 'item' is null or exists (
  select 1 from log where log.id = activity.details ->> 'item' and log.removed_at is null))`

/** How far back something still counts as lately. It also keeps this quick once there is a lot of activity. */
const recentDays = 60

/** The entries of these types that something happened to last, once each, with what that was. */
export async function recentChanges(db: Database, brand: string, types: string[], limit: number) {
  if (!types.length) return []
  const since = new Date(Date.now() - recentDays * 86_400_000).toISOString()
  const rows = await db
    .selectFrom('activity')
    .innerJoin('entries', 'entries.id', 'activity.subject')
    .innerJoin('users', 'users.id', 'activity.user_id')
    .select(['entries.id as entry', 'activity.action', 'activity.at', 'users.id as user', 'users.name'])
    .where('activity.brand_id', '=', brand)
    .where('activity.at', '>', since)
    .where('activity.action', 'in', changes)
    .where('entries.type_id', 'in', types)
    .where('entries.trashed_at', 'is', null)
    .where(isStillThere)
    .orderBy('activity.at', 'desc')
    .orderBy('activity.id', 'desc')
    // Someone often does several things to one entry.
    .limit(limit * 10)
    .execute()
  const found = new Map<string, { entry: string; action: RecentChange['action']; at: string; by: RecentChange['by'] }>()
  for (const { entry, action, at, user: id, name } of rows)
    if (!found.has(entry)) found.set(entry, { entry, action: action as RecentChange['action'], at, by: { id, name } })
  return [...found.values()].slice(0, limit)
}

interface Asked {
  actions: string[]
  by?: string | undefined
  after: string
  limit: number
  /** The types whose entries someone can see, and among those the ones they can change. */
  seen: string[]
  edited: string[]
  /** Whether they can see every type there is. */
  everything: boolean
  people: boolean
  settings: boolean
}

/** What someone may know of what happened, the newest first. */
export async function readActivity(db: Database, brand: string, asked: Asked) {
  const { actions, by, after, limit, seen, edited, everything, people, settings } = asked
  // An empty list is an error in one of the databases.
  const some = (list: readonly string[]) => [...list, '']
  const gone: readonly string[] = ['entry_deleted', 'type_removed']
  const rows = await db
    .selectFrom('activity')
    .leftJoin('entries', 'entries.id', 'activity.subject')
    .leftJoin('users as doer', 'doer.id', 'activity.user_id')
    .leftJoin('users as other', 'other.id', 'activity.subject')
    .leftJoin('invitations', 'invitations.id', 'activity.subject')
    .select(['activity.id', 'activity.at', 'activity.action', 'activity.subject', 'activity.details'])
    .select(['entries.id as entry', 'doer.id as doer', 'doer.name as doerName'])
    .select(['other.id as other', 'other.name as otherName', 'invitations.email'])
    .where('activity.brand_id', '=', brand)
    .where('activity.action', 'in', some(actions))
    .where(({ or, and, eb, lit }) =>
      or([
        and([
          eb('activity.action', 'in', changes),
          eb('entries.type_id', 'in', some(seen)),
          eb('entries.trashed_at', 'is', null),
          isStillThere,
        ]),
        // The same people who can open the trash, and see what was taken out of a log.
        and([eb('activity.action', 'in', some(told.entries)), eb('entries.type_id', 'in', some(edited))]),
        and([eb('activity.action', 'in', some(told.types)), eb('activity.subject', 'in', some(seen))]),
        and([lit(everything), eb('activity.action', 'in', some(gone))]),
        and([lit(people), eb('activity.action', 'in', some(told.people))]),
        and([lit(settings), eb('activity.action', 'in', some(told.settings))]),
      ]),
    )
    .$if(by !== undefined, query => query.where('activity.user_id', '=', by!))
    .$if(after !== '', query => query.where('activity.id', '<', after))
    .orderBy('activity.id', 'desc')
    .limit(limit)
    .execute()
  return rows.map(row => {
    const action = row.action as Told
    const details = readJson(row.details) as { changed?: string[]; type?: string }
    const type = (told.types as readonly string[]).includes(action) ? row.subject : details.type
    return {
      ...{ id: row.id, at: row.at, action },
      by: row.doer ? { id: row.doer, name: row.doerName! } : null,
      ...(row.entry ? { entry: row.entry } : {}),
      ...(type ? { type } : {}),
      ...(row.other ? { person: { id: row.other, name: row.otherName! } } : {}),
      ...(row.email ? { email: row.email } : {}),
      ...(action === 'settings_changed' && details.changed ? { changed: details.changed } : {}),
    }
  })
}
