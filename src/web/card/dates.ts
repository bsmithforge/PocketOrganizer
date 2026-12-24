// Dates in the line under an entry's name. Where a date starts and where it ends read as one span,
// and a date on its own says what it is.

import type { TFunction } from 'i18next'
import { endsBefore, isMoment, isWhen, type When } from '../../shared/fields/date.ts'
import { translated } from '../../shared/translations.ts'
import type { EntryType } from '../../shared/types.ts'
import { formatBrief, formatSpan, zoneName } from '../text/format.ts'

export type Typed = Pick<EntryType, 'dates' | 'fields' | 'language'>

interface How {
  t: TFunction
  /** The place's time zone, which goes without saying. */
  zone: string
  /** This year, which goes without saying too. */
  year: string
  /** The language its names are read in. */
  language?: string | undefined
}

/**
 * What each date that is shown says, by the ID of its field, or nothing for where a date ends, when its start says both.
 * A start that has an end is when the entry is, so it needs no name. Any other date says what it is: "Deadline Dec 24".
 */
export function datesSaid(type: Typed, values: Record<string, unknown>, shown: string[], how: How) {
  const { t, zone, year, language } = how
  const fieldOf = (id: string | undefined) =>
    type.fields.find(each => each.id === id && (each.kind === 'date' || each.kind === 'date_time'))
  const whenOf = (id: string | undefined) => {
    const field = fieldOf(id)
    const value = field && values[field.key]
    return isWhen(value) ? value : undefined
  }
  // A line that wraps breaks after a comma or at a dash, never between "Dec" and "24".
  const whole = (text: string) => text.replace(/(?<!,) /g, '\u00a0')
  const day = (when: When) => whole(formatBrief(when, year))
  const days = (start: When, end: When) => whole(formatSpan(start, end, year))
  const inZone = (text: string, of: string) => t('card.inZone', { when: text, place: zoneName(of) })
  const brief = (when: When, always = false) =>
    isMoment(when) && (always || when.zone !== zone) ? inZone(day(when), when.zone) : day(when)
  const span = (start: When, end: When) => {
    if (!endsBefore(start, end)) {
      if (!isMoment(start) && !isMoment(end)) return days(start, end)
      if (isMoment(start) && isMoment(end) && start.zone === end.zone) {
        const text = days(start, end)
        return start.zone === zone ? text : inZone(text, start.zone)
      }
    }
    // Times in two zones each name theirs.
    const both = isMoment(start) && isMoment(end)
    return t('card.span', { start: brief(start, both), end: brief(end, both) })
  }

  const said = new Map<string, string>()
  for (const id of shown) {
    const value = whenOf(id)
    if (!value) continue
    const pair = type.dates.find(each => each.end && (each.field === id || each.end === id))
    if (pair?.field === id) {
      const end = shown.includes(pair.end!) ? whenOf(pair.end) : undefined
      said.set(id, end ? span(value, end) : brief(value))
    } else if (pair && shown.includes(pair.field) && whenOf(pair.field)) said.set(id, '')
    else said.set(id, t('card.named', { name: translated(fieldOf(id)!, 'name', language), when: brief(value) }))
  }
  return said
}
