// What someone sends to bring in waits for them while they look at what it would do. It is kept where uploads
// arrive, in the data folder, under a name nobody can guess, which is emptied whenever the app starts.

import { randomUUID } from 'node:crypto'
import { can } from '../../shared/access.ts'
import { Refused } from '../../shared/errors.ts'
import type { ImportCard } from '../../shared/imports.ts'
import { levelFor, notFound, type Person } from '../access.ts'
import type { Arrived } from '../data/storage.ts'
import type { Tools } from '../tools.ts'

export interface Held {
  brand: string
  user: string
  /** What arrived, as it arrived. */
  content: Arrived
  until: number
  timer: NodeJS.Timeout
  /** The cards of the last preview of it, to give them a page at a time. */
  cards?: ImportCard[]
  /** The type it was dropped on, whose entries a folder brought as it is becomes. */
  into?: string
  /** The ID of each type it would make, by its key in the zip, the same each time it is looked at. */
  types: Map<string, string>
}
/** Only kept in memory, because the page that shows it is gone when the app stops. */
export type Holding = Map<string, Held>

const lasts = 60 * 60_000
/** A few at once, for someone working in two tabs, so that nobody can fill the disk. */
const mostEach = 3

/** Takes in what someone sends, and keeps it for them. Gives what to ask for it by. */
export async function hold(
  tools: Pick<Tools, 'files' | 'held' | 'mostImport'>,
  person: Person,
  content: ReadableStream<Uint8Array>,
  into?: string | undefined,
): Promise<string> {
  needsToBring(person)
  const arrived = await tools.files.take(content, tools.mostImport)
  if (!arrived)
    throw new Refused({
      code: 'too_large',
      most: Math.floor(tools.mostImport / 1024 / 1024),
      message: `What is brought in at once can be up to ${Math.floor(tools.mostImport / 1024 / 1024)} MB.`,
    })
  const theirs = [...tools.held].filter(([, each]) => each.user === person.id && each.brand === person.brand.id)
  for (const [key] of theirs.slice(0, Math.max(0, theirs.length - mostEach + 1))) await drop(tools, key)
  const key = randomUUID()
  const timer = setTimeout(() => drop(tools, key), lasts)
  timer.unref()
  tools.held.set(key, {
    ...{
      brand: person.brand.id,
      user: person.id,
      content: arrived,
      until: Date.now() + lasts,
      timer,
      types: new Map(),
    },
    ...(into ? { into } : {}),
  })
  return key
}

/** Someone who may only look has nothing to bring in, so they keep nothing here. */
export function needsToBring(person: Person) {
  if (!can(person.access, 'types') && !person.types.some(each => levelFor(person, each.id) === 'edit'))
    throw new Refused({ code: 'not_allowed', message: "You don't have permission to do this." })
}

/** What this person sent, as long as it is still kept. Anyone else's is not found, as if it never was. */
export function heldFor(tools: Pick<Tools, 'held'>, person: Person, key: string): Arrived {
  needsToBring(person)
  const held = tools.held.get(key)
  if (!held || held.user !== person.id || held.brand !== person.brand.id || held.until < Date.now()) throw notFound()
  return held.content
}

/** What is kept beside what this person sent. Anyone else's is not found. */
export function heldWith(tools: Pick<Tools, 'held'>, person: Person, key: string): Held {
  heldFor(tools, person, key)
  return tools.held.get(key)!
}

/** Removes what this person sent, once it is brought in, or when they cancel. Anyone else's is not found. */
export async function letGo(tools: Pick<Tools, 'held'>, person: Person, key: string) {
  heldFor(tools, person, key)
  await drop(tools, key)
}

async function drop(tools: Pick<Tools, 'held'>, key: string) {
  const held = tools.held.get(key)
  if (!held) return
  tools.held.delete(key)
  clearTimeout(held.timer)
  await held.content.drop()
}

/** Removes everything that is waiting, when the app stops. */
export async function letGoOfAll(tools: Pick<Tools, 'held'>) {
  await Promise.all([...tools.held.keys()].map(key => drop(tools, key)))
}
