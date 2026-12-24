// Asking people to join. An invitation is a link that someone copies and sends themselves.

import { type Access, covers } from '../../shared/access.ts'
import { Refused } from '../../shared/errors.ts'
import type { Invitation, NewLink } from '../../shared/people.ts'
import { fillAccess, needs, needsToCover, notFound, type Person, showAccess } from '../access.ts'
import { record } from '../data/activity.ts'
import { save } from '../data/database.ts'
import { addInvitation, endInvitation, findInvitation, listInvitations, type StoredInvitation } from '../data/links.ts'
import { findMember, findUser } from '../data/people.ts'
import type { Tools } from '../tools.ts'

type Db = Tools['db']

export async function waitingInvitations(
  { db }: Tools,
  person: Person,
  after: string,
  limit: number,
): Promise<Invitation[]> {
  needs(person, 'people')
  const found = await listInvitations(db, person.brand.id, after, limit)
  return found.map(each => ({
    ...each,
    access: showAccess(person, each.access),
    canChange: covers(person.access, each.access, person.types),
  }))
}

export async function invite({ db, address }: Tools, person: Person, email: string, chosen: Access) {
  needs(person, 'people')
  const access = fillAccess(person, chosen)
  needsToCover(person, access)
  return save(db, async db => {
    const user = await findUser(db, { email })
    if (user && (await findMember(db, person.brand.id, user.id)))
      throw new Refused({ code: 'already_member', field: 'email', message: 'This person is already here.' })
    const earlier = await findInvitation(db, person.brand.id, { email })
    if (earlier && earlier.expires > new Date().toISOString())
      throw new Refused({
        code: 'already_invited',
        field: 'email',
        message: 'An invitation for this address is already waiting. Replace or cancel that one.',
      })
    if (earlier) await endInvitation(db, earlier.id, 'canceled')
    return makeInvitation(db, person, email, access, address)
  })
}

async function makeInvitation(db: Db, person: Person, email: string, access: Access, address: string) {
  const { id, token, expires } = await addInvitation(db, person.brand.id, email, access, person.id)
  await record(db, { action: 'invited', brand: person.brand.id, user: person.id, subject: id, details: { access } })
  return { id, link: `${address}/join#${token}`, expires } satisfies NewLink & { id: string }
}

export async function cancelInvitation({ db }: Tools, person: Person, id: string) {
  needs(person, 'people')
  await save(db, async db => cancel(db, person, await find(db, person, id)))
}

/** Makes a new link with the same access. The old one stops working. */
export async function replaceInvitation({ db, address }: Tools, person: Person, id: string) {
  needs(person, 'people')
  return save(db, async db => {
    const old = await find(db, person, id)
    await cancel(db, person, old)
    return makeInvitation(db, person, old.email, old.access, address)
  })
}

async function find(db: Db, person: Person, id: string): Promise<StoredInvitation> {
  const invitation = await findInvitation(db, person.brand.id, { id })
  if (!invitation) throw notFound()
  needsToCover(person, invitation.access)
  return invitation
}

export async function cancel(db: Db, person: Person, { id }: StoredInvitation) {
  await endInvitation(db, id, 'canceled')
  await record(db, { action: 'invitation_canceled', brand: person.brand.id, user: person.id, subject: id })
}
