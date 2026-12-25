// Addresses for saved views.

import { Hono } from 'hono'
import { z } from 'zod'
import { editView, makeView, removeView, viewsOf } from '../actions/views.ts'
import type { Tools } from '../tools.ts'
import { about } from './about.ts'
import { listOf, view } from './answers.ts'
import { readBody, readQuery } from './input.ts'
import type { SignedIn } from './people.ts'
import { marker, name, shape } from './shapes.ts'

const newShape = z.strictObject({
  type: z.string().describe('The ID of a type'),
  name,
  shared: z.boolean().default(false).describe('With everyone who can see the type'),
  shape: shape.prefault({}),
})
const changeShape = z.strictObject({
  marker,
  name: name.optional(),
  shared: z.boolean().optional(),
  shape: shape.optional(),
})

const viewsQuery = z.strictObject({ type: z.string().optional().describe('The ID of a type') })

export function viewRoutes(tools: Tools) {
  return new Hono<SignedIn>()
    .get(
      '/views',
      about('own', 'Your own views and those that others shared. Of every type, or of one.', {
        query: viewsQuery,
        gives: listOf(view),
      }),
      async c => {
        const { type } = readQuery(c, viewsQuery)
        return c.json({ items: await viewsOf(tools, c.get('person'), type), next: null })
      },
    )
    .post(
      '/views',
      about('own', 'Saves a view. Sharing it is for those who may change entries of that type.', {
        body: newShape,
        gives: view,
        isNew: true,
      }),
      async c => c.json(await makeView(tools, c.get('person'), await readBody(c, newShape)), 201),
    )
    .patch('/views/:id', about('mine', 'Changes a view.', { body: changeShape, gives: view }), async c =>
      c.json(await editView(tools, c.get('person'), c.req.param('id'), await readBody(c, changeShape))),
    )
    .delete('/views/:id', about('mine', 'Deletes a view.'), async c => {
      await removeView(tools, c.get('person'), c.req.param('id'))
      return c.body(null, 204)
    })
}
