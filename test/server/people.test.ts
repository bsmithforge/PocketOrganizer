import { afterEach, expect, test, vi } from 'vitest'
import { rescue } from '../../src/server/actions/links.ts'
import { prepareSetup } from '../../src/server/actions/setup.ts'
import { newId } from '../../src/server/data/ids.ts'
import { addBrand, addMember } from '../../src/server/data/people.ts'
import { createApp } from '../../src/server/routes/app.ts'
import { type Access, startingAccess } from '../../src/shared/access.ts'
import { openBrowser, password, setUpInstall, toolsFor } from './browser.ts'
import { onBothEngines } from './engines.ts'

const { owner: ownerAccess, admin, editor, viewer } = startingAccess
const peopleOnly: Access = { role: 'viewer', usual: 'view', permissions: ['people'], types: {} }
const inDays = (days: number) =>
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + days * 24 * 60 * 60 * 1000 - 60_000 })
afterEach(() => {
  vi.useRealTimers()
})

test('IDs sort in the order they were made, however fast', async () => {
  const ids = Array.from({ length: 1000 }, newId)
  expect(ids).toEqual([...new Set(ids)].sort())
  expect(ids.every(id => /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id))).toBe(true)
})

onBothEngines('setting up', db => {
  const account = {
    name: ' Sam ',
    email: 'Sam@Example.com',
    password,
    place: 'Harbour',
    timeZone: 'Europe/Paris',
  }

  test('needs the code, and makes the first person an Owner', async () => {
    const code = (await prepareSetup({ db: db() }))!
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/)
    expect(await prepareSetup({ db: db() }), 'stays the same until it is used').toBe(code)

    const { ask } = openBrowser(createApp(toolsFor(db()), '.'))
    expect((await ask('GET', '/session')).json).toEqual({ state: 'setup' })
    expect((await ask('POST', '/setup', { ...account, code: 'AAAA-AAAA' })).codes).toEqual(['wrong_code code'])
    expect((await ask('GET', '/session')).json).toEqual({ state: 'setup' })

    const typed = code.toLowerCase().replace('-', ' ')
    expect((await ask('POST', '/setup', { ...account, code: typed })).status).toBe(204)
    expect((await ask('GET', '/session')).json).toEqual({
      state: 'signed_in',
      place: 'Harbour',
      look: { color: null, logo: null },
      themes: [],
      timeZone: 'Europe/Paris',
      person: { id: expect.any(String), name: 'Sam', email: 'sam@example.com' },
      access: ownerAccess,
      mostUpload: 1024 * 1024,
      languages: ['en'],
      language: 'en',
    })
    expect((await ask('POST', '/setup', { ...account, code, email: 'b@example.com' })).codes).toEqual([
      'already_set_up',
    ])
    expect(await prepareSetup({ db: db() }, 'another code')).toBeUndefined()
  })

  test('can be done only once, even by two people at the same moment', async () => {
    const code = await prepareSetup({ db: db() }, 'chosen code')
    const app = createApp(toolsFor(db()), '.')
    const answers = await Promise.all(
      ['a', 'b', 'c'].map(each =>
        openBrowser(app).ask('POST', '/setup', { ...account, code, email: `${each}@example.com` }),
      ),
    )
    expect(answers.map(each => each.status).sort()).toEqual([204, 409, 409])
    expect(await db().selectFrom('users').select('id').execute()).toHaveLength(1)
  })

  test('reports everything wrong at once, and limits guessing', async () => {
    await prepareSetup({ db: db() })
    const { ask } = openBrowser(createApp(toolsFor(db()), '.'))
    const wrong = { name: ' ', email: 'sam', password: 'short', place: 'Harbour', timeZone: 'Mars/Base', code: 'x' }
    const { json, codes } = await ask('POST', '/setup', wrong)
    expect(codes.sort()).toEqual([
      'invalid_value email',
      'invalid_value timeZone',
      'required name',
      'too_short password',
    ])
    expect(json.errors).toContainEqual(expect.objectContaining({ field: 'password', least: 10 }))

    const tries = []
    for (let i = 0; i < 11; i++) tries.push((await ask('POST', '/setup', { ...account, code: 'x' })).codes[0])
    expect(tries).toEqual([...Array(10).fill('wrong_code code'), 'too_many_tries'])
  })
})

