// The people who are already here: what each may do, and helping them back in.

import { type Access, can, covers, tidyAccess } from '../../shared/access.ts'
import { Refused } from '../../shared/errors.ts'
import type { Member, NewLink } from '../../shared/people.ts'
import { fillAccess, needs, needsToCover, notFound, type Person, showAccess } from '../access.ts'
import { record } from '../data/activity.ts'
import { save } from '../data/database.ts'
import {
  addPasswordLink,
  invitationsMadeBy,
  passwordLinksFor,
  removePasswordLink,
  removePasswordLinksMadeBy,
} from '../data/links.ts'
import { brandsOf, changeMember, findMember, listMembers, removeMember, type StoredMember } from '../data/people.ts'
import { endSessions } from '../data/sign-in.ts'
import type { Tools } from '../tools.ts'
import { cancel } from './invitations.ts'

type Db = Tools['db']

export async function people({ db }: Tools, person: Person, after: string, limit: number): Promise<Member[]> {
  needs(person, 'people')
  return show(db, person, await listMembers(db, person.brand.id, after, limit))
}

export async function onePerson({ db }: Tools, person: Person, id: string): Promise<Member> {
  needs(person, 'people')
  const member = await findMember(db, person.brand.id, id)
  if (!member) throw notFound()
  return (await show(db, person, [member]))[0]!
}

/** Members as this person may see them. */
async function show(db: Db, person: Person, members: StoredMember[]): Promise<Member[]> {
  const links = await passwordLinksFor(
    db,
    members.map(each => each.id),
  )
  return members.map(each => {
    const passwordLink = links.get(each.id)
    return {
      ...each,
      access: showAccess(person, each.access),
      canChange: each.id !== person.id && covers(person.access, each.access, person.types),
      ...(passwordLink ? { passwordLink } : {}),
    }
  })
}

/** Finds someone this person may change. That is never themselves, so there is always an Owner left. */
async function findOther(db: Db, person: Person, id: string) {
  needs(person, 'people')
  const member = await findMember(db, person.brand.id, id)
  if (!member) throw notFound()
  if (id === person.id)
    throw new Refused({ code: 'not_allowed', message: 'Someone else has to change your access for you.' })
  needsToCover(person, member.access)
  return member
}

export async function changeAccess({ db }: Tools, person: Person, id: string, chosen: Access, marker: number) {
  return save(db, async db => {
    const before = await findOther(db, person, id)
    const access = fillAccess(person, chosen, before.access)
    needsToCover(person, access)
    if (!(await changeMember(db, person.brand.id, id, access, marker)))
      throw new Refused({ code: 'changed', message: 'Someone else has just changed this person. Look again first.' })
    const after = tidyAccess(access)
    await withdraw(db, person, id, before.access, after)
    await record(db, {
      action: 'access_changed',
      brand: person.brand.id,
      user: person.id,
      subject: id,
      details: { before: before.access, after },
    })
    return (await show(db, person, [{ ...before, access: after, marker: marker + 1 }]))[0]!
  })
}

export async function removePerson({ db }: Tools, person: Person, id: string) {
  await save(db, async db => {
    const { access } = await findOther(db, person, id)
    await removeMember(db, person.brand.id, id)
    await withdraw(db, person, id, access)
    if (!(await brandsOf(db, id)).length) await endSessions(db, id)
    await record(db, { action: 'person_removed', brand: person.brand.id, user: person.id, subject: id })
  })
}

/** Cancels links that would go around someone's new access. */
async function withdraw(db: Db, person: Person, id: string, before: Access, after?: Access) {
  // Made for them by someone who may have less than they do now.
  await removePasswordLink(db, id)
  if (after && covers(after, before, person.types)) return
  // Made by them, when they had more.
  await removePasswordLinksMadeBy(db, id)
  for (const invitation of await invitationsMadeBy(db, person.brand.id, id))
    if (!after || !can(after, 'people') || !covers(after, invitation.access, person.types))
      await cancel(db, person, invitation)
}

/** Makes a link with which someone can choose a new password. */
export async function helpWithPassword({ db, address }: Tools, person: Person, id: string): Promise<NewLink> {
  return save(db, async db => {
    await findOther(db, person, id)
    // Otherwise running one brand would give a way into another.
    if ((await brandsOf(db, id)).length > 1)
      throw new Refused({ code: 'not_allowed', message: 'This person also belongs to another brand.' })
    const { token, expires } = await addPasswordLink(db, id, person.id)
    await record(db, { action: 'password_link_made', brand: person.brand.id, user: person.id, subject: id })
    return { link: `${address}/new-password#${token}`, expires }
  })
}

export async function cancelPasswordLink({ db }: Tools, person: Person, id: string) {
  await save(db, async db => {
    await findOther(db, person, id)
    if (!(await removePasswordLink(db, id))) throw notFound()
    await record(db, { action: 'password_link_canceled', brand: person.brand.id, user: person.id, subject: id })
  })
}
