// Dates as someone fills them in. A date and time starts as a day alone, which is the whole day, and has a time only
// once someone adds one. A time belongs to a time zone, which shows beside it and can be changed there.

import { ChevronDownIcon, PlusIcon, XIcon } from 'lucide-react'
import { type MouseEvent, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isDay, isMoment, localTime, momentAt, theDay } from '../../shared/fields/date.ts'
import { isEmpty } from '../../shared/fields/rules.ts'
import { Button } from '../parts/button.tsx'
import { Input } from '../parts/input.tsx'
import { useMe } from '../screens/shell.tsx'
import { zoneName } from '../text/format.ts'
import type { InputProps } from './input.tsx'

/** Where something ends begins where it starts, so that nobody types the same day twice. */
function useStartsFrom({ value, startsFrom, onChange }: InputProps) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when it opens, so that emptying it later works
  useEffect(() => {
    if (isEmpty(value) && !isEmpty(startsFrom)) onChange(startsFrom)
  }, [])
}

/** Clicking a button here leaves the focus where it was, so that the field isn't left, also in Safari. */
const keepFocus = (event: MouseEvent) => event.preventDefault()

export function DayInput(props: InputProps) {
  const { value, onChange, attributes } = props
  useStartsFrom(props)
  return (
    <Input
      {...attributes}
      type="date"
      className="max-w-44"
      max="9999-12-31"
      value={typeof value === 'string' ? value : ''}
      // A date that is only half typed looks empty, which would clear it.
      onChange={({ target }) => target.validity.badInput || onChange(target.value || null)}
    />
  )
}

export function DayTimeInput(props: InputProps) {
  const { value, onChange, onChosen, attributes, field } = props
  const { t } = useTranslation()
  const { timeZone } = useMe()
  const dayBox = useRef<HTMLInputElement>(null)
  useStartsFrom(props)
  const moment = isMoment(value) ? value : undefined
  const day = moment ? theDay(moment) : typeof value === 'string' && isDay(value) ? value : ''
  const clock = moment ? localTime(moment.at, moment.zone).slice(11) : ''
  // The time box is open before there is a time, while someone types one.
  const [adding, setAdding] = useState(false)
  const at = (day: string, clock: string, zone: string) => ({ at: momentAt(`${day} ${clock}`, zone), zone })
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only notices when the focus leaves it
    <div
      data-slot="day-time"
      className="flex flex-wrap items-center gap-1.5"
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setAdding(false)
      }}
    >
      <Input
        {...attributes}
        ref={dayBox}
        type="date"
        className="w-40"
        max="9999-12-31"
        value={day}
        onChange={({ target }) => {
          // A date that is only half typed looks empty, which would clear it.
          if (target.validity.badInput) return
          // The time stays the same on another day.
          onChange(!target.value ? null : moment ? at(target.value, clock, moment.zone) : target.value)
        }}
      />
      {(moment || adding) && (
        <>
          <Input
            type="time"
            className="w-32"
            aria-label={t('entry.timeOf', { name: field.name })}
            autoFocus={adding && !moment}
            {...(clock.length > 5 ? { step: 1 } : {})}
            value={clock}
            onFocus={() => setAdding(true)}
            onChange={({ target }) => {
              if (target.validity.badInput || !day) return
              onChange(target.value ? at(day, target.value, moment?.zone ?? timeZone) : day)
            }}
          />
          {/* The zone and the button that takes the time off wrap together, so the button is never alone on a phone. */}
          <span className="inline-flex max-w-full items-center gap-1.5">
            {moment && (
              <span data-slot="zone" className="relative inline-flex max-w-full">
                <select
                  aria-label={t('entry.zoneOf', { name: field.name })}
                  className="field-sizing-content h-7 max-w-56 min-w-0 appearance-none truncate rounded-full border border-input bg-secondary ps-3 pe-7 text-sm text-secondary-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 [&_*]:bg-popover [&_*]:text-popover-foreground"
                  value={moment.zone}
                  onChange={({ target }) => {
                    // The clock stays as it was written: 2:00 PM is 2:00 PM there now.
                    onChange(at(day, clock, target.value))
                    onChosen?.()
                  }}
                >
                  <optgroup label={t('entry.zoneDefault')}>
                    <option value={timeZone}>{t('entry.zoneTime', { place: zoneName(timeZone) })}</option>
                  </optgroup>
                  <optgroup label={t('entry.zoneOthers')}>
                    {zonesBut(timeZone, moment.zone).map(each => (
                      <option key={each} value={each}>
                        {t('entry.zoneTime', { place: zoneName(each) })}
                      </option>
                    ))}
                  </optgroup>
                </select>
                <ChevronDownIcon aria-hidden className="pointer-events-none absolute end-2 top-1.5 size-4 opacity-60" />
              </span>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground"
              aria-label={t('entry.removeTime', { name: field.name })}
              onMouseDown={keepFocus}
              onClick={() => {
                setAdding(false)
                if (moment) onChange(day)
                dayBox.current?.focus()
              }}
            >
              <XIcon />
            </Button>
          </span>
        </>
      )}
      {!moment && !adding && day && (
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground"
          onMouseDown={keepFocus}
          onClick={() => setAdding(true)}
        >
          <PlusIcon data-icon="inline-start" />
          {t('entry.addTime')}
        </Button>
      )}
    </div>
  )
}

let zones: string[] | undefined
/** Every time zone by the name of its place, without the place's own, which comes first. */
function zonesBut(own: string, current: string) {
  zones ??= Intl.supportedValuesOf('timeZone').toSorted((a, b) => zoneName(a).localeCompare(zoneName(b)))
  return [...(zones.includes(current) || current === own ? [] : [current]), ...zones.filter(each => each !== own)]
}
