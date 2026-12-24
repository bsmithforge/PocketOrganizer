// Addresses for an entry as a Markdown file: taking it out, and bringing it back.

import { Hono } from 'hono'
import { z } from 'zod'
import { downloadEntry, previewFile, saveFile } from '../actions/as-file.ts'
import type { Tools } from '../tools.ts'
import { about } from './about.ts'
import { entry, filePreview } from './answers.ts'
import { language } from './entries.ts'
import { disposition } from './files.ts'
import { readBody, readQuery } from './input.ts'
import type { SignedIn } from './people.ts'

const languageQuery = z.strictObject({ language })
// The limit on a request already keeps it under 1 MB, and the file is checked again when it is read.
const file = z.string().describe('What the file says, as it is')
const previewShape = z.strictObject({ file })
const saveShape = z.strictObject({
  file,
  marker: z.string().describe('From the preview of this same file. Refused if the entry changed since'),
  keep: z
    .record(z.string(), z.enum(['file', 'here']))
    .optional()
    .describe('For each clash, by its part: keep what the file says, or what is here. Every clash needs one'),
  unknown: z
    .record(z.string(), z.enum(['keep', 'leave']))
    .optional()
    .describe("For each name the type doesn't know: keep it as a field of this entry's own, or leave it out"),
})

export function fileOfEntryRoutes(tools: Tools) {
  return new Hono<SignedIn>()
    .get(
      '/entries/:id/file',
      about(
        'own',
        'An entry as a Markdown file, in one language, as you can see it. A copy is kept for a while, so that changes made here since are known when it comes back.',
        { query: languageQuery, givesFile: 'the Markdown file' },
      ),
      async c => {
        const asked = readQuery(c, languageQuery).language
        const { name, file } = await downloadEntry(tools, c.get('person'), c.req.param('id'), asked)
        c.header('Content-Type', 'text/markdown; charset=utf-8')
        c.header('Content-Disposition', disposition('attachment', name))
        return c.body(file)
      },
    )
    .post(
      '/entries/:id/file/preview',
      about(
        'edit',
        'What a Markdown file of this entry would change, or the mistakes that keep it out. Nothing is saved.',
        { body: previewShape, gives: filePreview },
      ),
      async c => {
        const { file } = await readBody(c, previewShape)
        return c.json(await previewFile(tools, c.get('person'), c.req.param('id'), file))
      },
    )
    .post(
      '/entries/:id/file',
      about(
        'edit',
        'Saves what a Markdown file of this entry changes, all of it or none of it, the same way as changes made here.',
        { body: saveShape, gives: entry },
      ),
      async c => {
        const { file, ...choices } = await readBody(c, saveShape)
        return c.json(await saveFile(tools, c.get('person'), c.req.param('id'), file, choices))
      },
    )
}
