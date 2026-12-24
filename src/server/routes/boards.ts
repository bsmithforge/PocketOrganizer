// Addresses for boards. Moving a card changes its entry the usual way, and a board is kept as a view.

import { Hono } from 'hono'
import { z } from 'zod'
import { most } from '../../shared/types.ts'
import { boardOf, makeBoard, takeBackBoard } from '../actions/boards.ts'
import type { Tools } from '../tools.ts'
import { about } from './about.ts'
import { board, madeBoard } from './answers.ts'
import { language, shapeQuery, text } from './entries.ts'
import { readBody, readQuery } from './input.ts'
import type { SignedIn } from './people.ts'
import { name, shape } from './shapes.ts'

const boardQuery = z.strictObject({
  type: z.string().describe('The ID of a type'),
  language,
  text,
  shape: shapeQuery.describe('A Shape, as JSON. Its "lanes" says which field the lanes are'),
  lane: z
    .string()
    .max(100)
    .optional()
    .describe('Only this lane, after "after": the ID of an option, or "none" for the entries without one'),
  after: z.string().max(4000).default('').describe('The "next" of a lane'),
  limit: z.coerce.number().int().min(1).max(100).default(20).describe('The most to give of each lane'),
})
const newShape = z.strictObject({
  name: name.describe('Of the new field'),
  lanes: z
    .array(z.string().trim().min(1).max(most.name))
    .min(2, 'A board needs at least two lanes')
    .max(most.options)
    .describe('What the options of the new field are called, in order'),
  view: name.describe('Of the view the board is saved as'),
  shape: shape.prefault({}).describe('What else the view shows, such as its filters'),
})

export function boardRoutes(tools: Tools) {
  return new Hono<SignedIn>()
    .get(
      '/board',
      about('own', 'Entries of one type in the lanes of a board: the first of each lane, and how many it holds.', {
        query: boardQuery,
        gives: board,
      }),
      async c => c.json(await boardOf(tools, c.get('person'), readQuery(c, boardQuery))),
    )
    .post(
      '/types/:id/boards',
      about(
        'types',
        'Adds a single choice field to a type, whose options are the lanes of a board, and saves the board as a view for you alone.',
        { body: newShape, gives: madeBoard, isNew: true },
      ),
      async c => c.json(await makeBoard(tools, c.get('person'), c.req.param('id'), await readBody(c, newShape)), 201),
    )
    .delete(
      '/types/:id/boards/:view',
      about(
        'types',
        'Takes back a board you made with its own field within the last hour: the view goes, and the field too, unless an entry has a value in it by now. Then the field is only removed from entries, with its values kept.',
      ),
      async c => {
        const { id, view } = c.req.param()
        await takeBackBoard(tools, c.get('person'), id, view)
        return c.body(null, 204)
      },
    )
}
