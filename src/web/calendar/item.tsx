// One thing on the calendar, in words: what it is, and when, where or to where it goes.

import { useTranslation } from 'react-i18next'
import type { CalendarItem } from '../../shared/calendar.ts'
import type { EntryType } from '../../shared/types.ts'
import { useTypes } from '../api.ts'
import { PeekLink } from '../card/peek.tsx'
import { lead, line } from '../home/frame.tsx'
import { TypeIcon } from '../parts/type-icon.tsx'
import { useMe } from '../screens/shell.tsx'
import { channelName, useChannels } from '../sending/read.ts'
import { formatClock, formatDay, formatShortDay, languageName, zoneName } from '../text/format.ts'
import { hereZone, spanOf } from './days.ts'

/** What to say about each thing, beside its name. */
export function useWords() {
  const { t } = useTranslation()
  const { languages } = useMe()
  const { data: types = [] } = useTypes()
  const { data: channels = [] } = useChannels(types.some(each => each.sending))
  const here = hereZone()
  const clock = (at: string, zone?: string) =>
    zone && zone !== here && formatClock(at, zone) !== formatClock(at)
      ? t('calendar.inZone', { time: formatClock(at), there: formatClock(at, zone), zone: zoneName(zone) })
      : formatClock(at)
  const where = (channel: string, language: string) => {
    const found = channels.find(each => each.id === channel)
    const name = found ? channelName(found) : ''
    return languages.length > 1 ? t('sending.cellTitle', { channel: name, language: languageName(language) }) : name
  }
  return (item: CalendarItem, day?: string) => {
    const type = types.find(each => each.id === item.type)
    if (item.kind === 'sent')
      return { type, detail: [t('calendar.sentTo', { where: where(item.channel, item.language) }), clock(item.at)] }
    if (item.kind === 'planned') {
      const to = where(item.channel, item.language)
      if (item.due && !item.hold) return { type, detail: [t('card.due', { where: to })] }
      return {
        type,
        detail: [
          t('calendar.plannedFor', { where: to }),
          item.hold ? t('sending.hold') : item.at ? clock(item.at) : '',
        ],
      }
    }
    const [first, last] = spanOf(item, here)
    const field = type && type.dates.length > 1 ? type.fields.find(each => each.id === item.field)?.name : undefined
    return {
      type,
      detail: [
        item.zone && (!day || day === first) ? clock(item.start, item.zone) : '',
        field ?? '',
        item.place ?? '',
        last > first && (!day || day === first)
          ? t('calendar.until', {
              day: last.slice(0, 4) === first.slice(0, 4) ? formatShortDay(last) : formatDay(last),
            })
          : '',
      ],
    }
  }
}

/** A plan or a send belongs to one language. A date belongs to the entry as a whole. */
export const linkTo = (item: CalendarItem, type: EntryType | undefined) => ({
  id: item.entry,
  type: item.type,
  title: item.title,
  language: item.kind !== 'date' && type?.languages && item.language !== type.language ? item.language : undefined,
})

/** A line that leads to the entry. It says its day when it is in a list of several days. */
export function ItemLine({
  item,
  day,
  words,
  dated = false,
}: {
  item: CalendarItem
  day?: string
  words: ReturnType<typeof useWords>
  dated?: boolean
}) {
  const { t } = useTranslation()
  const { type, detail } = words(item, day)
  const said = detail.filter(Boolean).join(' · ')
  return (
    <li data-slot="line" className={lineOf}>
      {dated && day && (
        <time dateTime={day} className="w-14 shrink-0 self-start pt-px text-muted-foreground">
          {formatShortDay(day)}
        </time>
      )}
      {type && <TypeIcon icon={type.icon} color={type.color} className="size-5 shrink-0 self-start rounded" />}
      <span className="flex min-w-0 flex-1 flex-col">
        <PeekLink entry={linkTo(item, type)} className={lead}>
          {item.title || t('entry.untitled')}
        </PeekLink>
        {said && <span className="truncate text-xs text-muted-foreground">{said}</span>}
      </span>
    </li>
  )
}

/** As a line of a widget, with what is said about it below its name. */
const lineOf = line.replace(/ \[&>:last-child.*$/, '').replace('items-center', 'items-start')
