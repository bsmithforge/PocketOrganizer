// Only the dates and people for the story. Copies of posts stay with their sends.

import type { Database } from './database.ts'
import type { LogPlace } from './log.ts'

export const storySends = (
  db: Database,
  brand: string,
  entry: string,
  rows: { key: string; channels: string[] }[],
  after: LogPlace | undefined,
  limit: number,
) =>
  db
    .selectFrom('sends')
    .innerJoin('users', 'users.id', 'sends.added_by')
    .select(['sends.id', 'sends.at', 'sends.channel_id', 'sends.language', 'sends.added_by', 'users.name'])
    .select(['sends.added_at', 'sends.writer'])
    .where('sends.brand_id', '=', brand)
    .where('sends.entry_id', '=', entry)
    .where(({ or, and, eb }) =>
      or(
        rows.map(({ key, channels }) => and([eb('sends.language', '=', key), eb('sends.channel_id', 'in', channels)])),
      ),
    )
    .$if(after !== undefined, query =>
      query.where(({ and, eb, or }) => {
        const [at, id] = after!
        return or([eb('sends.at', '<', at), and([eb('sends.at', '=', at), eb('sends.id', '<', id)])])
      }),
    )
    .orderBy('sends.at', 'desc')
    .orderBy('sends.id', 'desc')
    .limit(limit)
    .execute()

/** At most one plan per channel and language. A day without a time sorts at noon in the place's zone. */
export const storyPlans = (db: Database, brand: string, entry: string, languages: string[]) =>
  db
    .selectFrom('releases')
    .innerJoin('users', 'users.id', 'releases.changed_by')
    .select(['channel_id', 'language', 'planned_at', 'planned_on', 'changed_by', 'users.name'])
    .where('releases.brand_id', '=', brand)
    .where('entry_id', '=', entry)
    .where('language', 'in', languages)
    .where('planned_on', 'is not', null)
    .where('going', '=', 1)
    .execute()
