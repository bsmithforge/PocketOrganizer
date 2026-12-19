// Which days things fall on, by the clock of whoever is looking, and the weeks of a month.

import { useQuery } from '@tanstack/react-query'
import { addDays, type CalendarItem, type CalendarPage, mostDays } from '../../shared/calendar.ts'
import { ask } from '../api.ts'

export const hereZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

/** The day a moment falls on in a time zone, such as 2026-12-18. */
export const dayOf = (at: string, zone = hereZone()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(at),
  )

export const todayHere = () => dayOf(new Date().toISOString())

/** The first and last day something is on. A time is on the day the clock here says. */
export function spanOf(item: CalendarItem, zone = hereZone()): [string, string] {
  if (item.kind === 'date') {
    const first = item.zone ? dayOf(item.start, zone) : item.start
    const last = item.end ? (item.zone ? dayOf(item.end, zone) : item.end) : first
    return last < first ? [first, first] : [first, last]
  }
  const day = item.kind === 'planned' && !item.at ? item.day : dayOf(item.at!, zone)
  return [day, day]
}

/** What is on each day from one to another. Something that lasts is on each of its days. */
export function byDay(items: CalendarItem[], from: string, to: string, zone = hereZone()) {
  const days = new Map<string, CalendarItem[]>()
  for (const item of items) {
    const [first, last] = spanOf(item, zone)
    for (let day = first < from ? from : first; day <= last && day <= to; day = addDays(day, 1))
      days.set(day, [...(days.get(day) ?? []), item])
  }
  return days
}

/** The day weeks start on where someone is from: 1 for Monday, 7 for Sunday. */
export function weekStart(locale: string) {
  try {
    const about = new Intl.Locale(locale) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number }
      weekInfo?: { firstDay: number }
    }
    const first = about.getWeekInfo?.().firstDay ?? about.weekInfo?.firstDay
    if (first) return first
  } catch {}
  // For browsers that can't say, those regions that mostly start on Sunday.
  return /-(US|CA|MX|BR|JP|KR|TW|HK|PH|IL|IN|ZA|AR|CO|PE|SA)$/i.test(locale) ? 7 : 1
}

/** Monday is 1 and Sunday 7. */
const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay() || 7

/** The weeks that show a month, from the day weeks start on. */
export function weeksOf(month: string, first: number) {
  let day = addDays(`${month}-01`, -((weekdayOf(`${month}-01`) - first + 7) % 7))
  const weeks: string[][] = []
  do {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(day, i)))
    day = addDays(day, 7)
  } while (day.slice(0, 7) === month)
  return weeks
}

export function addMonths(month: string, count: number) {
  const date = new Date(`${month}-01T00:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() + count)
  return date.toISOString().slice(0, 7)
}

export const isMonth = (month: unknown): month is string =>
  typeof month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(month)

/** What falls on a month as it is shown, and on the weeks after it, as far as one request reaches. */
export function useMonth(weeks: string[][]) {
  const from = weeks[0]![0]!
  const to = addDays(from, mostDays - 1)
  const { data, error } = useQuery({
    queryKey: ['calendar', from, to],
    queryFn: () => ask<CalendarPage>(`/calendar?from=${from}&to=${to}`),
  })
  return { from, to, page: data, error }
}
