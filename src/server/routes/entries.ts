// Addresses for entries.

import { Hono } from 'hono'
import { z } from 'zod'
import { most } from '../../shared/types.ts'
import { emptyShape, mostOf } from '../../shared/views.ts'
import { duplicate, editEntry, linkedFrom, makeEntry, oneEntry, putEntry } from '../actions/entries.ts'
import { entriesOf, extraParts, valuesOf } from '../actions/find.ts'
import { historyOf, oneVersion, restoreVersion } from '../actions/history.ts'
import { leave, stayIn } from '../actions/openings.ts'
import { searchEntries } from '../actions/search.ts'
import { deleteForGood, restore, trash } from '../actions/trash.ts'
import type { Tools } from '../tools.ts'
import { about } from './about.ts'
import {
  entry,
  entryList,
  extraPart,
  history,
  linkBack,
  listOf,
  opening,
  searchResult,
  usedValue,
  version,
} from './answers.ts'
import { readBody, readQuery } from './input.ts'
import type { SignedIn } from './people.ts'
import { kind, limit, list, listQuery, name, once, shape } from './shapes.ts'

const key = z.string().trim().max(60).optional().describe('Its short name. Made from the title if left out')
const extra = z
  .strictObject({
    // The interface chooses the ID of a new one, so that it can go on changing it at once.
    id: z.uuid().optional().describe('Of the one to change, or made up by you for a new one'),
    name: name.optional(),
    kind: kind.optional(),
    unit: z.string().trim().max(most.unit).optional(),
    running: z.boolean().optional(),
    value: z.unknown().optional(),
    remove: z.boolean().optional().describe('Takes the field away'),
  })
  .meta({ id: 'ExtraFieldInput' })
const values = z
  .record(z.string(), z.unknown())
  .default({})
  .describe(
    "Values by the key of their field. A link keeps what it points at that you can't see, and a text gets back the links you weren't shown, around their words",
  )
const extras = z.array(extra).default([]).describe('Fields that only this one has')
const entryMarker = z
  .string()
  .describe('From your copy of it, in the language you read it in. Refused if someone changed it since')
const newShape = z.strictObject({
  type: z.string().describe('The ID of a type'),
  key,
  values,
  extra: extras,
  once,
})
/** Where an entry goes among the others of its type on their boards. */
const placeShape = z.strictObject({
  after: z
    .string()
    .max(100)
    .nullable()
    .describe('The ID of another entry of its type, which it comes right after, or null to come first of all'),
})
const changeShape = z.strictObject({
  marker: entryMarker,
  key,
  values,
  extra: extras,
  place: placeShape
    .optional()
    .describe('Where it goes on the boards of its type, such as when it moves to another lane. It makes no version'),
  asides: z
    .array(z.strictObject({ id: z.uuid(), values, extra: extras }))
    .max(100)
    .optional()
    .describe('What someone gave up for what somebody else wrote. It only goes into the history'),
})

/** Says where a page of a shaped list goes on, so it has to hold a value for everything it is sorted by. */
const after = z.string().max(4000).default('').describe('The "next" of the page before')
export const text = z.string().trim().max(mostOf.words).default('').describe('Words to look for')
export const language = z
  .string()
  .max(40)
  .optional()
  .describe('The code of a language, such as "fr". The one the type is first written in if left out')
/** A shape in the address, as JSON. */
export const shapeQuery = z
  .string()
  .max(mostOf.shape * 2)
  .transform((text, context) => {
    try {
      return JSON.parse(text)
    } catch {
      context.addIssue({ code: 'custom', message: 'must be JSON' })
      return z.NEVER
    }
  })
  .pipe(shape)
  .default(emptyShape)
  .describe('A Shape, as JSON')
const entriesQuery = z.strictObject({
  type: z.string().describe('The ID of a type'),
  language,
  trashed: z.stringbool().default(false).describe('"true" for what is in the trash'),
  text,
  shape: shapeQuery,
  after,
  limit,
})
const searchQuery = z.strictObject({
  text,
  types: z
    .string()
    .transform(each => each.split(','))
    .optional()
    .describe('The IDs of types, with commas between them. All of them if left out'),
  title: z.stringbool().default(false).describe('"true" only looks at what entries are called'),
  compact: z
    .stringbool()
    .default(false)
    .describe('Only the summary and first picture on each card. Ignored for titles alone'),
  after,
  limit,
})

const valuesQuery = z.strictObject({
  field: z.string().describe('A field with tags, or "entry:added_by" or "entry:changed_by"'),
  text,
  language,
})
const restoreShape = z.strictObject({ marker: entryMarker })
const duplicateShape = z.strictObject({ once })
const languageQuery = z.strictObject({ language })

