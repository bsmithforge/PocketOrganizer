// The address for taking a list, or everything, out as a zip of Markdown files.

import { Hono } from 'hono'
import { z } from 'zod'
import { exportOf } from '../actions/export.ts'
import type { Tools } from '../tools.ts'
import { about } from './about.ts'
import { language, shapeQuery, text } from './entries.ts'
import { disposition } from './files.ts'
import { readQuery } from './input.ts'
import type { SignedIn } from './people.ts'
import { notFromElsewhere } from './visitor.ts'

const exportQuery = z.strictObject({
  type: z.string().optional().describe('The ID of a type, for one list of it. Without it, everything you can see'),
  language,
  text,
  shape: shapeQuery,
})

export function exportRoutes(tools: Tools) {
  return new Hono<SignedIn>().get(
    '/export',
    about(
      'own',
      'A list as you see it, or everything you can see, as a zip of Markdown files: the place’s settings, each type, each entry in every language you can read, and the files they use. A copy of each is kept for a while, so that changes made here since are known when it comes back.',
      { query: exportQuery, givesFile: 'a zip' },
    ),
    notFromElsewhere,
    async c => {
      const { type, language: asked, text: words, shape } = readQuery(c, exportQuery)
      const { name, zip } = await exportOf(tools, c.get('person'), {
        type,
        language: asked,
        text: words,
        ...(type ? { shape } : {}),
      })
      c.header('Content-Type', 'application/zip')
      c.header('Content-Disposition', disposition('attachment', name))
      // A HEAD asks only whether it would be given, as the screens do first, so nothing is made for one.
      return c.req.method === 'HEAD' ? c.body(null) : c.body(streamOf(zip))
    },
  )
}

/** Sends each part as it is made, and only makes the next when the last one has gone. */
function streamOf(parts: AsyncGenerator<Uint8Array>) {
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await parts.next()
      if (done) controller.close()
      else controller.enqueue(value)
    },
    async cancel() {
      await parts.return(undefined)
    },
  })
}
