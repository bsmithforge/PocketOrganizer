// The calendar on the home screen: a small month, what is on the chosen day, and what comes next.

import { Link } from '@tanstack/react-router'
import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { type KeyboardEvent, useEffect, useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { addDays, type CalendarItem } from '../../shared/calendar.ts'
import { Frame, Waiting } from '../home/frame.tsx'
import { usePageState } from '../list/return.ts'
import { Button } from '../parts/button.tsx'
import { ProblemText } from '../parts/form.tsx'
import { formatLongDay, formatMonth, formatShortDay, locale } from '../text/format.ts'
import { addMonths, byDay, todayHere, useMonth, weekStart, weeksOf } from './days.ts'
import { ItemLine, useWords } from './item.tsx'

/** How many things that come next are shown below the month, and how many of one day. */
const next = 5
const perDay = 2

export default function CalendarWidget() {
  const { t } = useTranslation()
  const id = useId()
  const today = todayHere()
  const [chosen, setChosen] = usePageState('day', today)
  const month = chosen.slice(0, 7)
  const weeks = weeksOf(month, weekStart(locale()))
  const { from, to, page, error } = useMonth(weeks)
  const days = byDay(page?.items ?? [], from, to)
  const words = useWords()
  const grid = useRef<HTMLTableElement>(null)
  const moved = useRef(false)
  // biome-ignore lint/correctness/useExhaustiveDependencies: only once another day is chosen by keyboard
  useEffect(() => {
    if (moved.current) grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus()
    moved.current = false
  }, [chosen])

  const go = (day: string) => {
    moved.current = true
    setChosen(day)
  }
  const onKey = (event: KeyboardEvent) => {
    const steps: Record<string, () => string> = {
      ArrowLeft: () => addDays(chosen, document.dir === 'rtl' ? 1 : -1),
      ArrowRight: () => addDays(chosen, document.dir === 'rtl' ? -1 : 1),
      ArrowUp: () => addDays(chosen, -7),
      ArrowDown: () => addDays(chosen, 7),
      Home: () => weeks.find(week => week.includes(chosen))![0]!,
      End: () => weeks.find(week => week.includes(chosen))![6]!,
      PageUp: () => `${addMonths(month, -1)}-01`,
      PageDown: () => `${addMonths(month, 1)}-01`,
    }
    const step = steps[event.key]
    if (!step) return
    event.preventDefault()
    go(step())
  }

  const onChosen = days.get(chosen) ?? []
  // Each once, on the first day it is on after the chosen one, unless it is on that one already. A full day says how
  // many more it has, so that it doesn't hide the days after it.
  const seen = new Set(onChosen)
  const later: { day: string; item?: CalendarItem; more?: number }[] = []
  for (const [day, items] of [...days.entries()].toSorted(([a], [b]) => a.localeCompare(b))) {
    if (day <= chosen || later.length >= next) continue
    const fresh = items.filter(item => !seen.has(item) && seen.add(item))
    later.push(...fresh.slice(0, perDay).map(item => ({ day, item })))
    if (fresh.length > perDay) later.push({ day, more: fresh.length - perDay })
  }
  return (
    <Frame
      kind="calendar"
      icon={<CalendarIcon aria-hidden className="m-1 size-4 text-muted-foreground" />}
      title={t('calendar.title')}
      action={
        <Link to="/calendar" search={{ month }} className="text-link hover:underline">
          {t('calendar.open')}
        </Link>
      }
    >
      <div className="flex items-center gap-1 px-3">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t('calendar.previous')}
          onClick={() => setChosen(`${addMonths(month, -1)}-01`)}
        >
          <ChevronLeftIcon className="rtl:rotate-180" />
        </Button>
        <h3 id={`${id}-month`} aria-live="polite" className="flex-1 text-center font-medium">
          {formatMonth(month)}
        </h3>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t('calendar.next')}
          onClick={() => setChosen(`${addMonths(month, 1)}-01`)}
        >
          <ChevronRightIcon className="rtl:rotate-180" />
        </Button>
      </div>
      <table ref={grid} aria-labelledby={`${id}-month`} className="mx-3 table-fixed" onKeyDown={onKey}>
        <thead>
          <tr>
            {weeks[0]!.map(day => (
              <th key={day} scope="col" className="pb-1 text-xs font-normal text-muted-foreground">
                <abbr title={weekday(day, 'long')} className="no-underline">
                  {weekday(day, 'narrow')}
                </abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map(week => (
            <tr key={week[0]}>
              {week.map(day => {
                const count = days.get(day)?.length ?? 0
                const isChosen = day === chosen
                return (
                  <td key={day} className="p-0.5 text-center">
                    <button
                      type="button"
                      tabIndex={isChosen ? 0 : -1}
                      aria-pressed={isChosen}
                      aria-current={day === today ? 'date' : undefined}
                      aria-label={
                        count
                          ? t('calendar.dayWith', { day: formatLongDay(day, true), count })
                          : formatLongDay(day, true)
                      }
                      onClick={() => setChosen(day)}
                      className={`relative mx-auto flex size-8 items-center justify-center rounded-full text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        isChosen ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
                      } ${day.slice(0, 7) === month ? '' : 'text-muted-foreground'} ${
                        day === today && !isChosen ? 'font-semibold text-link' : ''
                      }`}
                    >
                      {Number(day.slice(8))}
                      {count > 0 && (
                        <span
                          aria-hidden
                          className={`absolute bottom-1 size-1 rounded-full ${isChosen ? 'bg-primary-foreground' : 'bg-current'}`}
                        />
                      )}
                    </button>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {error && !page ? (
        <div className="px-4">
          <ProblemText error={error} />
        </div>
      ) : !page ? (
        <Waiting lines={3} />
      ) : (
        <>
          <h3 className="px-4 pt-2 font-medium">{chosen === today ? t('calendar.today') : formatLongDay(chosen)}</h3>
          {onChosen.length ? (
            <ul>
              {onChosen.map((item, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the same entry can be there twice
                <ItemLine key={i} item={item} day={chosen} words={words} />
              ))}
            </ul>
          ) : (
            <p className="px-4 text-muted-foreground">{t('calendar.nothing')}</p>
          )}
          <h3 className="px-4 pt-2 font-medium">{t('calendar.comingUp')}</h3>
          {later.length ? (
            <ul>
              {later.map(({ day, item, more }, i) =>
                item ? (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the same entry can be there twice
                  <ItemLine key={i} item={item} day={day} words={words} dated />
                ) : (
                  <li key={day} className="flex min-h-8 items-center px-4">
                    <button type="button" className="text-link hover:underline" onClick={() => setChosen(day)}>
                      {t('calendar.moreOn', { count: more, day: formatShortDay(day) })}
                    </button>
                  </li>
                ),
              )}
            </ul>
          ) : (
            <p className="px-4 text-muted-foreground">{t('calendar.nothingComing')}</p>
          )}
        </>
      )}
    </Frame>
  )
}

const weekday = (day: string, weekday: 'long' | 'narrow') =>
  new Intl.DateTimeFormat(locale(), { weekday, timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`))
