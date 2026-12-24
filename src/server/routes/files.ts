// Addresses for files.

import type { Context, MiddlewareHandler } from 'hono'
import { Hono } from 'hono'
import { z } from 'zod'
import { mostOfFile } from '../../shared/files.ts'
import { deleteFile, editFile, type Opened, oneFile, openFile, upload } from '../actions/files.ts'
import type { Tools } from '../tools.ts'
import { about } from './about.ts'
import { fileDetails, fileInfo } from './answers.ts'
import { readBody, readQuery } from './input.ts'
import type { SignedIn } from './people.ts'
import { translationsOf } from './shapes.ts'

const uploadQuery = z.strictObject({
  name: z.string().min(1).max(1000).describe('What to call it, such as "photo.jpg"'),
})
const contentQuery = z.strictObject({
  download: z.string().optional().describe('Anything here saves it instead of showing it'),
})
const changeShape = z.strictObject({
  name: z.string().trim().min(1).max(mostOfFile.name, 'can have up to 200 characters').optional(),
  description: z.string().trim().max(mostOfFile.description, 'can have up to 2,000 characters').optional(),
  translations: translationsOf({ name: mostOfFile.name, description: mostOfFile.description }),
})

/** Nothing inside a file can run or load anything, even when someone opens it by itself. */
export const lockFiles: MiddlewareHandler = async (c, next) => {
  await next()
  c.header(
    'Content-Security-Policy',
    "default-src 'none'; img-src 'self'; media-src 'self'; object-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'",
  )
}

export function fileRoutes(tools: Tools) {
  return new Hono<SignedIn>()
    .post(
      '/files',
      about(
        'edit',
        'Uploads a file, if you may change entries of any type. Until one uses it, only you can open it, and it is deleted after 30 days.',
        {
          query: uploadQuery,
          takesFile: 'the file itself',
          gives: fileInfo,
          isNew: true,
        },
      ),
      async c => {
        const { name } = readQuery(c, uploadQuery)
        const size = Number(c.req.header('content-length') ?? Number.NaN)
        const given = { name, size: Number.isNaN(size) ? undefined : size, content: c.req.raw.body }
        return c.json(await upload(tools, c.get('person'), given), 201)
      },
    )
    .get(
      '/files/:id',
      about('own', 'What is known about a file, and where it is used.', { gives: fileDetails }),
      async c => c.json(await oneFile(tools, c.get('person'), c.req.param('id'))),
    )
    .patch(
      '/files/:id',
      about('edit', 'Changes what a file is called, or the words that describe it.', {
        body: changeShape,
        gives: fileDetails,
      }),
      async c => c.json(await editFile(tools, c.get('person'), c.req.param('id'), await readBody(c, changeShape))),
    )
    .post('/files/:id/delete-for-good', about('purge', 'Deletes a file everywhere it is used.'), async c => {
      await deleteFile(tools, c.get('person'), c.req.param('id'))
      return c.body(null, 204)
    })
    .get(
      '/files/:id/content',
      about('own', 'The file itself. Parts of it can be asked for with "Range".', {
        query: contentQuery,
        givesFile: 'the file',
      }),
      c => sendFile(tools, c),
    )
}

async function sendFile(tools: Tools, c: Context<SignedIn>) {
  const { download } = readQuery(c, contentQuery)
  const file = await openFile(tools, c.get('person'), c.req.param('id')!)
  // Asks each time whether this person may still open it, but only sends what the browser doesn't have.
  return sendContent(c, file, 'private, no-cache', download !== undefined)
}

export async function sendContent(c: Context, file: Opened, cache: string, isDownload = false) {
  const mark = `"${file.hash}"`
  c.header('Cache-Control', cache)
  c.header('ETag', mark)
  c.header('Accept-Ranges', 'bytes')
  if (c.req.header('if-none-match')?.includes(mark)) return c.body(null, 304)

  const isShown = file.canShow && !isDownload
  // Anything else is never called by its own type, so that no browser tries to open it.
  c.header('Content-Type', file.canShow ? file.type : 'application/octet-stream')
  c.header('Content-Disposition', disposition(isShown ? 'inline' : 'attachment', file.name))

  const changed = c.req.header('if-range') && c.req.header('if-range') !== mark
  const part = changed ? undefined : partOf(c.req.header('range'), file.size)
  if (part === 'outside') {
    c.header('Content-Range', `bytes */${file.size}`)
    return c.body(null, 416)
  }
  const { from, to } = part ?? { from: 0, to: file.size - 1 }
  c.header('Content-Length', String(to - from + 1))
  if (part) c.header('Content-Range', `bytes ${from}-${to}/${file.size}`)
  const status = part ? 206 : 200
  return c.req.method === 'HEAD' ? c.body(null, status) : c.body(await file.read(part), status)
}

/** Names a file for the browser, in a way that old ones can read too. */
export function disposition(how: 'inline' | 'attachment', name: string) {
  const plainName = name.replace(/[^\x20-\x7e]|["\\%]/g, '_')
  const encoded = encodeURIComponent(name).replace(/['()*]/g, each => `%${each.charCodeAt(0).toString(16)}`)
  return `${how}; filename="${plainName}"; filename*=UTF-8''${encoded}`
}

/** Players ask for a part, to start somewhere in the middle. Several at once aren't needed, so all of it is sent. */
export function partOf(header: string | undefined, size: number) {
  const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '') ?? []
  if (first === undefined || last === undefined || (!first && !last)) return undefined
  const from = first ? Number(first) : Math.max(0, size - Number(last))
  const to = first && last ? Math.min(Number(last), size - 1) : size - 1
  if (first && last && Number(last) < from) return undefined
  return from >= size || from > to ? ('outside' as const) : { from, to }
}
