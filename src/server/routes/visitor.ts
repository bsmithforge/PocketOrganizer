// Where a request comes from, and whether a browser was tricked into sending it.

import { isIP } from 'node:net'
import type { Context, MiddlewareHandler } from 'hono'
import { Refused } from '../../shared/errors.ts'
import { say } from '../problem.ts'

let warned = false

/** The address to count tries against. Proxies each add the address they saw to the end of a header. */
export function visitorOf(c: Context, proxies: number): string {
  const incoming = c.env?.incoming as { socket?: { remoteAddress?: string } } | undefined
  const header = c.req.header('x-forwarded-for')
  if (header && !proxies && !warned) {
    warned = true
    say(
      'A request came through a proxy. If one stands in front of PocketOrganizer, set TRUSTED_PROXIES to 1. Otherwise everyone shares one limit for wrong passwords.',
    )
  }
  const seen = [...(header?.split(',').map(each => each.trim()) ?? []), incoming?.socket?.remoteAddress ?? 'unknown']
  return network(seen[Math.max(0, seen.length - 1 - proxies)]!)
}

/** One home or server usually has a whole block of IPv6 addresses, so the block counts as one visitor. */
export function network(address: string) {
  const plain = address.replace(/^::ffff:(?=\d+\.)/i, '').replace(/%.*$/, '')
  if (isIP(plain) !== 6) return plain
  const [start, end] = plain.split('::').map(half => (half ? half.split(':') : [])) as [string[], string[]?]
  const all = end ? [...start, ...Array(8 - start.length - end.length).fill('0'), ...end] : start
  return `${all
    .slice(0, 4)
    .map(each => Number.parseInt(each, 16).toString(16))
    .join(':')}::/64`
}

/** Refuses changes that another website asked the browser to make. Other programs send neither header. */
export const sameSite =
  (address: string): MiddlewareHandler =>
  async (c, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
      const from = c.req.header('sec-fetch-site')
      const origin = c.req.header('origin')
      const own = from ? isOwn(from) : !origin || origin === address || URL.parse(origin)?.host === c.req.header('host')
      if (!own) throw new Refused({ code: 'not_same_site', message: 'Another website asked for this change.' })
    }
    await next()
  }

const isOwn = (from: string) => from === 'same-origin' || from === 'none'

/**
 * Refuses a download that another website started, since giving one out keeps a copy of it. Typing the address,
 * a bookmark and the app's own pages are fine, and so are other programs, which don't say where they come from.
 */
export const notFromElsewhere: MiddlewareHandler = async (c, next) => {
  const from = c.req.header('sec-fetch-site')
  if (from && !isOwn(from)) throw new Refused({ code: 'not_same_site', message: 'Another website asked for this.' })
  await next()
}
