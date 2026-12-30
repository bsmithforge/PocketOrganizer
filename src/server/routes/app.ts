// Every address the server answers.

import { inspect } from 'node:util'
import { serveStatic } from '@hono/node-server/serve-static'
import { type Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { secureHeaders } from 'hono/secure-headers'
import { z } from 'zod'
import { errorCodes, type Problem, Refused } from '../../shared/errors.ts'
import { notFound, whoIs } from '../access.ts'
import { say } from '../problem.ts'
import type { Tools } from '../tools.ts'
import { about } from './about.ts'
import { activityRoutes } from './activity.ts'
import { fileOfEntryRoutes } from './as-file.ts'
import { boardRoutes } from './boards.ts'
import { brandRoutes } from './brand.ts'
import { calendarRoutes } from './calendar.ts'
import { entryRoutes } from './entries.ts'
import { exportRoutes } from './export.ts'
import { fileRoutes, lockFiles } from './files.ts'
import { homeRoutes } from './home.ts'
import { importRoutes } from './imports.ts'
import { logRoutes } from './log.ts'
import { keep, openRoutes } from './open.ts'
import { peopleRoutes, type SignedIn } from './people.ts'
import { describeApi } from './reference.ts'
import { sendingRoutes } from './sending.ts'
import { severalRoutes } from './several.ts'
import { themeFiles } from './themes.ts'
import { typeRoutes } from './types.ts'
import { viewRoutes } from './views.ts'
import { sameSite } from './visitor.ts'

const answer = (c: Context, ...errors: [Problem, ...Problem[]]) => c.json({ errors }, errorCodes[errors[0].code])

const limitBody = bodyLimit({
  maxSize: 1024 * 1024,
  onError: c => answer(c, { code: 'too_large', most: 1, message: 'The request is larger than 1 MB.' }),
})

export function createApp(tools: Tools, webFolder: string, proxies = 0) {
  let description: object | undefined
  const api: Hono<SignedIn> = new Hono<SignedIn>()
    // Files, and zips to bring in, have limits of their own, counted as they arrive.
    .use((c, next) =>
      c.req.method === 'POST' && (c.req.path === '/api/v1/files' || c.req.path === '/api/v1/imports')
        ? next()
        : limitBody(c, next),
    )
    .use(sameSite(tools.address))
    .use(async (c, next) => {
      c.header('Cache-Control', 'no-store')
      await next()
    })
    .route('/', openRoutes(tools, proxies))
    .get(
      '/openapi.json',
      about('open', 'This description, for tools that read OpenAPI.', { gives: z.record(z.string(), z.unknown()) }),
      c => {
        // Not before someone asks, because every address has to be there by then.
        description ??= describeApi(api)
        return c.json(description)
      },
    )
    // Everything added below this needs someone who is signed in.
    .use(async (c, next) => {
      const visit = await whoIs(tools, c.req.raw.headers)
      if (!visit.person) throw new Refused({ code: 'not_signed_in', message: 'Sign in first.' })
      c.set('person', visit.person)
      keep(c, visit)
      await next()
    })
    .route('/', peopleRoutes(tools, proxies))
    .route('/', typeRoutes(tools))
    .route('/', entryRoutes(tools))
    .route('/', fileOfEntryRoutes(tools))
    .route('/', exportRoutes(tools))
    .route('/', importRoutes(tools))
    .route('/', logRoutes(tools))
    .route('/', viewRoutes(tools))
    .route('/', boardRoutes(tools))
    .route('/', sendingRoutes(tools))
    .route('/', calendarRoutes(tools))
    .route('/', severalRoutes(tools))
    .route('/', fileRoutes(tools))
    .route('/', homeRoutes(tools))
    .route('/', brandRoutes(tools))
    .route('/', activityRoutes(tools))

  const app = new Hono()
  app.onError((error, c) => {
    if (error instanceof Refused) return answer(c, ...(error.problems as [Problem]))
    // Someone stopped an upload, or lost the connection. Nobody is left to hear the answer.
    if (error.message === 'aborted' && 'code' in error && error.code === 'ECONNRESET') return c.body(null, 400)
    // Not only its stack, which some errors leave empty.
    say(`${c.req.method} ${c.req.path} failed: ${inspect(error)}`)
    return answer(c, { code: 'unexpected', message: 'Something went wrong. The details are in the server log.' })
  })
  // Before the others, because the last to finish has the last word.
  app.use('/api/v1/files/:id/content', lockFiles)
  app.use('/api/v1/logo/:id', lockFiles)
  app.use('/api/v1/entries/:id/file', lockFiles)
  app.use('/themes/*', lockFiles)
  app.use(
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
      xFrameOptions: 'DENY',
      // Says nothing about other sites on the same domain, which might not use HTTPS.
      strictTransportSecurity: 'max-age=15552000',
    }),
  )
  app.route('/api/v1', api)
  app.all('/api/*', () => {
    throw notFound()
  })

  app.route('/themes', themeFiles(tools))

  // The names of built files change with their content, so browsers can keep them.
  const files = (cache: string, path?: string) =>
    serveStatic({
      root: webFolder,
      precompressed: true,
      ...(path ? { path } : {}),
      onFound: (_, c) => {
        c.header('Cache-Control', cache)
      },
    })
  app.get('/assets/*', files('public, max-age=31536000, immutable'), c => c.notFound())
  // Every other address is a screen, which the interface works out for itself.
  app.get('*', files('no-cache'), files('no-cache', 'index.html'))
  return app
}
