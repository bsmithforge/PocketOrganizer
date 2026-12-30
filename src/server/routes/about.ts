// Says what an address does, right where the address is. The reference for other programs is made
// from this, so it can't fall behind. See reference.ts.

import type { MiddlewareHandler } from 'hono'
import type { z } from 'zod'

/**
 * Who can use an address. "open" is everyone, "own" anyone who is signed in, about what they can see,
 * "edit" those who may change entries of that type, "bring" those who may change entries of any type or change types,
 * and "mine" only whoever made it. The others are permissions.
 */
export const who = ['open', 'own', 'edit', 'bring', 'mine', 'purge', 'types', 'people', 'settings', 'send'] as const
export type Who = (typeof who)[number]

export interface About {
  who: Who
  does: string
  query?: z.ZodType
  body?: z.ZodType
  /** What it answers with. Nothing if it is left out. */
  gives?: z.ZodType
  /** For what isn't JSON: what it is, in words. */
  takesFile?: string
  givesFile?: string
  /** 201 for something new, and otherwise 200, or 204 without an answer. */
  isNew?: true
}

const known = new WeakMap<object, About>()
export const aboutOf = (handler: object) => known.get(handler)

export function about(who: Who, does: string, rest: Omit<About, 'who' | 'does'> = {}): MiddlewareHandler {
  const pass: MiddlewareHandler = (_, next) => next()
  known.set(pass, { who, does, ...rest })
  return pass
}
