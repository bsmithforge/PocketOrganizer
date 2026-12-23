// What a card says, in words.

import { useTranslation } from 'react-i18next'
import { daysFrom } from '../../shared/calendar.ts'
import { pictureOf, summaryOf } from '../../shared/cards.ts'
import type { Entry } from '../../shared/entries.ts'
import { type Grid, today } from '../../shared/sending.ts'
import { translated } from '../../shared/translations.ts'
import type { EntryType, Field } from '../../shared/types.ts'
import { hereZone } from '../calendar/days.ts'
import { useWords } from '../entry/words.ts'
import { useMe } from '../screens/shell.tsx'
import { channelName, useChannels } from '../sending/read.ts'
import { formatClock, languageName, locale } from '../text/format.ts'
import { type Card, type CardEntry, cardOf, type Next } from './content.ts'

interface Whole {
  whole?: boolean
  grid?: Grid | undefined
}

export interface Said extends Card {
  /** The values of the summary, joined. */
  line: string
  /** Each thing that comes next, in words. */
  said: string[]
  /** What these words are about, in the same order. */
  shownNext: Next[]
}

type Of = CardEntry & Partial<Pick<Entry, 'language'>> & { grid?: Grid | undefined }

function useLine() {
  const words = useWords()
  return (fields: Field[], entry: CardEntry) =>
    fields
      .map(field => words(field, entry.values[field.key], entry.linked))
      .filter(Boolean)
      .join(' · ')
}

/** A search row has no stage or Next line. Its missing fields may have values. */
export function useRow(entry: CardEntry, type: EntryType) {
  const line = useLine()
  return { ...pictureOf(entry, type), line: line(summaryOf(entry, type), entry) }
}

/**
 * An entry's card, and what it says. Lists and search leave formatted text out, and lists give where it goes.
 * The page and its card read both, so they give "whole" and its grid.
 */
export function useCard(entry: Of, type: EntryType, { whole = false, grid = entry.grid } = {} as Whole): Said {
  const { t } = useTranslation()
  const line = useLine()
  const { timeZone } = useMe()
  const { data: channels } = useChannels(type.sending)
  // Sends are due by the place's clock, and dates fall on days by the reader's, as on the calendar.
  const zone = hereZone()
  const card = cardOf(entry, type, { zone: timeZone, here: zone, grid, channels, listed: !whole })
  const now = today(timeZone)
  const here = entry.language ?? type.language
  const name = (field: Field) => translated(field, 'name', here)

  const say = (next: Next) => {
    switch (next.is) {
      case 'needed':
        return t('card.needed', { name: name(next.field) })
      case 'unwritten':
        return t('card.unwritten', { language: languageName(next.language) })
      case 'date': {
        // Times by the reader's clock, as the days are.
        const at = (when: string, moment: string | undefined) =>
          moment ? t('card.at', { when, time: formatClock(moment) }) : when
        const { until } = next
        if (until) {
          if (until.days === 0 && !until.at) return t('card.underWayToday')
          const day = until.days === 0 ? '' : until.days === 1 ? t('card.tomorrow') : dayIn(until.day, today(zone))
          return t('card.underWay', { when: day ? at(day, until.at) : formatClock(until.at!) })
        }
        if (next.days > 1)
          return t('card.dateIn', { name: name(next.field), count: next.days, day: dayIn(next.day, today(zone)) })
        return at(t(next.days ? 'card.dateTomorrow' : 'card.dateToday', { name: name(next.field) }), next.at)
      }
    }
    const channel = channels?.find(each => each.id === next.channel)
    const called = channel ? channelName(channel) : ''
    const where =
      next.language === here ? called : t('card.inLanguage', { channel: called, language: languageName(next.language) })
    if (next.is === 'due') return t('card.due', { where })
    const { day, at } = next.planned
    const days = daysFrom(now, day)
    const when = days === 0 ? t('card.today') : days === 1 ? t('card.tomorrow') : t('card.on', { day: dayIn(day, now) })
    const time = at && new Intl.DateTimeFormat(locale(), { timeStyle: 'short', timeZone }).format(new Date(at))
    return t('card.planned', { where, when: time ? t('card.at', { when, time }) : when })
  }

  // A channel's name comes a moment later than the entry. Until then, nothing is said about it.
  const shownNext = card.next.filter(each => !('channel' in each) || channels)
  return { ...card, line: line(card.summary, entry), said: shownNext.map(say), shownNext }
}

/** A day in few letters: with its weekday within a week, and with its year when that isn't this one. */
function dayIn(day: string, now: string) {
  const days = daysFrom(now, day)
  const style: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', timeZone: 'UTC' }
  if (days > 0 && days < 7) style.weekday = 'short'
  if (day.slice(0, 4) !== now.slice(0, 4)) style.year = 'numeric'
  return new Intl.DateTimeFormat(locale(), style).format(new Date(`${day}T00:00:00Z`))
}
