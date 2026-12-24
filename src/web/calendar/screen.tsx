// The calendar at its full size: a month with the names of things in it, and a list of its days beside it.

import { useNavigate, useSearch } from '@tanstack/react-router'
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CalendarItem } from '../../shared/calendar.ts'
import type { EntryType } from '../../shared/types.ts'
import { useTypes } from '../api.ts'
import { PeekLink } from '../card/peek.tsx'
import { usePageState } from '../list/return.ts'
import { Button } from '../parts/button.tsx'
import { ProblemText } from '../parts/form.tsx'
import { panel } from '../parts/panel.tsx'
import { TypeIcon } from '../parts/type-icon.tsx'
import { Page } from '../screens/shell.tsx'
import { formatDay, formatLongDay, formatMonth, locale } from '../text/format.ts'
import { addMonths, byDay, isMonth, todayHere, useMonth, weekStart, weeksOf } from './days.ts'
import { ItemLine, linkTo, useWords } from './item.tsx'

/** How many things a day of the month shows before it says how many more there are. */
const most = 3
type Hidden = Set<string>
const keyOf = (item: CalendarItem) => (item.kind === 'date' ? item.type : item.kind)

export function CalendarScreen() {
  const { t } = useTranslation()
  const { month: asked } = useSearch({ from: '/inside/calendar' })
  const navigate = useNavigate()
  const today = todayHere()
  // The address can say anything, and the screens around this one pass it on as it is.
  const month = isMonth(asked) ? asked : today.slice(0, 7)
  const weeks = weeksOf(month, weekStart(locale()))
  const { from, page, error } = useMonth(weeks)
  const { data: types = [] } = useTypes()
  const words = useWords()
  const [hidden, setHidden] = usePageState<Hidden>('hidden', new Set())
  const items = (page?.items ?? []).filter(each => !hidden.has(keyOf(each)))
  const last = weeks.at(-1)!.at(-1)!
  const days = byDay(items, from, last)
  const goTo = (month: string) => navigate({ to: '/calendar', search: { month } })
  const toggle = (key: string) =>
    setHidden(hidden => {
      const next = new Set(hidden)
      if (!next.delete(key)) next.add(key)
      return next
    })
  const showDay = (day: string) => document.getElementById(`day-${day}`)?.focus()

  const legend: { key: string; name: string; type?: EntryType }[] = [
    ...types.filter(each => each.calendar).map(each => ({ key: each.id, name: each.plural, type: each })),
    ...(types.some(each => each.sending)
      ? [
          { key: 'planned', name: t('calendar.planned') },
          { key: 'sent', name: t('calendar.sent') },
        ]
      : []),
  ]
  const ofMonth = [...days.keys()].filter(day => day.startsWith(month)).sort()
  return (
    <Page
      title={t('calendar.title')}
      wide
      actions={
        <div className="flex items-center gap-1">
          <Button variant="outline" onClick={() => goTo(today.slice(0, 7))} disabled={month === today.slice(0, 7)}>
            {t('calendar.today')}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('calendar.previous')}
            onClick={() => goTo(addMonths(month, -1))}
          >
            <ChevronLeftIcon className="rtl:rotate-180" />
          </Button>
          <Button variant="ghost" size="icon" aria-label={t('calendar.next')} onClick={() => goTo(addMonths(month, 1))}>
            <ChevronRightIcon className="rtl:rotate-180" />
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <h2 aria-live="polite" className="text-xl font-medium">
          {formatMonth(month)}
        </h2>
        {legend.length > 1 && (
          <fieldset className="flex flex-wrap items-center gap-2">
            <legend className="sr-only">{t('calendar.show')}</legend>
            {legend.map(({ key, name, type }) => (
              <Button
                key={key}
                variant="outline"
                size="sm"
                aria-pressed={!hidden.has(key)}
                className="aria-[pressed=false]:text-muted-foreground aria-[pressed=false]:line-through"
                onClick={() => toggle(key)}
              >
                {type && <TypeIcon icon={type.icon} color={type.color} className="size-4 rounded" />}
                {name}
              </Button>
            ))}
          </fieldset>
        )}
        <ProblemText error={error} />
        {page?.until && (
          <p className="text-sm text-muted-foreground">{t('calendar.tooMuch', { day: formatDay(page.until) })}</p>
        )}
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <table className="hidden w-full table-fixed border-collapse md:table" aria-label={formatMonth(month)}>
          <thead>
            <tr>
              {weeks[0]!.map(day => (
                <th key={day} scope="col" className="pb-2 text-start text-sm font-normal text-muted-foreground">
                  {weekday(day)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map(week => (
              <tr key={week[0]}>
                {week.map(day => {
                  const on = days.get(day) ?? []
                  const shown = on.length > most ? on.slice(0, most - 1) : on
                  const inMonth = day.startsWith(month)
                  return (
                    <td key={day} className={`h-28 border p-1 align-top ${inMonth ? '' : 'bg-muted/40'}`}>
                      <div
                        className={`mb-1 flex size-6 items-center justify-center rounded-full text-xs ${
                          day === today
                            ? 'bg-primary font-semibold text-primary-foreground'
                            : inMonth
                              ? ''
                              : 'text-muted-foreground'
                        }`}
                      >
                        <time dateTime={day}>{Number(day.slice(8))}</time>
                      </div>
                      <ul className="flex flex-col gap-0.5">
                        {shown.map((item, i) => {
                          const type = types.find(each => each.id === item.type)
                          return (
                            // biome-ignore lint/suspicious/noArrayIndexKey: the same entry can be there twice
                            <li key={i} data-tone={item.kind === 'date' ? type?.color : undefined}>
                              <PeekLink
                                entry={linkTo(item, type)}
                                tabIndex={-1}
                                className={`block truncate rounded px-1 text-xs outline-none hover:underline ${
                                  item.kind === 'date' ? 'bg-(--tone-soft) text-(--tone)' : 'border border-dashed'
                                } ${item.kind === 'planned' && item.due ? 'border-destructive text-destructive' : ''}`}
                              >
                                {item.title || t('entry.untitled')}
                              </PeekLink>
                            </li>
                          )
                        })}
                      </ul>
                      {on.length > shown.length && (
                        <button
                          type="button"
                          tabIndex={-1}
                          className="px-1 text-xs text-muted-foreground hover:underline"
                          onClick={() => showDay(day)}
                        >
                          {t('calendar.more', { count: on.length - shown.length })}
                        </button>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex flex-col gap-4 md:col-span-full lg:col-span-1">
          {page && !ofMonth.length && (
            <div {...panel('empty')}>
              <p className="text-sm text-muted-foreground">{t('calendar.nothingMonth')}</p>
            </div>
          )}
          {ofMonth.map(day => (
            <section key={day} aria-labelledby={`day-${day}`} {...panel('box', 'flex flex-col gap-1 p-0 py-2 text-sm')}>
              <h3 id={`day-${day}`} tabIndex={-1} className="px-4 font-medium outline-none focus-visible:underline">
                {day === today ? t('calendar.todayIs', { day: formatLongDay(day) }) : formatLongDay(day)}
              </h3>
              <ul>
                {days.get(day)!.map((item, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the same entry can be there twice
                  <ItemLine key={i} item={item} day={day} words={words} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </Page>
  )
}

const weekday = (day: string) =>
  new Intl.DateTimeFormat(locale(), { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`))
