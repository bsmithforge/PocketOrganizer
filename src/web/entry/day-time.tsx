// Dates as someone fills them in. A date and time starts as a day alone, which is the whole day, and has a time only
// once someone adds one. A time belongs to a time zone, which shows beside it and can be changed there.

import { ChevronDownIcon, PlusIcon, XIcon } from 'lucide-react'
import { type MouseEvent, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isDay, isMoment, localTime, momentAt, theDay, type When } from '../../shared/fields/date.ts'
import { isEmpty } from '../../shared/fields/rules.ts'
import { today } from '../../shared/sending.ts'
import { hereZone } from '../calendar/days.ts'
import { Button } from '../parts/button.tsx'
import { Input } from '../parts/input.tsx'
import { useMe } from '../screens/shell.tsx'
import { formatMoment, zoneName } from '../text/format.ts'
import type { InputAttributes, InputProps } from './input.tsx'

/**
 * The place's clock, which plans and sends go by, so that one moment reads the same everywhere in them. Where this
 * browser's clock is another, its zone is named, as "Paris time".
 */
export function usePlaceClock() {
  const { t } = useTranslation()
  const { timeZone } = useMe()
  const place = zoneName(timeZone)
  const named = hereZone() === timeZone ? undefined : t('entry.zoneTime', { place })
  const format = (at: string) => {
    const text = formatMoment({ at, zone: timeZone }, timeZone)
    return named ? t('card.inZone', { when: text, place }) : text
  }
  return { named, format }
}

/** The zone that a time typed beside it is in, where it isn't this browser's. */
export function PlaceZone() {
  const { named } = usePlaceClock()
  return named ? <span className="text-sm text-muted-foreground">{named}</span> : null
}

/** Where something ends begins where it starts, so that nobody types the same day twice. */
function useStartsFrom({ value, startsFrom, onChange }: InputProps) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when it opens, so that emptying it later works
  useEffect(() => {
    if (isEmpty(value) && !isEmpty(startsFrom)) onChange(startsFrom)
  }, [])
}

/** Wide enough for a day and its placeholder at the size of its words, and no wider, for a column of a table. */
const dayWidth = 'w-36 md:w-33'

/** Clicking a button here leaves the focus where it was, so that the field isn't left, also in Safari. */
const keepFocus = (event: MouseEvent) => event.preventDefault()

/** Today by the clock of whoever is writing, while a day is still to be given. It saves at once, as a day picked does. */
function Today({ onDay }: { onDay: (day: string) => void }) {
  const { t } = useTranslation()
  return (
    <Button
      variant="ghost"
      size="sm"
      className="text-muted-foreground"
      onMouseDown={keepFocus}
      onClick={() => onDay(today(hereZone()))}
    >
      {t('entry.today')}
    </Button>
  )
}

export function DayInput(props: InputProps) {
  const { value, onChange, onChosen, attributes } = props
  const dayBox = useRef<HTMLInputElement>(null)
  useStartsFrom(props)
  const day = typeof value === 'string' ? value : ''
  return (
    <div data-slot="day-time" className="flex flex-wrap items-center gap-1.5">
      <Input
        {...attributes}
        ref={dayBox}
        type="date"
        className={dayWidth}
        max="9999-12-31"
        value={day}
        // A date that is only half typed looks empty, which would clear it.
        onChange={({ target }) => target.validity.badInput || onChange(target.value || null)}
      />
      {!day && (
        <Today
          onDay={day => {
            onChange(day)
            onChosen?.()
            dayBox.current?.focus()
          }}
        />
      )}
    </div>
  )
}

export function DayTimeInput(props: InputProps) {
  useStartsFrom(props)
  const { value, onChange, onChosen, attributes, field } = props
  return <DayTime {...{ value, onChange, onChosen, attributes }} name={field.name} />
}

export interface DayTimeProps {
  value: unknown
  onChange: (value: When | null) => void
  /** Says that something was chosen, such as a time zone, so that it can be saved at once. */
  onChosen?: (() => void) | undefined
  attributes: InputAttributes
  /** What it is, such as "Start", which names its time for screen readers. */
  name: string
  /** What the time box and the button that takes it off say, when "Time of Start" wouldn't fit. */
  labels?: { time: string; remove: string } | undefined
  /** Without a zone to choose: a plan's time is always the place's. */
  zoneless?: boolean | undefined
  /** Without "Today", where other days to choose stand beside it. */
  noToday?: boolean | undefined
}

/** A day, and a time if it has one, with the zone of that time beside it. */
export function DayTime({ value, onChange, onChosen, attributes, name, labels, zoneless, noToday }: DayTimeProps) {
  const { t } = useTranslation()
  const { timeZone } = useMe()
  const dayBox = useRef<HTMLInputElement>(null)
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
        className={dayWidth}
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
            aria-label={labels?.time ?? t('entry.timeOf', { name })}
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
            {moment && zoneless && <PlaceZone />}
            {moment && !zoneless && (
              <span data-slot="zone" className="relative inline-flex max-w-full">
                <select
                  aria-label={t('entry.zoneOf', { name })}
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
              aria-label={labels?.remove ?? t('entry.removeTime', { name })}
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
      {!day && !adding && !noToday && (
        <Today
          onDay={day => {
            onChange(day)
            onChosen?.()
            dayBox.current?.focus()
          }}
        />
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
