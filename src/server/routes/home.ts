// Addresses for the home screen.

import { Hono } from 'hono'
import { z } from 'zod'
import { mostWidgets } from '../../shared/home.ts'
import { arrangeHome, homeOf, lately, startAgain } from '../actions/home.ts'
import type { Tools } from '../tools.ts'
import { about } from './about.ts'
import { home, listOf, recentChange } from './answers.ts'
import { readBody, readQuery } from './input.ts'
import type { SignedIn } from './people.ts'

const id = z.string().min(1).max(100)
const shared = { id, wide: z.boolean().optional() }
const widget = z.discriminatedUnion('kind', [
  z.strictObject({ ...shared, kind: z.literal('list'), type: id, view: id.optional() }),
  z
    .strictObject({ ...shared, kind: z.literal('board'), type: id, view: id })
    .describe('A board, small. Its view says which, and it opens to its full size'),
  z.strictObject({ ...shared, kind: z.literal('recent') }),
  z.strictObject({ ...shared, kind: z.literal('calendar') }),
  z.strictObject({ ...shared, kind: z.literal('to_send') }),
])
const homeShape = z.strictObject({
  widgets: z.array(widget).max(mostWidgets, `can have up to ${mostWidgets} widgets`),
})
const recentQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(50).default(8).describe('The most to give'),
})

export function homeRoutes(tools: Tools) {
  return new Hono<SignedIn>()
    .get('/home', about('own', 'What you have on your home screen.', { gives: home }), async c =>
      c.json(await homeOf(tools, c.get('person'))),
    )
    .put('/home', about('own', 'Arranges your home screen.', { body: homeShape, gives: home }), async c =>
      c.json(await arrangeHome(tools, c.get('person'), (await readBody(c, homeShape)).widgets)),
    )
    .delete('/home', about('own', 'Goes back to what everyone starts with.'), async c => {
      await startAgain(tools, c.get('person'))
      return c.body(null, 204)
    })
    .get(
      '/recent',
      about('own', 'The entries that changed last, each once.', { query: recentQuery, gives: listOf(recentChange) }),
      async c => c.json({ items: await lately(tools, c.get('person'), readQuery(c, recentQuery).limit), next: null }),
    )
}
