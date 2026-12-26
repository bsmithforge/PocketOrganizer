// Where the entries of a folder went before they came here. Its files never say, so whoever brings them says it once
// for each channel. Undo deletes the entries, and what was said of them goes with them.

import { isDay, isMoment, momentAt } from '../../shared/fields/date.ts'
import type { ImportChoices } from '../../shared/imports.ts'
import { takes } from '../../shared/sending.ts'
import type { Person } from '../access.ts'
import { readMany } from '../data/entries.ts'
import { listChannels } from '../data/sending.ts'
import type { StoredType } from '../data/types.ts'
import type { Tools } from '../tools.ts'
import type { Plan, PlannedEntry } from './import-plan.ts'
import type { PlannedType } from './import-types.ts'
import { changeRelease } from './sending.ts'
import { markSent } from './sends.ts'

/** The field that says when an entry is from: the first of its dates on the calendar, or else its first date. */
const whenOf = (type: StoredType) =>
  type.dates[0]?.field ?? type.fields.find(each => each.kind === 'date' || each.kind === 'date_time')?.id

/** When it went out: its own day, at noon in the place, or its own moment. Never later than now. */
function sentAt(value: unknown, zone: string) {
  const at = isMoment(value)
    ? value.at
    : typeof value === 'string' && isDay(value)
      ? momentAt(`${value} 12:00`, zone)
      : undefined
  return at && Date.parse(at) < Date.now() ? at : undefined
}

/**
 * Records what was said, for the entries that are new, in each language a file gave them that the channel takes.
 * One entry at a time, as several sends are.
 */
export async function sayPast(
  tools: Tools,
  me: Person,
  plan: Plan,
  choices: ImportChoices,
  added: PlannedEntry[],
  stored: (type: PlannedType) => StoredType,
) {
  const channels = await listChannels(tools.db, me.brand.id)
  for (const [key, said] of Object.entries(choices.past ?? {})) {
    const type = plan.types.find(each => each.key === key)!
    const chosen = Object.entries(said).filter(([, is]) => is !== 'not_planned')
    const entries = added.filter(each => each.type === type)
    if (!chosen.length || !entries.length) continue
    const here = stored(type)
    const when = whenOf(here)
    // In parts, since a database takes only so many values in one query.
    const days = new Map<string, unknown>()
    for (let i = 0; when && i < entries.length; i += 1000) {
      const ids = entries.slice(i, i + 1000).map(each => each.id)
      for (const each of await readMany(tools.db, me.brand.id, ids, false))
        days.set(each.id, each.shared[when] ?? each.own[when])
    }
    for (const entry of entries) {
      const at = sentAt(days.get(entry.id), me.brand.timeZone)
      const languages = new Set(entry.files.map(each => each.where?.language ?? here.language))
      for (const language of languages)
        for (const [id, is] of chosen) {
          if (!takes(channels.find(each => each.id === id)!, language)) continue
          if (is === 'sent') await markSent(tools, me, entry.id, language, id, { marker: 0, at, anyway: true })
          else await changeRelease(tools, me, entry.id, language, id, { marker: 0, going: false })
        }
    }
  }
}
