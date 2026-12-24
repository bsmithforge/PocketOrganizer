// A day, and optionally a time, for one release or for a whole language or channel.

import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isMoment, localTime, momentAt, theDay } from '../../shared/fields/date.ts'
import type { Release } from '../../shared/sending.ts'
import { queries, send } from '../api.ts'
import { DayTime } from '../entry/day-time.tsx'
import { Button } from '../parts/button.tsx'
import { DialogContent, DialogHeader, DialogTitle } from '../parts/dialog.tsx'
import { FieldLabel, Field as Row } from '../parts/field.tsx'
import { ProblemText } from '../parts/form.tsx'
import { useMe } from '../screens/shell.tsx'
import { formatList } from '../text/format.ts'
import { soonDays } from './days.ts'
import { refresh } from './work.ts'

interface PlanProps {
  entry: string
  releases: Release[]
  title: string
  names?: string[] | undefined
  /** Which cells were left as they were, and why. */
  left?: string | undefined
}

/** A day and a time of choice, for one release or for several at once. */
export function When({ entry, title, names, left, releases, close }: PlanProps & { close: () => void }) {
  const { t } = useTranslation()
  const id = useId()
  const { timeZone } = useMe()
  // Stay with the plans we opened. A later refresh mustn't give us permission to overwrite a newer one.
  const [cells] = useState(releases)
  const planned = cells[0]?.planned
  const same = cells.every(each => each.planned?.day === planned?.day && each.planned?.at === planned?.at)
  const [day, setDay] = useState(same ? (planned?.day ?? '') : '')
  const [time, setTime] = useState(same && planned?.at ? localTime(planned.at, timeZone).slice(11, 16) : '')
  const save = useMutation({
    mutationFn: (clear: boolean) => {
      const planned = clear ? null : time ? momentAt(`${day} ${time}`, timeZone) : day
      const first = cells[0]!
      if (cells.length === 1)
        return send('PATCH', `/entries/${entry}/releases/${first.language}/${first.channel}`, {
          marker: first.marker,
          planned,
        })
      return send('PATCH', `/entries/${entry}/releases`, {
        planned,
        cells: cells.map(({ language, channel, marker }) => ({ language, channel, marker })),
      })
    },
    onSuccess: async () => {
      await refresh(entry)
      close()
    },
    onError: () => queries.invalidateQueries({ queryKey: ['releases', entry] }),
  })
  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle className="pe-8 leading-snug break-words">{title}</DialogTitle>
        {names && (
          <p className="text-muted-foreground">
            {t('planning.include', { names: formatList(names) })} {left}
          </p>
        )}
      </DialogHeader>
      <form
        className="flex flex-col gap-4"
        onSubmit={event => {
          event.stopPropagation()
          event.preventDefault()
          if (day && !save.isPending) save.mutate(false)
        }}
      >
        <PlanDay
          id={`${id}-day`}
          day={day}
          time={time}
          onChange={(day, time) => {
            setDay(day)
            setTime(time)
          }}
        />
        <ProblemText error={save.error} />
        <div className="flex gap-2">
          <Button type="submit" disabled={!day || save.isPending} focusableWhenDisabled>
            {t('save')}
          </Button>
          {cells.some(each => each.planned) && (
            <Button variant="ghost" disabled={save.isPending} onClick={() => save.mutate(true)}>
              {t('sending.noPlan')}
            </Button>
          )}
        </div>
      </form>
    </DialogContent>
  )
}

/**
 * A plan's day, typed day first, and a time if someone likes, always by the place's clock. Planning several can also
 * offer the days a plan is most often for, as the menu of a channel does.
 */
export function PlanDay({
  id,
  day,
  time,
  quick = false,
  describedBy,
  onChange,
}: {
  id: string
  day: string
  /** Such as "14:00", or nothing. */
  time: string
  quick?: boolean
  describedBy?: string | undefined
  onChange: (day: string, time: string) => void
}) {
  const { t } = useTranslation()
  const { timeZone } = useMe()
  const value = !day ? null : time ? { at: momentAt(`${day} ${time}`, timeZone), zone: timeZone } : day
  return (
    <Row>
      <FieldLabel htmlFor={id}>{t('sending.day')}</FieldLabel>
      {quick && (
        <div className="flex flex-wrap gap-1">
          {soonDays(timeZone, t).map(each => (
            <Button
              key={each.day}
              type="button"
              variant="outline"
              size="sm"
              data-slot="plan-day"
              aria-pressed={each.day === day}
              className="rounded-full aria-pressed:border-primary aria-pressed:font-medium"
              onClick={() => onChange(each.day, time)}
            >
              {each.name}
            </Button>
          ))}
        </div>
      )}
      <DayTime
        value={value}
        name={t('sending.day')}
        labels={{ time: t('sending.time'), remove: t('sending.removeTime') }}
        zoneless
        noToday={quick}
        attributes={{ id, ...(describedBy ? { 'aria-describedby': describedBy } : {}) }}
        onChange={next =>
          !next
            ? onChange('', '')
            : isMoment(next)
              ? onChange(theDay(next), localTime(next.at, next.zone).slice(11, 16))
              : onChange(next, '')
        }
      />
    </Row>
  )
}