onBothEngines('signing in', db => {
  test('works, and ends when asked', async () => {
    const { app } = await setUpInstall(db())
    const { ask, cookies } = openBrowser(app)
    expect((await ask('GET', '/session')).json).toEqual({
      state: 'signed_out',
      place: 'Harbour',
      look: { color: null, logo: null },
      themes: [],
    })
    expect((await ask('POST', '/session', { email: ' SAM@example.com', password })).status).toBe(204)
    expect((await ask('GET', '/session')).json).toMatchObject({ state: 'signed_in', person: { name: 'Sam' } })

    const stolen = new Map(cookies)
    expect((await ask('DELETE', '/session')).status).toBe(204)
    expect(cookies.size).toBe(0)
    for (const [name, value] of stolen) cookies.set(name, value)
    expect((await ask('GET', '/session')).json, 'the old cookie is worthless').toMatchObject({ state: 'signed_out' })
  })

  test('says the same for a wrong password and an unknown address', async () => {
    const { app } = await setUpInstall(db())
    const { ask } = openBrowser(app)
    const wrong = await ask('POST', '/session', { email: 'sam@example.com', password: 'wrong' })
    const unknown = await ask('POST', '/session', { email: 'nobody@example.com', password: 'wrong' })
    expect([wrong.status, wrong.json]).toEqual([401, unknown.json])
  })

  test('limits guessing by visitor, without locking anyone else out', async () => {
    const { app } = await setUpInstall(db())
    const guess = { email: 'sam@example.com', password: 'wrong' }
    const right = { email: 'sam@example.com', password }
    const visitor = openBrowser(app, '10.0.0.2')
    for (let i = 0; i < 9; i++) await visitor.ask('POST', '/session', guess)
    expect((await visitor.ask('POST', '/session', right)).status, 'starts counting again').toBe(204)

    const together = await Promise.all(Array.from({ length: 15 }, () => visitor.ask('POST', '/session', guess)))
    expect(together.filter(each => each.status === 401)).toHaveLength(10)
    const refused = await visitor.ask('POST', '/session', right)
    expect([refused.status, refused.json.errors[0].minutes]).toEqual([429, 15])
    expect((await openBrowser(app, '10.0.0.3').ask('POST', '/session', right)).status).toBe(204)
    inDays(1)
    expect((await visitor.ask('POST', '/session', right)).status).toBe(204)
  })

  test('lasts 30 days from the last visit', async () => {
    const { owner } = await setUpInstall(db())
    for (const [days, state] of [
      [20, 'signed_in'],
      [29, 'signed_in'],
      [31, 'signed_out'],
    ] as const) {
      inDays(days)
      expect((await owner.ask('GET', '/session')).json.state).toBe(state)
    }
  })

  test('keeps no passwords, links or visitor details that can be read', async () => {
    const { owner, inLink } = await setUpInstall(db())
    const { json } = await owner.ask('POST', '/invitations', { email: 'a@example.com', access: viewer })
    const everything = JSON.stringify([
      await db().selectFrom('accounts').selectAll().execute(),
      await db().selectFrom('invitations').selectAll().execute(),
      await db().selectFrom('sessions').selectAll().execute(),
      await db().selectFrom('rate_limits').selectAll().execute(),
    ])
    for (const secret of [password, inLink(json), '10.0.0.1']) expect(everything).not.toContain(secret)
  })
})

