// The days a plan is most often for, offered first: today, tomorrow, and the next Friday and Monday.

import type { TFunction } from 'i18next'
import { type Plan, today } from '../../shared/sending.ts'
import { locale } from '../text/format.ts'

const plus = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

/** The days to offer, each with its name, such as "Today" or "Fri 26". Days are where the place is. */
export function soonDays(zone: string, t: TFunction, at = new Date()) {
  const now = today(zone, at)
  const weekday = new Date(`${now}T00:00:00Z`).getUTCDay()
  const next = (to: number) => plus(now, (to - weekday + 7) % 7 || 7)
  const format = new Intl.DateTimeFormat(locale(), { weekday: 'short', day: 'numeric', timeZone: 'UTC' })
  // The weekday first, as it is what people look for.
  const named = (day: string) => {
    const parts = format.formatToParts(new Date(`${day}T00:00:00Z`))
    return ['weekday', 'day'].map(type => parts.find(each => each.type === type)?.value).join(' ')
  }
  return [...new Set([now, plus(now, 1), next(5), next(1)])].sort().map(day => ({
    day,
    name: day === now ? t('planning.today') : day === plus(now, 1) ? t('planning.tomorrow') : named(day),
  }))
}

/** A plan as the address takes it back: its moment, or its day. */
export const plannedOf = (plan: Plan | null) => (plan ? (plan.at ?? plan.day) : null)