export function entryRoutes(tools: Tools) {
  return new Hono<SignedIn>()
    .get(
      '/search',
      about('own', 'Entries with these words in them, the best first.', {
        query: searchQuery,
        gives: listOf(searchResult),
      }),
      async c => {
        const { types, ...query } = readQuery(c, searchQuery)
        return c.json(await searchEntries(tools, c.get('person'), { ...query, types }))
      },
    )
    .get(
      '/entries',
      about('own', 'Entries of one type, filtered, sorted and grouped by a shape.', {
        query: entriesQuery,
        gives: entryList,
      }),
      async c => c.json(await entriesOf(tools, c.get('person'), readQuery(c, entriesQuery))),
    )
    .get(
      '/types/:id/extra-fields',
      about('own', 'Fields that single entries have for themselves, by which a list can be shaped too.', {
        gives: listOf(extraPart),
      }),
      async c => c.json({ items: await extraParts(tools, c.get('person'), c.req.param('id')), next: null }),
    )
    .get(
      '/types/:id/values',
      about('own', 'The tags or people to choose from in a condition.', {
        query: valuesQuery,
        gives: listOf(usedValue),
      }),
      async c => {
        const query = readQuery(c, valuesQuery)
        return c.json({ items: await valuesOf(tools, c.get('person'), c.req.param('id'), query), next: null })
      },
    )
    .post(
      '/entries',
      about('edit', `Adds an entry. Sending the same "once" again doesn't add another.`, {
        body: newShape,
        gives: entry,
        isNew: true,
      }),
      async c => c.json(await makeEntry(tools, c.get('person'), await readBody(c, newShape)), 201),
    )
    .get('/entries/:id', about('own', 'One entry, in one language.', { query: languageQuery, gives: entry }), async c =>
      c.json(await oneEntry(tools, c.get('person'), c.req.param('id'), readQuery(c, languageQuery).language)),
    )
    .patch(
      '/entries/:id',
      about('edit', 'Changes an entry in one language. Only send the values that change, and null to empty one.', {
        query: languageQuery,
        body: changeShape,
        gives: entry,
      }),
      async c => {
        const { language } = readQuery(c, languageQuery)
        const body = await readBody(c, changeShape)
        return c.json(await editEntry(tools, c.get('person'), c.req.param('id'), { ...body, language }))
      },
    )
    .post(
      '/entries/:id/duplicate',
      about(
        'edit',
        `Adds a copy of an entry, in every language, with its links and files. Its log, history and sends stay with the original. Sending the same "once" again doesn't add another.`,
        { body: duplicateShape, gives: entry, isNew: true },
      ),
      async c =>
        c.json(await duplicate(tools, c.get('person'), c.req.param('id'), await readBody(c, duplicateShape)), 201),
    )
    .put(
      '/entries/:id/place',
      about(
        'edit',
        'Puts an entry somewhere else on the boards of its type, among its other entries. It arranges them rather than changing it, so it makes no version, and the last place it was put in is where it stays.',
        { body: placeShape },
      ),
      async c => {
        await putEntry(tools, c.get('person'), c.req.param('id'), await readBody(c, placeShape))
        return c.body(null, 204)
      },
    )
    .delete('/entries/:id', about('edit', 'Puts an entry in the trash, where it stays for 30 days.'), async c => {
      await trash(tools, c.get('person'), c.req.param('id'))
      return c.body(null, 204)
    })
    .post('/entries/:id/restore', about('edit', 'Takes an entry out of the trash.'), async c => {
      await restore(tools, c.get('person'), c.req.param('id'))
      return c.body(null, 204)
    })
    .post(
      '/entries/:id/delete-for-good',
      about('purge', 'Deletes an entry from the trash, with everything that belongs to it.'),
      async c => {
        await deleteForGood(tools, c.get('person'), c.req.param('id'))
        return c.body(null, 204)
      },
    )
    .post(
      '/entries/:id/open',
      about('own', 'Says that you have an entry open, and gives who else does. Ask again every 20 seconds.', {
        query: languageQuery,
        gives: opening,
      }),
      async c => c.json(await stayIn(tools, c.get('person'), c.req.param('id'), readQuery(c, languageQuery).language)),
    )
    .delete('/entries/:id/open', about('own', "Says that you don't have it open any more."), c => {
      leave(tools, c.get('person'), c.req.param('id'))
      return c.body(null, 204)
    })
    .get(
      '/entries/:id/history',
      about('own', 'Its earlier versions in one language, the newest first.', { query: languageQuery, gives: history }),
      async c =>
        c.json(await historyOf(tools, c.get('person'), c.req.param('id'), readQuery(c, languageQuery).language)),
    )
    .get(
      '/entries/:id/history/:version',
      about('own', 'One version, with what it said before.', { query: languageQuery, gives: version }),
      async c => {
        const { id, version } = c.req.param()
        return c.json(await oneVersion(tools, c.get('person'), id, version, readQuery(c, languageQuery).language))
      },
    )
    .post(
      '/entries/:id/history/:version/restore',
      about('edit', 'Goes back to a version. What it says now becomes a version as well.', {
        query: languageQuery,
        body: restoreShape,
        gives: entry,
      }),
      async c => {
        const { id, version } = c.req.param()
        const { marker } = await readBody(c, restoreShape)
        const { language } = readQuery(c, languageQuery)
        return c.json(await restoreVersion(tools, c.get('person'), id, version, marker, language))
      },
    )
    .get(
      '/entries/:id/linked-from',
      about('own', 'The entries that link to this one.', { query: listQuery, gives: listOf(linkBack) }),
      async c => {
        const read = (after: string, limit: number) =>
          linkedFrom(tools, c.get('person'), c.req.param('id'), { after, limit })
        return c.json(await list(readQuery(c, listQuery), read))
      },
    )
}