onBothEngines('invitations', db => {
  test('give exactly the access that was chosen, and work once', async () => {
    const { app, owner, inLink } = await setUpInstall(db())
    const access: Access = { role: 'editor', usual: 'none', permissions: ['types'], types: {} }
    const { json, status } = await owner.ask('POST', '/invitations', { email: 'Jo@Example.com', access })
    expect([status, json.link]).toEqual([201, expect.stringMatching(/^\/join#[\w-]{32}$/)])
    const token = inLink(json)

    const jo = openBrowser(app)
    for (let i = 0; i < 3; i++)
      expect((await jo.ask('POST', '/links/check', { token })).json).toEqual({
        kind: 'invitation',
        place: 'Harbour',
        email: 'jo@example.com',
        madeBy: 'Sam',
        hasAccount: false,
      })
    const unfinished = await jo.ask('POST', '/links/join', { token, password: 'short' })
    expect(unfinished.codes).toEqual(['required name', 'too_short password'])

    expect((await jo.ask('POST', '/links/join', { token, name: 'Jo', password })).status).toBe(204)
    expect((await jo.ask('GET', '/session')).json).toMatchObject({
      state: 'signed_in',
      person: { name: 'Jo', email: 'jo@example.com' },
      access,
    })
    for (const path of ['/links/check', '/links/join']) {
      const body = path === '/links/check' ? { token } : { token, name: 'Al', password }
      const again = await openBrowser(app).ask('POST', path, body)
      expect([again.status, again.codes]).toEqual([410, ['link_ended']])
    }
  })

  test('let in only one of two people who use the link at the same moment', async () => {
    const { app, owner, inLink } = await setUpInstall(db())
    const { json } = await owner.ask('POST', '/invitations', { email: 'jo@example.com', access: viewer })
    const answers = await Promise.all(
      ['Jo', 'Al'].map(name => openBrowser(app).ask('POST', '/links/join', { token: inLink(json), name, password })),
    )
    expect(answers.map(each => each.status).sort()).toEqual([204, 410])
  })

  test('are listed while they wait, and can be replaced or canceled', async () => {
    const { app, owner, add, inLink } = await setUpInstall(db())
    const opens = async (link: object) =>
      (await openBrowser(app).ask('POST', '/links/check', { token: inLink(link as { link: string }) })).status
    const first = (await owner.ask('POST', '/invitations', { email: 'jo@example.com', access: editor })).json
    const twice = await owner.ask('POST', '/invitations', { email: 'JO@example.com', access: viewer })
    expect(twice.codes).toEqual(['already_invited email'])

    const second = (await owner.ask('POST', `/invitations/${first.id}/replace`)).json
    expect([await opens(first), await opens(second)]).toEqual([410, 200])
    const { items } = (await owner.ask('GET', '/invitations')).json
    expect(items).toEqual([
      {
        id: second.id,
        email: 'jo@example.com',
        access: editor,
        expires: second.expires,
        madeBy: { id: expect.any(String), name: 'Sam' },
        canChange: true,
      },
    ])
    expect((await owner.ask('DELETE', `/invitations/${second.id}`)).status).toBe(204)
    expect(await opens(second)).toBe(410)
    expect((await owner.ask('GET', '/invitations')).json.items).toEqual([])
    expect((await owner.ask('DELETE', `/invitations/${second.id}`)).status).toBe(404)

    await add('Al')
    const here = await owner.ask('POST', '/invitations', { email: 'al@example.com', access: viewer })
    expect(here.codes).toEqual(['already_member email'])
  })

  test('run out after 7 days, and can then be sent again', async () => {
    const { app, owner, inLink } = await setUpInstall(db())
    const invitation = { email: 'jo@example.com', access: viewer }
    const token = inLink((await owner.ask('POST', '/invitations', invitation)).json)
    inDays(7)
    expect((await openBrowser(app).ask('POST', '/links/check', { token })).status).toBe(200)
    inDays(1)
    expect((await openBrowser(app).ask('POST', '/links/join', { token, name: 'Jo', password })).status).toBe(410)
    expect((await owner.ask('GET', '/invitations')).json.items).toHaveLength(1)
    expect((await owner.ask('POST', '/invitations', invitation)).status).toBe(201)
    expect((await owner.ask('GET', '/invitations')).json.items).toHaveLength(1)
  })
})

onBothEngines('what people may do', db => {
  test('nobody can give access they do not have', async () => {
    const { owner, add } = await setUpInstall(db())
    const jo = await add('Jo', peopleOnly)
    const target = await add('Al')
    const cases: [Access, number][] = [
      [ownerAccess, 403],
      [admin, 403],
      [editor, 403],
      [{ ...viewer, permissions: ['settings'] }, 403],
      // Claiming a role changes nothing: what counts is what comes with it.
      [{ ...peopleOnly, role: 'admin' }, 201],
      [viewer, 201],
      [{ ...viewer, usual: 'none' }, 201],
    ]
    for (const [access, status] of cases) {
      const invited = await jo.ask('POST', '/invitations', { email: `${Math.random()}@example.com`, access })
      expect([access, invited.status]).toEqual([access, status])
    }
    const marker = 1
    expect((await jo.ask('PATCH', `/members/${target.id}`, { access: admin, marker })).codes).toEqual([
      'more_than_you_have',
    ])
    expect((await jo.ask('PATCH', `/members/${target.id}`, { access: peopleOnly, marker })).status).toBe(200)

    const { json } = await owner.ask('POST', '/invitations', { email: 'eve@example.com', access: editor })
    for (const [method, path] of [
      ['DELETE', ''],
      ['POST', '/replace'],
    ] as const)
      expect((await jo.ask(method, `/invitations/${json.id}${path}`)).codes).toEqual(['more_than_you_have'])
  })

  test('nobody can touch someone who has more, or change themselves', async () => {
    const { owner, add } = await setUpInstall(db())
    const jo = await add('Jo', admin)
    const al = await add('Al', peopleOnly)
    const sam = (await owner.ask('GET', '/session')).json.person.id
    for (const [who, id, code] of [
      [al, jo.id, 'more_than_you_have'],
      [jo, sam, 'more_than_you_have'],
      [jo, jo.id, 'not_allowed'],
      [owner, sam, 'not_allowed'],
    ] as const) {
      expect((await who.ask('PATCH', `/members/${id}`, { access: viewer, marker: 1 })).codes).toEqual([code])
      expect((await who.ask('DELETE', `/members/${id}`)).codes).toEqual([code])
      expect((await who.ask('POST', `/members/${id}/password-link`)).codes).toEqual([code])
      expect((await who.ask('DELETE', `/members/${id}/password-link`)).codes).toEqual([code])
    }
  })

  test('changes apply at once, and two people cannot overwrite each other', async () => {
    const { owner, add } = await setUpInstall(db())
    const jo = await add('Jo', admin)
    expect((await jo.ask('GET', '/members')).status).toBe(200)
    const change = await owner.ask('PATCH', `/members/${jo.id}`, { access: viewer, marker: 1 })
    expect(change.json).toEqual({ id: jo.id, name: 'Jo', email: jo.email, access: viewer, marker: 2, canChange: true })
    expect((await jo.ask('GET', '/members')).codes).toEqual(['not_allowed'])
    const late = await owner.ask('PATCH', `/members/${jo.id}`, { access: editor, marker: 1 })
    expect([late.status, late.codes]).toEqual([409, ['changed']])
  })

  test('links someone made stop working when they lose the access to make them', async () => {
    const { app, owner, add, inLink } = await setUpInstall(db())
    const jo = await add('Jo', admin)
    const al = await add('Al')
    const status = async (token: string) => (await openBrowser(app).ask('POST', '/links/check', { token })).status
    const make = async (path: string, body?: object) => inLink((await jo.ask('POST', path, body)).json)
    const asEditor = await make('/invitations', { email: 'a@example.com', access: editor })
    const asViewer = await make('/invitations', { email: 'b@example.com', access: viewer })
    const reset = await make(`/members/${al.id}/password-link`)

    await owner.ask('PATCH', `/members/${jo.id}`, { access: peopleOnly, marker: 1 })
    expect([await status(asEditor), await status(asViewer), await status(reset)]).toEqual([410, 200, 410])
    await owner.ask('DELETE', `/members/${jo.id}`)
    expect(await status(asViewer)).toBe(410)
  })

  test('a link for someone stops working when they are given more access', async () => {
    const { app, owner, add, inLink } = await setUpInstall(db())
    const jo = await add('Jo', peopleOnly)
    const al = await add('Al')
    const token = inLink((await jo.ask('POST', `/members/${al.id}/password-link`)).json)
    await owner.ask('PATCH', `/members/${al.id}`, { access: ownerAccess, marker: 1 })
    expect((await openBrowser(app).ask('POST', '/links/new-password', { token, password })).status).toBe(410)
  })

  test('someone who is removed loses everything, and can be invited back as themselves', async () => {
    const { app, owner, add, inLink } = await setUpInstall(db())
    const jo = await add('Jo', admin)
    expect((await owner.ask('DELETE', `/members/${jo.id}`)).status).toBe(204)
    expect((await jo.ask('GET', '/session')).json.state).toBe('signed_out')
    expect((await jo.ask('GET', '/members')).status).toBe(401)
    const signIn = await jo.ask('POST', '/session', { email: jo.email, password })
    expect([signIn.codes, jo.cookies.size]).toEqual([['not_allowed'], 0])
    expect((await owner.ask('GET', '/members')).json.items).toHaveLength(1)

    const { json } = await owner.ask('POST', '/invitations', { email: jo.email, access: viewer })
    const back = openBrowser(app)
    const body = { token: inLink(json), name: 'Jo Lee', password: 'another password' }
    expect((await back.ask('POST', '/links/join', body)).status).toBe(204)
    expect((await back.ask('GET', '/session')).json).toMatchObject({
      person: { id: jo.id, name: 'Jo Lee' },
      access: viewer,
    })
    expect((await jo.ask('POST', '/session', { email: jo.email, password })).status).toBe(401)
  })

  test('one brand gives no way into another', async () => {
    const { app, owner, add, inLink } = await setUpInstall(db())
    const jo = await add('Jo')
    const other = await addBrand(db(), { name: 'Elsewhere', timeZone: 'UTC' })
    const eve = await add('Eve')
    await db().deleteFrom('members').where('user_id', '=', eve.id).execute()
    await addMember(db(), other, eve.id, ownerAccess)
    const invitation = (await owner.ask('POST', '/invitations', { email: 'a@example.com', access: viewer })).json

    expect((await eve.ask('GET', '/session')).json).toMatchObject({ state: 'signed_in', place: 'Elsewhere' })
    expect((await eve.ask('GET', '/members')).json.items).toMatchObject([{ name: 'Eve' }])
    expect((await eve.ask('GET', '/invitations')).json.items).toEqual([])
    for (const [method, path, body] of [
      ['GET', `/members/${jo.id}`],
      ['PATCH', `/members/${jo.id}`, { access: viewer, marker: 1 }],
      ['DELETE', `/members/${jo.id}`],
      ['POST', `/members/${jo.id}/password-link`],
      ['DELETE', `/invitations/${invitation.id}`],
      ['POST', `/invitations/${invitation.id}/replace`],
    ] as const)
      expect([method, path, (await eve.ask(method, path, body)).status]).toEqual([method, path, 404])

    // Someone in both keeps one account, and neither side can replace its password.
    const { json } = await eve.ask('POST', '/invitations', { email: jo.email, access: viewer })
    const token = inLink(json)
    expect((await jo.ask('POST', '/links/check', { token })).json).toMatchObject({ hasAccount: true })
    const wrong = await openBrowser(app).ask('POST', '/links/join', { token, name: 'x', password: 'not it at all' })
    expect(wrong.codes).toEqual(['wrong_password password'])
    expect((await openBrowser(app).ask('POST', '/links/join', { token, password })).status).toBe(204)
    expect((await owner.ask('POST', `/members/${jo.id}/password-link`)).codes).toEqual(['not_allowed'])
  })
})

onBothEngines('passwords and accounts', db => {
  test('a link sets a new password and signs out every other place', async () => {
    const { app, owner, add, inLink } = await setUpInstall(db())
    const jo = await add('Jo')
    const first = inLink((await owner.ask('POST', `/members/${jo.id}/password-link`)).json)
    const token = inLink((await owner.ask('POST', `/members/${jo.id}/password-link`)).json)
    const fresh = openBrowser(app)
    expect((await fresh.ask('POST', '/links/check', { token: first })).status, 'replaced').toBe(410)
    expect((await fresh.ask('POST', '/links/check', { token })).json).toEqual({
      kind: 'password',
      place: 'Harbour',
      name: 'Jo',
      email: jo.email,
    })
    const waiting = (await owner.ask('GET', '/members')).json.items[1]
    expect(waiting).toMatchObject({ name: 'Jo', passwordLink: expect.any(String) })
    expect((await jo.ask('GET', '/session')).json.state, 'unused links change nothing').toBe('signed_in')

    const change = { token, password: 'another password' }
    expect((await fresh.ask('POST', '/links/new-password', { ...change, password: 'short' })).status).toBe(400)
    expect((await fresh.ask('POST', '/links/new-password', change)).status).toBe(204)
    expect((await fresh.ask('GET', '/session')).json).toMatchObject({ person: { name: 'Jo' } })
    expect((await jo.ask('GET', '/session')).json.state).toBe('signed_out')
    expect((await jo.ask('POST', '/session', { email: jo.email, password })).status).toBe(401)
    expect((await fresh.ask('POST', '/links/new-password', change)).status).toBe(410)
    expect((await owner.ask('DELETE', `/members/${jo.id}/password-link`)).status).toBe(404)
  })

  test('a link runs out after 7 days', async () => {
    const { app, owner, add, inLink } = await setUpInstall(db())
    const jo = await add('Jo')
    const token = inLink((await owner.ask('POST', `/members/${jo.id}/password-link`)).json)
    expect((await owner.ask('GET', `/members/${jo.id}`)).json).toHaveProperty('passwordLink')
    inDays(8)
    expect((await openBrowser(app).ask('POST', '/links/new-password', { token, password })).status).toBe(410)
    expect((await owner.ask('GET', `/members/${jo.id}`)).json).toEqual({
      id: jo.id,
      name: 'Jo',
      email: jo.email,
      access: viewer,
      marker: 1,
      canChange: true,
    })
  })

  test('the command line can let an Owner back in', async () => {
    const { app } = await setUpInstall(db())
    const token = (await rescue(db(), 'Sam@example.com')).split('#')[1]!
    const fresh = openBrowser(app)
    expect((await fresh.ask('POST', '/links/new-password', { token, password: 'another password' })).status).toBe(204)
    await expect(rescue(db(), 'nobody@example.com')).rejects.toThrow('Nobody here uses')
  })

  test('people change their own name, and need their password for the rest', async () => {
    const { app, owner, add } = await setUpInstall(db())
    const jo = await add('Jo')
    const elsewhere = openBrowser(app)
    await elsewhere.ask('POST', '/session', { email: jo.email, password })
    expect((await jo.ask('PATCH', '/account', { name: 'Jo Lee', email: jo.email })).status).toBe(204)

    const next = 'another password'
    for (const [change, code] of [
      [{ email: 'new@example.com' }, 'required password'],
      [{ newPassword: next }, 'required password'],
      [{ newPassword: next, password: 'wrong' }, 'wrong_password password'],
      [{ newPassword: 'short', password }, 'too_short newPassword'],
      [{ email: 'sam@example.com', password }, 'already_exists email'],
    ] as const)
      expect((await jo.ask('PATCH', '/account', change)).codes).toEqual([code])

    const done = await jo.ask('PATCH', '/account', { email: 'new@example.com', newPassword: next, password })
    expect(done.status).toBe(204)
    expect((await jo.ask('GET', '/session')).json.person).toMatchObject({ name: 'Jo Lee', email: 'new@example.com' })
    expect((await elsewhere.ask('GET', '/session')).json.state).toBe('signed_out')
    expect((await elsewhere.ask('POST', '/session', { email: 'new@example.com', password: next })).status).toBe(204)
    expect((await owner.ask('GET', '/session')).json.state).toBe('signed_in')
  })

  test('everything is recorded, without personal details', async () => {
    const { owner, add } = await setUpInstall(db())
    const jo = await add('Jo', admin)
    await jo.ask('PATCH', '/account', { name: 'Jo Lee' })
    await owner.ask('POST', `/members/${jo.id}/password-link`)
    await owner.ask('PATCH', `/members/${jo.id}`, { access: viewer, marker: 1 })
    await owner.ask('DELETE', `/members/${jo.id}`)
    const records = await db().selectFrom('activity').selectAll().orderBy('id').execute()
    expect(records.map(each => each.action)).toEqual([
      'setup',
      'invited',
      'joined',
      'account_changed',
      'password_link_made',
      'access_changed',
      'person_removed',
    ])
    expect(records.every(each => each.user_id && each.brand_id)).toBe(true)
    expect(JSON.stringify(records)).not.toMatch(/Jo|example\.com/)
  })
})

onBothEngines('lists', db => {
  test('come in parts, with a marker for the next', async () => {
    const { owner } = await setUpInstall(db())
    for (let i = 0; i < 5; i++) await owner.ask('POST', '/invitations', { email: `${i}@example.com`, access: viewer })
    const emails: string[] = []
    let next = ''
    do {
      const { json } = await owner.ask('GET', `/invitations?limit=2&after=${next}`)
      emails.push(...json.items.map((each: { email: string }) => each.email))
      next = json.next
    } while (next)
    expect(emails).toEqual([0, 1, 2, 3, 4].map(i => `${i}@example.com`))
    expect((await owner.ask('GET', '/members?limit=1000&order=name')).codes).toEqual([
      'invalid_value limit',
      'unknown_name order',
    ])
  })
})
