// The address for the calendar.

import { Hono } from 'hono'
import { z } from 'zod'
import { mostDays, mostItems } from '../../shared/calendar.ts'
import { calendarOf, toSendOf } from '../actions/calendar.ts'
import type { Tools } from '../tools.ts'
import { about } from './about.ts'
import { calendarPage, toSend } from './answers.ts'
import { readQuery } from './input.ts'
import type { SignedIn } from './people.ts'

const day = z.string().regex(/^\d{4}-\d\d-\d\d$/, 'must be a day, such as 2026-12-15')
const calendarQuery = z.strictObject({
  from: day.describe('The first day'),
  to: day.describe(`The last day, at most ${mostDays - 1} days after the first`),
})
const toSendQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(50).default(8).describe('The most to give'),
})

export function calendarRoutes(tools: Tools) {
  return new Hono<SignedIn>()
    .get(
      '/to-send',
      about(
        'own',
        'What is planned to go out and has not yet, for types you can see: what is due first, then the rest by when.',
        { query: toSendQuery, gives: toSend },
      ),
      async c => c.json(await toSendOf(tools, c.get('person'), readQuery(c, toSendQuery).limit)),
    )
    .get(
      '/calendar',
      about(
        'own',
        `What falls on some days: the dates of types on the calendar, and what is planned and was sent for types that send. Times come with up to two days to spare at each end, because the day they fall on depends on the clock of whoever reads them. Past ${mostItems}, it gives whole days, and says up to which one.`,
        { query: calendarQuery, gives: calendarPage },
      ),
      async c => {
        const { from, to } = readQuery(c, calendarQuery)
        return c.json(await calendarOf(tools, c.get('person'), from, to))
      },
    )
}
