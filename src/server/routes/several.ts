// Addresses that do the same to several entries at once.

import { Hono } from 'hono'
import { z } from 'zod'
import { mostAtOnce } from '../../shared/entries.ts'
import {
  changeSeveral,
  markSeveralSent,
  planSeveral,
  removeSeveralSends,
  restoreSeveral,
  trashSeveral,
} from '../actions/several.ts'
import type { Tools } from '../tools.ts'
import { about } from './about.ts'
import { outcome, sentOutcome } from './answers.ts'
import { language } from './entries.ts'
import { readBody } from './input.ts'
import type { SignedIn } from './people.ts'
import { at, note, planned } from './sending.ts'

const isEachOnce = (ids: string[]) => new Set(ids).size === ids.length
const twice = 'has an entry twice'

const marker = z.string().describe('From your copy of it. It stays as it is if someone changed it since')
const chosen = <S extends z.ZodType>(marker: S) =>
  z
    .array(z.strictObject({ id: z.string().describe('The ID of an entry'), marker }))
    .min(1)
    .max(mostAtOnce)
    .refine(all => isEachOnce(all.map(each => each.id)), twice)
    .describe(`Up to ${mostAtOnce} entries`)
const entries = chosen(marker)
const words = z.array(z.string().max(200)).max(100)
const changeShape = z
  .strictObject({
    entries,
    language,
    values: z
      .record(z.string(), z.unknown())
      .default({})
      .describe('Values by the key of their field, as for one entry. null empties one'),
    add: z
      .record(z.string(), words)
      .default({})
      .describe(
        'What to add to fields that hold a list, by the key of the field: tags, choices, or the IDs of entries',
      ),
    remove: z.record(z.string(), words).default({}).describe('What to take out of fields that hold a list'),
  })
  .refine(
    ({ values, add, remove }) => Object.keys({ ...values, ...add, ...remove }).length > 0,
    'has to change something',
  )
const trashShape = z.strictObject({ entries, language })
// Nobody can change what is in the trash, so there is less to miss.
const restoreShape = z.strictObject({ entries: chosen(marker.optional()), language })
/** The same cell of each entry. */
const sameCell = {
  language: z.string().max(40).describe('The code of the language of the cells'),
  channel: z.string().max(100).describe('The ID of a channel'),
  cells: z
    .array(
      z.strictObject({
        entry: z.string().describe('The ID of an entry'),
        marker: z.number().int().min(0).describe('Of its cell, from its grid. 0 for one that nobody has changed yet'),
      }),
    )
    .min(1)
    .max(mostAtOnce)
    .refine(all => isEachOnce(all.map(each => each.entry)), twice)
    .describe(`Up to ${mostAtOnce} cells, one of each entry`),
}
const planShape = z.strictObject({ ...sameCell, planned })
const sentShape = z.strictObject({
  ...sameCell,
  at: at.optional(),
  note: note.optional(),
  anyway: z.boolean().default(false).describe('Records them even when required fields are empty, which each remembers'),
})
const removeSendsShape = z.strictObject({
  sends: z
    .array(z.string().describe('The ID of a send'))
    .min(1)
    .max(mostAtOnce)
    .refine(isEachOnce, 'has a send twice')
    .describe(`Up to ${mostAtOnce} sends`),
})

export function severalRoutes(tools: Tools) {
  return new Hono<SignedIn>()
    .post(
      '/several/change',
      about(
        'edit',
        'Changes the same fields of several entries, each as if alone, and says which stayed as they were and why.',
        { body: changeShape, gives: outcome },
      ),
      async c => c.json(await changeSeveral(tools, c.get('person'), await readBody(c, changeShape))),
    )
    .post(
      '/several/trash',
      about('edit', 'Puts several entries in the trash, and says which stayed out and why.', {
        body: trashShape,
        gives: outcome,
      }),
      async c => c.json(await trashSeveral(tools, c.get('person'), await readBody(c, trashShape))),
    )
    .post(
      '/several/restore',
      about('edit', 'Takes several entries out of the trash, and says which stayed in and why.', {
        body: restoreShape,
        gives: outcome,
      }),
      async c => c.json(await restoreSeveral(tools, c.get('person'), await readBody(c, restoreShape))),
    )
    .post(
      '/several/plan',
      about(
        'send',
        "Plans the same cell of several entries for one day or moment, keeping each one's text and hold, and says which stayed as they were and why. A cell has to be going, and have the marker you saw.",
        { body: planShape, gives: outcome },
      ),
      async c => c.json(await planSeveral(tools, c.get('person'), await readBody(c, planShape))),
    )
    .post(
      '/several/sent',
      about(
        'send',
        'Records that the same cell of several entries went out, each with its own copy, and says which were not recorded and why.',
        { body: sentShape, gives: sentOutcome },
      ),
      async c => c.json(await markSeveralSent(tools, c.get('person'), await readBody(c, sentShape))),
    )
    .post(
      '/several/unsend',
      about(
        'send',
        'Takes back several sends that were a mistake, each as for one, and says which stayed and why. Each plan that a send cleared comes back, unless something was planned since.',
        { body: removeSendsShape, gives: outcome },
      ),
      async c => c.json(await removeSeveralSends(tools, c.get('person'), await readBody(c, removeSendsShape))),
    )
}
