// Works out who is asking and what they may do. Every request starts here.

import { type Access, can, covers, type Level, levelOn, type Openness, type Permission } from '../shared/access.ts'
import { Refused } from '../shared/errors.ts'
import type { User } from '../shared/people.ts'
import { type Brand, brandsOf, findMember } from './data/people.ts'
import { typesIn } from './data/types.ts'
import type { Tools } from './tools.ts'

export interface Person extends User {
  brand: Brand
  access: Access
  /** Every type there is, including those hidden from them. Never shown as it is. */
  types: Openness[]
  /** The session they are using now. */
  session: string
}

export interface Visit {
  person?: Person
  /** Passed on to the browser when the session was extended, or has ended. */
  cookies: string[]
}

/** Finds the person a request comes from. Their access is read each time, so changes apply at once. */
export async function whoIs({ db, sessions }: Tools, headers: Headers): Promise<Visit> {
  const { user, token, cookies } = await sessions.find(headers)
  const person = user && token && (await openBrand(db, user, token))
  return person ? { person, cookies } : { cookies }
}

async function openBrand(db: Tools['db'], user: string, session: string): Promise<Person | undefined> {
  const [brand] = await brandsOf(db, user)
  const member = brand && (await findMember(db, brand.id, user))
  if (!member) return undefined
  const { id, name, email, access } = member
  return { id, name, email, access, types: await typesIn(db, brand.id), brand, session }
}

/** Stops anyone without a permission. */
export function needs(person: Person, permission: Permission) {
  if (!can(person.access, permission))
    throw new Refused({ code: 'not_allowed', message: "You don't have permission to do this." })
}

/** Stops people from giving, or taking over, more access than they have themselves. */
export function needsToCover(person: Person, access: Access) {
  if (!covers(person.access, access, person.types))
    throw new Refused({ code: 'more_than_you_have', message: 'This is more access than you have yourself.' })
}

/** What this person can do with a type. "none" also means there is no such type, so nobody learns of hidden ones. */
export function levelFor(person: Person, type: string): Level {
  const found = person.types.find(each => each.id === type)
  return found ? levelOn(person.access, found) : 'none'
}

/** Whether someone may see an entry. One in the trash is seen only by those who may change its type. */
export function seesEntry(person: Person, entry: { type: string; trashed: boolean }) {
  const level = levelFor(person, entry.type)
  return level === 'edit' || (level === 'view' && !entry.trashed)
}

/** Someone's access without any sign of types that the person asking can't see. */
export function showAccess(person: Person, access: Access): Access {
  const seen = Object.entries(access.types).filter(([type]) => levelFor(person, type) !== 'none')
  return { ...access, types: Object.fromEntries(seen) }
}

/**
 * Completes access that someone chose without knowing about types hidden from them.
 * What was set there before stays, and otherwise it gives nothing there.
 */
export function fillAccess(person: Person, access: Access, before?: Access): Access {
  const unknown = Object.keys(access.types).filter(type => levelFor(person, type) === 'none')
  if (unknown.length) {
    const [first, ...rest] = unknown.map(type => ({
      code: 'invalid_value' as const,
      field: `access.types.${type}`,
      message: 'There is no such type.',
    }))
    throw new Refused(first!, ...rest)
  }
  const types = { ...access.types }
  for (const type of person.types) {
    if (levelFor(person, type.id) !== 'none') continue
    const earlier = before?.types[type.id]
    if (earlier) types[type.id] = earlier
    else if (!type.private) types[type.id] = 'none'
  }
  return { ...access, types }
}

export const notFound = () => new Refused({ code: 'not_found', message: 'There is nothing at this address.' })
