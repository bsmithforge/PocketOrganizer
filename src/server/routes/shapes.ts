// What several requests have in common.

import { z } from 'zod'
import { levels, permissions, roles } from '../../shared/access.ts'
import { type List, leastPassword } from '../../shared/people.ts'
import { kinds } from '../../shared/types.ts'
import { displays, tests } from '../../shared/views.ts'

export const name = z.string().trim().min(1).max(100, 'can have up to 100 characters')
export const email = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(254)
  .pipe(z.email('must be an email address, such as sam@example.com'))
/** For signing in, where a short password is simply a wrong one. */
export const anyPassword = z.string().min(1).max(200)
export const newPassword = z.string().min(leastPassword).max(200, 'can have up to 200 characters')
export const token = z.string().min(1).max(100).describe('The end of the link, after the #')
const isTimeZone = (value: string) => {
  try {
    return Boolean(new Intl.DateTimeFormat('en', { timeZone: value }))
  } catch {
    return false
  }
}
export const timeZone = z.string().refine(isTimeZone, 'must be a time zone, such as Europe/Paris')

/** What some parts of a thing say in other languages, by the code of each. An empty part takes its translation away. */
export const translationsOf = <Part extends string>(parts: Record<Part, number>) =>
  z
    .record(
      z.string().max(40),
      z.strictObject(
        Object.fromEntries(
          Object.entries<number>(parts).map(([part, most]) => [
            part,
            z
              .string()
              .max(most, `can have up to ${most.toLocaleString('en')} characters`)
              .optional(),
          ]),
        ) as Record<Part, z.ZodOptional<z.ZodString>>,
      ),
    )
    .optional()
    .describe('By the code of a language, such as fr. Languages that are left out stay as they were')

// Names in the reference. See answers.ts.
export const kind = z.enum(kinds).meta({ id: 'Kind' })
export const test = z.enum(tests).meta({ id: 'Test' })

export const access = z
  .strictObject({
    role: z.enum(roles),
    usual: z.enum(levels).describe("For every type that isn't private"),
    permissions: z.array(z.enum(permissions)),
    // Always needed, so that leaving it out can't give someone back what was taken from them.
    types: z.record(z.string(), z.enum(levels)).describe("Types where it isn't the usual one, by ID"),
  })
  .meta({ id: 'Access' })

const field = z
  .string()
  .max(200)
  .describe(
    'What it looks at: a field by its ID or key, "extra:<kind>:<name>" for a field that only some entries have, "log:<field>" for when a running field last got a value, a fact such as "entry:added", "entry:written" for languages, or "channel:<channel ID>:<language code>" for a cell of the grid',
  )
const order = z.strictObject({ field, down: z.boolean().optional() })
/** How a list is filtered, sorted and grouped. Whether that fits the type is checked later. */
export const shape = z
  .strictObject({
    match: z.enum(['all', 'any']).default('all'),
    conditions: z
      .array(
        z.strictObject({
          field,
          is: test,
          value: z
            .unknown()
            .optional()
            .describe(
              'For a cell: what it says, such as ["due", "planned"], or a day it is planned on, or a number of days',
            ),
        }),
      )
      .default([]),
    sort: z.array(order).default([]),
    group: order.nullable().default(null),
    columns: z.array(z.string().max(200)).nullable().default(null).describe('Null for those of the type'),
    display: z.enum(displays).optional().describe('A table when left out'),
    lanes: z
      .string()
      .max(200)
      .optional()
      .describe(
        "The single choice field whose options are the lanes of a board, by its ID or key. A board without one takes the type's, or else the field that shows as steps, or else the first single choice",
      ),
  })
  .meta({ id: 'ShapeInput' })

export const marker = z.number().int().describe('From your copy of it. Refused if someone changed it since')
export const once = z
  .uuid()
  .optional()
  .describe('Made up by you. Sending the same one again adds nothing, and one sent with something else is refused')

export const limit = z.coerce.number().int().min(1).max(100).default(50).describe('The most to give at once')
/** Lists come 50 at a time. */
export const listQuery = z.strictObject({
  after: z.string().max(100).default('').describe('The "next" of the page before'),
  limit,
})
type Page<Item> = (after: string, limit: number) => Promise<Item[]>

export async function list<Item extends { id: string }>(
  { after, limit }: z.output<typeof listQuery>,
  read: Page<Item>,
): Promise<List<Item>> {
  // One more than asked for shows whether there is a next page.
  const found = await read(after, limit + 1)
  const items = found.slice(0, limit)
  return { items, next: found.length > limit ? items.at(-1)!.id : null }
}
