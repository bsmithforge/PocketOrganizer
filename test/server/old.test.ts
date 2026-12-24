// The daily clean-up: what has run out goes, and nothing else does.

import { expect, test } from 'vitest'
import { clearOut } from '../../src/server/actions/activity.ts'
import { newId } from '../../src/server/data/ids.ts'
import { startingAccess } from '../../src/shared/access.ts'
import { setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'

const day = 86_400_000
const ago = (days: number) => new Date(Date.now() - days * day).toISOString()

onBothEngines('the clean-up', db => {
  async function setUp() {
    const { owner, add } = await setUpInstall(db())
    const ed = await add('Ed')
    const sam = (await owner.ask('GET', '/session')).json.person.id as string
    const brand = (await db().selectFrom('brands').select('id').executeTakeFirstOrThrow()).id
    return { ed: ed.id, sam, brand }
  }

  test('removes what has run out, and keeps what has not', async () => {
    const { ed, sam } = await setUp()
    await db()
      .insertInto('sessions')
      .values([
        // The library fills in the rest of a session.
        { id: 'old', user_id: ed, token: 'old', expires_at: ago(1), created_at: ago(2), updated_at: ago(2) },
        { id: 'new', user_id: ed, token: 'new', expires_at: ago(-1), created_at: ago(2), updated_at: ago(2) },
      ] as never)
      .execute()
    await db()
      .insertInto('password_links')
      .values([
        { user_id: ed, hash: 'old', made_by: sam, expires_at: ago(1) },
        { user_id: sam, hash: 'new', made_by: sam, expires_at: ago(-1) },
      ])
      .execute()
    await db()
      .insertInto('rate_limits')
      .values([
        { key: 'old', count: 3, until: ago(1) },
        { key: 'new', count: 3, until: ago(-1) },
      ])
      .execute()

    await clearOut.run(db(), undefined)

    const sessions = await db().selectFrom('sessions').select('id').where('id', 'in', ['old', 'new']).execute()
    expect(sessions).toEqual([{ id: 'new' }])
    const links = await db().selectFrom('password_links').select('hash').execute()
    expect(links).toEqual([{ hash: 'new' }])
    const limits = await db().selectFrom('rate_limits').select('key').where('key', 'in', ['old', 'new']).execute()
    expect(limits).toEqual([{ key: 'new' }])
  })

  test('keeps invitations listed until 90 days after they ran out or ended', async () => {
    const { sam, brand } = await setUp()
    const make = (email: string, expires: number, ended: 'used' | 'canceled' | null = null, endedDays?: number) => ({
      ...{ id: newId(), brand_id: brand, email, access: JSON.stringify(startingAccess.viewer), hash: email },
      ...{ made_by: sam, created_at: ago(200), expires_at: ago(expires) },
      ended,
      ended_at: endedDays === undefined ? null : ago(endedDays),
    })
    await db()
      .insertInto('invitations')
      .values([
        make('waiting', -3),
        make('ran-out-lately', 89),
        make('ran-out-long-ago', 91),
        make('used-lately', 100, 'used', 89),
        make('used-long-ago', 100, 'used', 91),
        make('canceled-long-ago', 100, 'canceled', 120),
        make('canceled-lately', 100, 'canceled', 1),
      ])
      .execute()

    await clearOut.run(db(), undefined)

    const left = (await db().selectFrom('invitations').select('email').execute()).map(each => each.email)
    expect(left.filter(each => !each.startsWith('ed@')).sort()).toEqual([
      'canceled-lately',
      'ran-out-lately',
      'used-lately',
      'waiting',
    ])
  })

  test('drops only the records of signing in, and only after 90 days', async () => {
    const { sam, brand } = await setUp()
    const note = (action: string, days: number) => ({
      ...{ id: newId(), brand_id: brand, user_id: sam, action, subject: null, details: '{}' },
      at: ago(days),
    })
    const old = [note('signed_in', 91), note('entry_added', 400), note('joined', 400), note('settings_changed', 91)]
    await db()
      .insertInto('activity')
      .values([...old, note('signed_in', 89), note('signed_in', 1)])
      .execute()
    const count = async () => (await db().selectFrom('activity').select('id').execute()).length
    const before = await count()

    await clearOut.run(db(), undefined)

    expect(await count()).toBe(before - 1)
    const left = await db().selectFrom('activity').select('id').where('id', '=', old[0]!.id).execute()
    expect(left).toEqual([])
  })

  test('is a job that repeats every day', () => {
    expect(clearOut.every).toBe(day)
  })
})
