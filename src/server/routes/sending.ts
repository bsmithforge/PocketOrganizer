// Addresses for channels, and for the grid of each entry.

import { Hono } from 'hono'
import { z } from 'zod'
import { mostChannels } from '../../shared/sending.ts'
import { changeRelease, channelsOf, editChannel, gridOf, makeChannel, planTogether } from '../actions/sending.ts'
import { correctSend, markSent, postFor, removeSend, sendsOf } from '../actions/sends.ts'
import type { Tools } from '../tools.ts'
import { about } from './about.ts'
import { channel, grid, listOf, post, release, send } from './answers.ts'
import { readBody } from './input.ts'
import type { SignedIn } from './people.ts'
import { marker, name, translationsOf } from './shapes.ts'

const languages = z
  .array(z.string().max(40))
  .max(50)
  .describe('The codes of the languages it takes. Empty for all of them')
const formatted = z.boolean().describe('Whether it takes formatted text, or only plain text')

const newShape = z.strictObject({
  name,
  translations: translationsOf({ name: 100 }),
  languages: languages.optional(),
  formatted: formatted.default(true),
})
const changeShape = z.strictObject({
  marker,
  name: name.optional(),
  translations: translationsOf({ name: 100 }),
  languages: languages.optional(),
  formatted: formatted.optional(),
  removed: z.boolean().optional().describe('Hides it, with everything kept. False brings it back'),
})

const releaseShape = z.strictObject({
  marker: z.number().int().min(0).describe('From your copy of it, or 0 for a cell that nobody has changed yet'),
  going: z.boolean().optional().describe("False says it isn't going there, and clears its plan"),
  planned: z
    .string()
    .max(40)
    .nullable()
    .optional()
    .describe(
      'A day, such as 2026-12-16, or a moment with its offset, such as 2026-12-16T09:00:00+01:00. Null for none',
    ),
  hold: z.boolean().optional().describe('Stops it from our side, whatever its plan says'),
  text: z
    .string()
    .nullable()
    .optional()
    .describe("Text of its own for this channel, which takes Edit. Null to take the entry's again"),
})

const together = z.strictObject({
  planned: releaseShape.shape.planned.unwrap(),
  cells: z
    .array(
      z.strictObject({
        language: z.string().min(1).max(40),
        channel: z.string().min(1).max(100),
        marker: releaseShape.shape.marker,
      }),
    )
    .min(1)
    .max(mostChannels),
})

export const at = z
  .string()
  .max(40)
  .describe('When it went out, as a moment with its offset, such as 2026-12-16T09:00:00+01:00. Now if left out')
const link = z.string().max(2000).nullable().describe('Where it can be seen, such as the post itself')
export const note = z.string().max(2000)
const sendShape = z.strictObject({
  marker: z.number().int().min(0).describe('Of the cell, from the grid. 0 for one that nobody has changed yet'),
  copied: z
    .string()
    .min(1)
    .max(100)
    .optional()
    .describe('The version from the post you copied. Refuses a different copy'),
  at: at.optional(),
  link: link.optional(),
  note: note.optional(),
  anyway: z.boolean().default(false).describe('Records it even when required fields are empty, which it remembers'),
})
const correctShape = z.strictObject({ marker, at: at.optional(), link: link.optional(), note: note.optional() })

export function sendingRoutes(tools: Tools) {
  return new Hono<SignedIn>()
    .get(
      '/channels',
      about('own', 'The places things are sent, also those that were removed.', { gives: listOf(channel) }),
      async c => c.json({ items: await channelsOf(tools, c.get('person')), next: null }),
    )
    .post('/channels', about('types', 'Adds a channel.', { body: newShape, gives: channel, isNew: true }), async c =>
      c.json(await makeChannel(tools, c.get('person'), await readBody(c, newShape)), 201),
    )
    .patch(
      '/channels/:id',
      about('types', 'Changes a channel, removes it or brings it back. Anything left out stays as it is.', {
        body: changeShape,
        gives: channel,
      }),
      async c => c.json(await editChannel(tools, c.get('person'), c.req.param('id'), await readBody(c, changeShape))),
    )
    .get(
      '/entries/:id/releases',
      about('own', 'Where an entry goes, in each language: the cells of its grid. Only for types with Sending.', {
        gives: grid,
      }),
      async c => c.json(await gridOf(tools, c.get('person'), c.req.param('id'))),
    )
    .patch(
      '/entries/:id/releases',
      about('send', 'Plans the given cells together. All must still be going and have the markers you saw.', {
        body: together,
        gives: grid,
      }),
      async c => c.json(await planTogether(tools, c.get('person'), c.req.param('id'), await readBody(c, together))),
    )
    .patch(
      '/entries/:id/releases/:language/:channel',
      about('send', "Plans one cell of the grid, holds it, or says it isn't going. Anything left out stays as it is.", {
        body: releaseShape,
        gives: release,
      }),
      async c => {
        const { id, language, channel } = c.req.param()
        return c.json(
          await changeRelease(tools, c.get('person'), id, language, channel, await readBody(c, releaseShape)),
        )
      },
    )
    .get(
      '/entries/:id/releases/:language/:channel/sends',
      about('own', 'Each time one cell of the grid went out, the newest first, with exactly what went.', {
        gives: listOf(send),
      }),
      async c => {
        const { id, language, channel } = c.req.param()
        return c.json({ items: await sendsOf(tools, c.get('person'), id, language, channel), next: null })
      },
    )
    .post(
      '/entries/:id/releases/:language/:channel/sends',
      about(
        'send',
        'Records that one cell went out, with a copy of its shared fields, and clears its plan. Refused with what is missing when required fields are empty, unless "anyway" is true.',
        { body: sendShape, gives: send, isNew: true },
      ),
      async c => {
        const { id, language, channel } = c.req.param()
        return c.json(await markSent(tools, c.get('person'), id, language, channel, await readBody(c, sendShape)), 201)
      },
    )
    .get(
      '/entries/:id/releases/:language/:channel/post',
      about('own', "What one cell would send now, to post it by hand: the channel's own text, or the entry's.", {
        gives: post,
      }),
      async c => {
        const { id, language, channel } = c.req.param()
        return c.json(await postFor(tools, c.get('person'), id, language, channel))
      },
    )
    .patch(
      '/sends/:id',
      about('send', 'Corrects when something went out, its link or its note. Anything left out stays as it is.', {
        body: correctShape,
        gives: send,
      }),
      async c => c.json(await correctSend(tools, c.get('person'), c.req.param('id'), await readBody(c, correctShape))),
    )
    .delete(
      '/sends/:id',
      about(
        'send',
        'Takes back a send that was a mistake. If it was the last, the plan it cleared comes back, unless something was planned since. Gives the cell as it is then.',
        { gives: release },
      ),
      async c => c.json(await removeSend(tools, c.get('person'), c.req.param('id'))),
    )
}
