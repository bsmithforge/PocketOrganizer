// Describes every address for other programs, in the form that their tools read (OpenAPI 3.1).
// docs/api.md is made from the same, by test/server/reference.test.ts.

import type { Hono } from 'hono'
import { z } from 'zod'
import { type About, aboutOf, type Who } from './about.ts'
import { problems } from './answers.ts'

export interface Address extends About {
  method: string
  /** With a colon before whatever stands for something, as in "/entries/:id". */
  path: string
}

/** Every address of the API that has been described. */
export const addressesOf = (app: Pick<Hono, 'routes'>): Address[] =>
  app.routes.flatMap(({ method, path, handler }) => {
    const said = aboutOf(handler)
    return said ? [{ method, path: path.replace(/^\/api\/v1/, ''), ...said }] : []
  })

export const whoInWords: Record<Who, string> = {
  open: 'Everyone, also without signing in.',
  own: 'Anyone who is signed in, about what they can see.',
  edit: 'Those who may change entries of that type.',
  bring: 'Those who may change entries of any type, or change types.',
  mine: 'Only whoever made it.',
  purge: 'Those who may change entries of that type, with the permission "purge".',
  types: 'Those with the permission "types".',
  people: 'Those with the permission "people".',
  settings: 'Those with the permission "settings".',
  send: 'Those who may see entries of that type, with the permission "send".',
}

type Json = Record<string, unknown>
const form = (schema: Json) => ({ 'application/json': { schema } })
const anyFile = { '*/*': { schema: { type: 'string', format: 'binary' } } }

export const statusOf = (address: About) => (address.isNew ? 201 : address.gives || address.givesFile ? 200 : 204)

export function describeApi(app: Pick<Hono, 'routes'>) {
  const schemas: Json = {}
  const toJson = (shape: z.ZodType, io: 'input' | 'output'): Json => {
    // Inside another, because a shape with a name is only referred to by it when it isn't the outermost.
    const made = z.toJSONSchema(z.strictObject({ it: shape }), { io, unrepresentable: 'any' })
    for (const [id, schema] of Object.entries(made.$defs ?? {})) {
      const other = schemas[id]
      if (other && JSON.stringify(other) !== JSON.stringify(schema)) throw new Error(`Two shapes are called "${id}"`)
      schemas[id] = schema
    }
    return made.properties!.it as Json
  }

  const paths: Record<string, Json> = {}
  for (const address of addressesOf(app)) {
    const { method, path, who, does, query, body, gives, takesFile, givesFile } = address
    const asked = query ? (toJson(query, 'input') as { properties: Record<string, Json>; required?: string[] }) : null
    const parameters = [
      ...[...path.matchAll(/:(\w+)/g)].map(([, name]) => ({
        name,
        in: 'path',
        required: true,
        schema: { type: 'string' },
      })),
      ...Object.entries(asked?.properties ?? {}).map(([name, { description, ...schema }]) => ({
        name,
        in: 'query',
        ...(description ? { description } : {}),
        required: asked?.required?.includes(name) ?? false,
        schema,
      })),
    ]
    const request = takesFile
      ? { description: takesFile, content: anyFile }
      : body && { content: form(toJson(body, 'input')) }
    const answer = gives ? { content: form(toJson(gives, 'output')) } : givesFile ? { content: anyFile } : {}

    const at = path.replace(/:(\w+)/g, '{$1}')
    paths[at] ??= {}
    paths[at][method.toLowerCase()] = {
      tags: [path.split('/')[1]],
      summary: does,
      description: whoInWords[who],
      ...(who === 'open' ? { security: [] } : {}),
      ...(parameters.length ? { parameters } : {}),
      ...(request ? { requestBody: { required: true, ...request } } : {}),
      responses: {
        [statusOf(address)]: { description: givesFile ?? (gives ? 'What was asked for' : 'It is done'), ...answer },
        default: { description: 'What is wrong, as a list', content: form(toJson(problems, 'output')) },
      },
    }
  }

  const description = {
    openapi: '3.1.0',
    info: {
      title: 'PocketOrganizer',
      version: 'v1',
      description: 'Made from the code. It may still change until there are API tokens.',
      license: { name: 'MIT', identifier: 'MIT' },
    },
    servers: [{ url: '/api/v1' }],
    security: [{ session: [] }],
    paths,
    components: {
      schemas,
      securitySchemes: {
        session: {
          type: 'apiKey',
          in: 'cookie',
          name: 'app.session_token',
          description: 'Comes from signing in. Its name starts with "__Secure-" when the app has an HTTPS address.',
        },
      },
    },
  }
  return JSON.parse(JSON.stringify(description).replaceAll('"#/$defs/', '"#/components/schemas/')) as typeof description
}
