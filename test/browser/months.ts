// Finding a day in the calendar of the home screen, which shows one month at a time.

import { expect, type Locator } from '@playwright/test'

/** A day ahead, after showing the next month when the one shown ends before it, as it does near the end of a month. */
export async function dayAhead(calendar: Locator, day: string) {
  const style = { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' } as const
  const said = new Intl.DateTimeFormat('en-US', style).format(new Date(`${day}T00:00:00Z`))
  const each = calendar.getByRole('button', { name: new RegExp(`^${said}(,|$)`) })
  const next = calendar.getByRole('button', { name: 'Next month' })
  await expect(next).toBeVisible()
  if (!(await each.count())) await next.click()
  return each
}
