// Many cells at once that went out before, or that never will, as whoever brings in a folder says. Each is checked as
// recording it alone is, and writes the same rows, but a few hundred share each query.

import { Refused } from '../../shared/errors.ts'
import { canPlan, type Release, takes, untouched } from '../../shared/sending.ts'
import { levelFor, notFound, type Person } from '../access.ts'
import { type Activity, recordAll } from '../data/activity.ts'
import type { Database } from '../data/database.ts'
import { heldBy } from '../data/entries.ts'
import { addReleases, gridEntries, listChannels, releasesOf } from '../data/sending.ts'
import { addSends, type NewSend } from '../data/sends.ts'
import { listTypes, type StoredType } from '../data/types.ts'
import { copiesOf, fingerprintOf, missingIn } from './copy.ts'
import { languageIn } from './entries.ts'
import { atOf, keyOf, mayNotPlan, rowsOf } from './sending.ts'
import { momentOf } from './sends.ts'

export interface PastCell {
  entry: string
  /** The code of its language. */
  language: string
  channel: string
  /** Sent, at a moment that has passed, or now, or never going there. */
  is: 'sent' | 'not_going'
  at?: string | undefined
}

const changed = () => new Refused({ code: 'changed', message: 'Someone else has just changed this. Look again first.' })

/**
 * Records each cell as markSent does with `anyway`, or changeRelease with `going: false`, for cells that nobody has
 * changed yet. All of them, or none, since it runs in the save of whatever asks.
 */
export async function recordPast(db: Database, person: Person, cells: PastCell[]) {
  const brand = person.brand.id
  const types = await listTypes(db, brand)
  const channels = await listChannels(db, brand)
  for (let i = 0; i < cells.length; i += 500) {
    const some = cells.slice(i, i + 500)
    const ids = [...new Set(some.map(each => each.entry))]
    const found = new Map((await gridEntries(db, brand, ids)).map(each => [each.id, each]))
    const releases = await releasesOf(db, ids)
    // What one alone checks, in the same order: the entry, its grid, who may record, and then its cell.
    const checked = some.map(cell => {
      const entry = found.get(cell.entry)
      const level = entry ? levelFor(person, entry.type_id) : 'none'
      if (!entry || level === 'none' || (entry.trashed_at && level !== 'edit')) throw notFound()
      const type = types.find(each => each.id === entry.type_id)!
      if (!type.sending) throw notFound()
      if (!canPlan(person.access, level)) throw mayNotPlan()
      const channel = channels.find(each => each.id === cell.channel)
      if (!channel || channel.removed) throw notFound()
      if (!rowsOf(person, type).includes(cell.language)) {
        languageIn(person, type, cell.language)
        throw notFound()
      }
      if (!takes(channel, cell.language))
        throw new Refused({
          code: 'invalid_value',
          field: 'language',
          message: `${channel.name} doesn't take this language.`,
        })
      const key = keyOf(type, cell.language)
      const release =
        releases.get(cell.entry)?.find(each => each.language === key && each.channel === cell.channel) ??
        untouched(key, cell.channel)
      if (release.marker !== 0) throw changed()
      const at = cell.is === 'sent' ? momentOf(cell.at, person) : undefined
      return { ...cell, type, key, release, at }
    })

    const going = checked.map(({ entry, release, is }) => ({
      ...release,
      entry,
      ...(is === 'sent' ? { planned: null } : { going: false, planned: null }),
    }))
    // Two of the same cell, or one that someone else added first, is a cell that changed, as it is one at a time.
    if ((await addReleases(db, brand, going, person.id)) !== checked.length) throw changed()

    const sent: NewSend[] = []
    for (const [type, cells] of Map.groupBy(
      checked.filter(each => each.is === 'sent'),
      each => each.type,
    ))
      sent.push(...(await sendsOf(db, person, type, cells)))
    await addSends(db, brand, sent, person.id)
    await recordAll(
      db,
      checked.map(
        ({ entry, type, language, channel, is }): Activity => ({
          action: is === 'sent' ? 'sent' : 'release_changed',
          brand,
          user: person.id,
          subject: entry,
          details: { type: type.id, language, channel },
        }),
      ),
    )
  }
}

/** A cell as it was checked: where it is kept, and what it was until now. */
interface Checked extends PastCell {
  key: string
  release: Release
}

/** What each send of these cells of one type keeps: an exact copy of what went, and what was missing then. */
async function sendsOf(db: Database, person: Person, type: StoredType, cells: Checked[]): Promise<NewSend[]> {
  const keys = [...new Set(cells.map(each => each.key))]
  const held = await heldBy(
    db,
    [...new Set(cells.map(each => each.entry))],
    keys.map(key => atOf(type, key)),
  )
  const entries = cells.map(each => held.get(each.entry)!.get(each.key)!)
  const copies = await copiesOf(
    db,
    person,
    type,
    cells.map((each, i) => ({ entry: entries[i]!, code: each.language, text: each.release.text })),
  )
  return cells.map((each, i) => ({
    entry: each.entry,
    language: each.key,
    channel: each.channel,
    at: each.at!,
    link: null,
    note: '',
    copy: copies[i]!.copy,
    fingerprint: fingerprintOf(type, entries[i]!, each.release.text),
    missing: missingIn(type, entries[i]!),
    cleared: each.release.planned,
    files: copies[i]!.files,
  }))
}
