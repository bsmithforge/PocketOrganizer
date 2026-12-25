// Addresses for the log of an entry.

import { Hono } from 'hono'
import { z } from 'zod'
import { mostInLog } from '../../shared/log.ts'
import { storyFilters } from '../../shared/story.ts'
import { addToLog, correctItem, deleteItemForGood, logOf, removeItem } from '../actions/log.ts'
import { storyOf } from '../actions/story.ts'
import type { Tools } from '../tools.ts'
import { about } from './about.ts'
import { log, logItem, story } from './answers.ts'
import { language } from './entries.ts'
import { readBody, readQuery } from './input.ts'
import type { SignedIn } from './people.ts'
import { limit, marker, once, translationsOf } from './shapes.ts'

const logQuery = z.strictObject({
  field: z.string().optional().describe('The key or the ID of one field'),
  notes: z.stringbool().default(false).describe('"true" for only the notes'),
  after: z.string().max(200).default('').describe('The "next" of the page before'),
  limit,
})
const storyQuery = z.strictObject({
  field: logQuery.shape.field,
  kind: z
    .enum(storyFilters)
    .optional()
    .describe('Only this kind of event. "went" is sends and plans, and "changes" is edits and stages'),
  language,
  after: logQuery.shape.after,
  limit,
})
const said = {
  at: z.string().max(40).optional().describe('When it was so: a moment, or a day such as 2026-12-15. Now if left out'),
  value: z.unknown().optional().describe('For a running field'),
  text: z
    .string()
    .max(mostInLog.text, 'can have up to 10,000 characters')
    .optional()
    .describe(
      "A note as Markdown, or a remark beside a value. It gets back the links you weren't shown, around their words",
    ),
  translations: translationsOf({ text: mostInLog.text }),
  links: z
    .array(z.string())
    .optional()
    .describe("The IDs of entries that a note links to. It keeps those that you can't see"),
}
const addShape = z.strictObject({
  field: z.string().optional().describe('The key or the ID of a running field. Left out for a note'),
  ...said,
  once,
})
const correctShape = z.strictObject({ marker, ...said })

export function logRoutes(tools: Tools) {
  return new Hono<SignedIn>()
    .get(
      '/entries/:id/story',
      about(
        'own',
        'Its notes, readings, when it was added, edits, stage changes, sends and current plans, newest first. In another language, its edits are those of that language and of what every language shares.',
        {
          query: storyQuery,
          gives: story,
        },
      ),
      async c => c.json(await storyOf(tools, c.get('person'), c.req.param('id'), readQuery(c, storyQuery))),
    )
    .get(
      '/entries/:id/log',
      about('own', 'Its notes and the values of its running fields, the newest first.', {
        query: logQuery,
        gives: log,
      }),
      async c => c.json(await logOf(tools, c.get('person'), c.req.param('id'), readQuery(c, logQuery))),
    )
    .post(
      '/entries/:id/log',
      about('edit', `Adds a note, or a value to a running field. Sending the same "once" again doesn't add another.`, {
        body: addShape,
        gives: logItem,
        isNew: true,
      }),
      async c => c.json(await addToLog(tools, c.get('person'), c.req.param('id'), await readBody(c, addShape)), 201),
    )
    .patch(
      '/entries/:id/log/:item',
      about('edit', 'Corrects something in the log. What it said before is kept.', {
        body: correctShape,
        gives: logItem,
      }),
      async c => {
        const { id, item } = c.req.param()
        return c.json(await correctItem(tools, c.get('person'), id, item, await readBody(c, correctShape)))
      },
    )
    .delete(
      '/entries/:id/log/:item',
      about('edit', 'Takes something out of the log. It can be put back.', { gives: logItem }),
      async c => {
        const { id, item } = c.req.param()
        return c.json(await removeItem(tools, c.get('person'), id, item, true))
      },
    )
    .post('/entries/:id/log/:item/restore', about('edit', 'Puts it back.', { gives: logItem }), async c => {
      const { id, item } = c.req.param()
      return c.json(await removeItem(tools, c.get('person'), id, item, false))
    })
    .post(
      '/entries/:id/log/:item/delete-for-good',
      about('purge', 'Deletes something from the log for good.'),
      async c => {
        const { id, item } = c.req.param()
        await deleteItemForGood(tools, c.get('person'), id, item)
        return c.body(null, 204)
      },
    )
}
