// Addresses for bringing in a zip of files: sending it, looking at what it would do, and bringing it in.

import { Hono } from 'hono'
import { z } from 'zod'
import { importPasts } from '../../shared/imports.ts'
import { cancelImport, importCards as cardsOf, previewImport, sendImport } from '../actions/import.ts'
import { bringIn } from '../actions/import-bring.ts'
import { undoImport } from '../actions/import-undo.ts'
import type { Tools } from '../tools.ts'
import { about } from './about.ts'
import { importCards, importDone, importPreview } from './answers.ts'
import { readBody, readQuery } from './input.ts'
import type { SignedIn } from './people.ts'
import { kind } from './shapes.ts'

const cardsQuery = z.strictObject({
  after: z.coerce.number().int().min(0).max(1_000_000).default(0).describe('From "next" of the page before'),
})
const sendQuery = z.strictObject({
  into: z
    .string()
    .max(100)
    .optional()
    .describe('The ID of the type a folder or files were dropped on, which they come into'),
})
const path = z.string().max(2000)
const words = z.string().max(100)
const choices = {
  keep: z
    .record(path, z.record(z.string().max(200), z.enum(['file', 'here'])))
    .optional()
    .describe(
      'For each clash, by the path of the file it is in and then its part: keep what the file says, or what is here. The path is the "file" of the change, or else the "path" of the card',
    ),
  unknown: z
    .record(z.string().max(100), z.record(z.string().max(200), z.enum(['type', 'keep', 'leave'])))
    .optional()
    .describe(
      "For each name a type doesn't have, by the type's key in the zip and then the name: add it to the type, keep it on each entry, or leave it out",
    ),
  trash: z.array(path).max(50_000).optional().describe('The paths of missing entries to put in the trash'),
  shape: z
    .record(
      z.string().max(100),
      z.strictObject({
        name: words.optional(),
        plural: words.optional(),
        private: z.boolean().optional(),
        fields: z
          .record(
            z.string().max(200),
            z.strictObject({ name: words.optional(), kind: kind.optional(), leave: z.boolean().optional() }),
          )
          .optional()
          .describe('For each field, by its key in "suggested": another name or kind, or leaving it out'),
        title: z
          .enum(['heading', 'file'])
          .optional()
          .describe("Where each entry's name comes from when the top doesn't say it"),
        leave: z.array(path).max(1000).optional().describe('The folders inside it whose files stay out'),
      }),
    )
    .optional()
    .describe("For a folder brought as it is, by its type's key: changes to the type suggested for it"),
  languages: z
    .boolean()
    .optional()
    .describe(
      "Whether to add the languages a folder's files are in that the place doesn't have. Otherwise they stay out",
    ),
  past: z
    .record(z.string().max(100), z.record(z.string().max(100), z.enum(importPasts)))
    .optional()
    .describe(
      'For each type that asks, by its key and then the ID of a channel: where its new entries were sent before. Not planned by default',
    ),
}
const choicesShape = z.strictObject(choices)
const bringShape = z.strictObject({
  marker: z.string().max(100).describe('From the preview. Refused if anything changed since'),
  ...choices,
})

export function importRoutes(tools: Tools) {
  return new Hono<SignedIn>()
    .post(
      '/imports',
      about(
        'bring',
        'Sends a zip to bring in, if you may change entries of any type, or change types, and gives what bringing it in would do. With "into", what it holds comes into that type, which you have to be able to change. Nothing is saved. It is kept for an hour, only for you.',
        { query: sendQuery, takesFile: 'a zip of up to MAX_IMPORT_MB', gives: importPreview, isNew: true },
      ),
      async c => {
        const { into } = readQuery(c, sendQuery)
        return c.json(await sendImport(tools, c.get('person'), c.req.raw.body ?? emptyBody(), into), 201)
      },
    )
    .get(
      '/imports/:id/cards',
      about(
        'bring',
        'The cards of the last preview of a zip you sent, 50 at a time, with each entry here as it is now.',
        {
          query: cardsQuery,
          gives: importCards,
        },
      ),
      async c => c.json(await cardsOf(tools, c.get('person'), c.req.param('id'), readQuery(c, cardsQuery).after)),
    )
    .post(
      '/imports/:id/choices',
      about(
        'bring',
        'What bringing in a zip you sent would do, worked out again, with the choices made so far checked. Nothing is saved.',
        { body: choicesShape, gives: importPreview },
      ),
      async c => {
        const given = await readBody(c, choicesShape)
        return c.json(await previewImport(tools, c.get('person'), c.req.param('id'), given))
      },
    )
    .post(
      '/imports/:id',
      about(
        'bring',
        'Brings in a zip you sent, as you chose, all of it or none of it, the same way as changes made here. For 10 minutes, you can take it all back.',
        { body: bringShape, gives: importDone },
      ),
      async c => c.json(await bringIn(tools, c.get('person'), c.req.param('id'), await readBody(c, bringShape))),
    )
    .post(
      '/imports/:id/undo',
      about(
        'bring',
        'Takes back a zip you brought in, all of it, if nothing it touched changed since. Only for 10 minutes.',
      ),
      async c => {
        await undoImport(tools, c.get('person'), c.req.param('id'))
        return c.body(null, 204)
      },
    )
    .delete('/imports/:id', about('bring', 'Lets go of a zip you sent, without bringing it in.'), async c => {
      await cancelImport(tools, c.get('person'), c.req.param('id'))
      return c.body(null, 204)
    })
}

const emptyBody = () => new ReadableStream<Uint8Array>({ start: each => each.close() })
