// Using an invitation, or a link for a new password. Looking at a link never uses it up,
// because chat apps open links to build their previews.

import { type Problem, Refused } from '../../shared/errors.ts'
import { type LinkPurpose, leastPassword } from '../../shared/people.ts'
import { record } from '../data/activity.ts'
import { save } from '../data/database.ts'
import { addPasswordLink, endInvitation, openInvitation, openPasswordLink, removePasswordLink } from '../data/links.ts'
import { addMember, addUser, brandsOf, changeUser, findUser } from '../data/people.ts'
import { changePassword, hashPassword, isPasswordOf } from '../data/sign-in.ts'
import { CannotRun } from '../problem.ts'
import type { Tools } from '../tools.ts'
import { tryPassword } from './tries.ts'

type Db = Tools['db']

const ended = () =>
  new Refused({ code: 'link_ended', message: 'This link was used, replaced or canceled, or is over 7 days old.' })

async function findInvited(db: Db, token: string) {
  const invitation = await openInvitation(db, token)
  if (!invitation) throw ended()
  const user = await findUser(db, { email: invitation.email })
  const brands = user ? await brandsOf(db, user.id) : []
  if (brands.some(each => each.id === invitation.brand))
    throw new Refused({ code: 'already_member', message: 'You already belong here. Sign in instead.' })
  // Someone who was removed from everything starts again, with a new password.
  return { invitation, user, hasAccount: brands.length > 0 }
}

export async function describeLink({ db }: Tools, token: string): Promise<LinkPurpose> {
  const user = await openPasswordLink(db, token)
  if (user) {
    const [brand] = await brandsOf(db, user.id)
    return { kind: 'password', place: brand?.name ?? '', name: user.name, email: user.email }
  }
  const { invitation, hasAccount } = await findInvited(db, token)
  const { email, madeBy, place } = invitation
  return { kind: 'invitation', place, email, madeBy: madeBy.name, hasAccount }
}

/** Accepts an invitation. People who already have an account sign in with it. */
export async function join(
  { db, sessions }: Tools,
  { token, name, password }: { token: string; name?: string | undefined; password: string },
  visitor: string,
) {
  const { invitation, user, hasAccount } = await findInvited(db, token)
  const { email } = invitation
  if (hasAccount && !(await tryPassword(db, email, visitor, () => isPasswordOf(db, user!.id, password))))
    throw new Refused({ code: 'wrong_password', field: 'password', message: "That isn't the password you use here." })
  if (!hasAccount) checkNewPerson(name, password)

  const hash = hasAccount ? '' : await hashPassword(password)
  await save(db, async db => {
    if (!(await endInvitation(db, invitation.id, 'used'))) throw ended()
    let id = user?.id
    if (!id) id = await addUser(db, { name: name!, email, hash })
    else if (!hasAccount) {
      await changeUser(db, id, { name: name! })
      await changePassword(db, id, hash)
    }
    await addMember(db, invitation.brand, id, invitation.access)
    await record(db, { action: 'joined', brand: invitation.brand, user: id, subject: invitation.id })
  })
  return (await sessions.start(email, password))!
}

function checkNewPerson(name: string | undefined, password: string) {
  const problems: Problem[] = []
  if (!name) problems.push({ code: 'required', field: 'name', message: 'name is required.' })
  if (password.length < leastPassword)
    problems.push({
      code: 'too_short',
      field: 'password',
      least: leastPassword,
      message: `password must have at least ${leastPassword} characters.`,
    })
  if (problems.length) throw new Refused(...(problems as [Problem]))
}

/** Sets a new password and signs the person out everywhere else. */
export async function choosePassword({ db, sessions }: Tools, token: string, password: string) {
  if (!(await openPasswordLink(db, token))) throw ended()
  const hash = await hashPassword(password)
  const email = await save(db, async db => {
    const user = await openPasswordLink(db, token)
    if (!user || !(await removePasswordLink(db, user.id))) throw ended()
    await changePassword(db, user.id, hash)
    const [brand] = await brandsOf(db, user.id)
    await record(db, { action: 'password_changed', user: user.id, ...(brand ? { brand: brand.id } : {}) })
    return user.email
  })
  return (await sessions.start(email, password))!
}

/** For the command line, when nobody else can help someone back in. */
export async function rescue(db: Db, email: string) {
  return save(db, async db => {
    const user = await findUser(db, { email: email.trim().toLowerCase() })
    if (!user) throw new CannotRun(`Nobody here uses ${email}.`)
    const [brand] = await brandsOf(db, user.id)
    if (!brand) throw new CannotRun(`${email} was removed, so a new password wouldn't help. Invite them again.`)
    const { token } = await addPasswordLink(db, user.id, null)
    await record(db, { action: 'password_link_made', brand: brand.id, subject: user.id })
    return `/new-password#${token}`
  })
}
