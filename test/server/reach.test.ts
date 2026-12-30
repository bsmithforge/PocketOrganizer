// Who can reach what. Tries every address the API has.

import { expect, test } from 'vitest'
import { createApp } from '../../src/server/routes/app.ts'
import { addressesOf, statusOf } from '../../src/server/routes/reference.ts'
import { network } from '../../src/server/routes/visitor.ts'
import { startingAccess } from '../../src/shared/access.ts'
import { openBrowser, password, setUpInstall, toolsFor } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { upload } from './file-tools.ts'

const access = startingAccess.viewer
const type = { name: 'Thing', plural: 'Things', icon: 'star', color: 'blue', private: false }
const fields = [
  { name: 'Name', kind: 'text', title: true },
  { name: 'Size', kind: 'text', hidden: true },
  { name: 'Photos', kind: 'file', many: true },
  { name: 'Stage', kind: 'choice', options: [{ name: 'Idea' }, { name: 'Done' }] },
]

/**
 * A request that would otherwise work, for every address, with the query where one is needed. Who may
 * use each address is read from where it is described, so a new address has to be described and listed here.
 */
const addresses: Record<string, object | null> = {
  'GET /health': null,
  'GET /session': null,
  'POST /session': { email: 'sam@example.com', password },
  'DELETE /session': null,
  'POST /setup': { code: 'x', place: 'x', name: 'x', email: 'x@example.com', password, timeZone: 'UTC' },
  'POST /links/check': { token: 'x' },
  'POST /links/join': { token: 'x', password },
  'POST /links/new-password': { token: 'x', password },
  'PATCH /account': {},
  'GET /members': null,
  'GET /members/:id': null,
  'PATCH /members/:id': { access, marker: 1 },
  'DELETE /members/:id': null,
  'POST /members/:id/password-link': null,
  'DELETE /members/:id/password-link': null,
  'GET /invitations': null,
  'POST /invitations': { email: 'new@example.com', access },
  'DELETE /invitations/:id': null,
  'POST /invitations/:id/replace': null,
  // Shows only the types that someone can see. The tests for types look at that closely.
  'GET /types': null,
  'GET /types/:id': null,
  'POST /types': { ...type, plural: 'Others', fields },
  'PATCH /types/:id': { name: 'Other', marker: 1 },
  'DELETE /types/:id': null,
  'POST /types/:id/fields/:field/convert': { kind: 'number', marker: 1, apply: true },
  'DELETE /types/:id/fields/:field?marker=1': null,
  'POST /types/:id/extra-fields/adopt': { ref: 'extra:text:nickname', marker: 1 },
  // These show only what someone can see too. The tests for entries look at that closely.
  'GET /entries?type=:type': null,
  'GET /entries/:id': null,
  'GET /entries/:id/linked-from': null,
  'GET /search': null,
  'GET /types/:id/extra-fields': null,
  'GET /types/:id/values?field=entry:added_by': null,
  'GET /views': null,
  'GET /board?type=:type': null,
  'POST /types/:id/boards': { name: 'Step', lanes: ['Idea', 'Done'], view: 'Steps' },
  'DELETE /types/:id/boards/:view': null,
  'GET /home': null,
  'PUT /home': { widgets: [{ id: 'recent', kind: 'recent' }] },
  'DELETE /home': null,
  'GET /recent': null,
  'GET /brand': null,
  'PATCH /brand': { marker: 1, name: 'Other' },
  'PUT /brand/logo': null,
  'DELETE /brand/logo': null,
  'GET /logo/:id': null,
  'GET /languages': null,
  'PUT /languages': { languages: ['en', 'fr'], language: 'en' },
  'POST /views': { type: ':type', name: 'Theirs' },
  'PATCH /views/:id': { marker: 1, name: 'Other' },
  'DELETE /views/:id': null,
  'POST /entries': { type: ':type', values: { name: 'Other' } },
  'PATCH /entries/:id': { marker: '1-1', values: { name: 'Other' } },
  'PUT /entries/:id/place': { after: null },
  'POST /entries/:id/duplicate': {},
  'DELETE /entries/:id': null,
  'POST /entries/:id/restore': null,
  'POST /several/change': { entries: [{ id: ':entry', marker: '1-1' }], values: { name: 'Other' } },
  'POST /several/trash': { entries: [{ id: ':entry', marker: '1-1' }] },
  'POST /several/restore': { entries: [{ id: ':entry', marker: '1-1' }] },
  'POST /several/plan': { language: 'en', channel: ':channel', cells: [{ entry: ':entry', marker: 1 }], planned: null },
  'POST /several/sent': { language: 'en', channel: ':channel', cells: [{ entry: ':entry', marker: 1 }], anyway: true },
  'POST /several/unsend': { sends: [':send'] },
  'POST /entries/:id/delete-for-good': null,
  'GET /entries/:id/file': null,
  'GET /export?type=:type': null,
  'POST /imports': {},
  'GET /imports/:id/cards': null,
  'POST /imports/:id/choices': {},
  'POST /imports/:id': { marker: 'x' },
  'POST /imports/:id/undo': null,
  'DELETE /imports/:id': null,
  'POST /entries/:id/file/preview': { file: '---\nname: Other\n---\n' },
  'POST /entries/:id/file': { file: '---\nname: Other\n---\n', marker: 'x' },
  'POST /entries/:id/file/undo': { undo: 'x' },
  'GET /entries/:id/history': null,
  'GET /entries/:id/history/:version': null,
  'POST /entries/:id/history/:version/restore': { marker: '1-1' },
  'GET /entries/:id/log': null,
  'GET /entries/:id/story': null,
  'POST /entries/:id/log': { text: 'Other' },
  'PATCH /entries/:id/log/:item': { marker: 1, text: 'Other' },
  'DELETE /entries/:id/log/:item': null,
  'POST /entries/:id/log/:item/restore': null,
  'POST /entries/:id/log/:item/delete-for-good': null,
  // Anyone who can change at least one type may add one. What each can open is for the tests of files.
  'POST /files?name=a.txt': null,
  'GET /files/:id': null,
  'GET /files/:id/content': null,
  'PATCH /files/:id': { name: 'Other' },
  'POST /files/:id/delete-for-good': null,
  'GET /openapi.json': null,
  'GET /activity': null,
  'POST /entries/:id/open': null,
  'DELETE /entries/:id/open': null,
  'GET /channels': null,
  'POST /channels': { name: 'Elsewhere' },
  'PATCH /channels/:id': { marker: 1, name: 'Elsewhere' },
  'GET /entries/:id/releases': null,
  'PATCH /entries/:id/releases': { cells: [{ language: 'en', channel: ':channel', marker: 1 }], planned: '2026-12-16' },
  'PATCH /entries/:id/releases/:language/:channel': { marker: 0, planned: '2026-12-16' },
  'GET /entries/:id/releases/:language/:channel/sends': null,
  'POST /entries/:id/releases/:language/:channel/sends': { marker: 1, anyway: true },
  'GET /entries/:id/releases/:language/:channel/post': null,
  'PATCH /sends/:id': { marker: 1, note: 'Other' },
  'DELETE /sends/:id': null,
  'GET /calendar?from=2026-12-01&to=2026-12-31': null,
  'GET /to-send': null,
}

onBothEngines('every address', db => {
  test('refuses anyone who may not use it, and does nothing for them', async () => {
    const { app, owner, add } = await setUpInstall(db())
    const described = addressesOf(app)
    const found = app.routes
      .filter(({ method, path }) => method !== 'ALL' && path.startsWith('/api/v1/'))
      .map(({ method, path }) => `${method} ${path.replace('/api/v1', '')}`)
    expect(described.map(each => `${each.method} ${each.path}`).sort(), 'describe every address with about()').toEqual(
      [...new Set(found)].sort(),
    )
    expect(
      described.map(each => `${each.method} ${each.path}`).sort(),
      'add new addresses to the list in this test',
    ).toEqual(
      Object.keys(addresses)
        .map(each => each.split('?')[0])
        .sort(),
    )

    // Each has every permission except the one that some of these need.
    const all = { role: 'admin', usual: 'edit', types: {} }
    const without = {
      settings: await add('Lou', { ...all, permissions: ['types', 'purge', 'people', 'send'] }),
      people: await add('Jo', { ...all, permissions: ['types', 'purge', 'settings', 'send'] }),
      types: await add('Kim', { ...all, permissions: ['purge', 'people', 'settings', 'send'] }),
      purge: await add('Max', { ...all, permissions: ['types', 'people', 'settings', 'send'] }),
      edit: await add('Pat', { ...all, usual: 'view', permissions: ['types', 'purge', 'people', 'settings'] }),
      bring: await add('Cy', { ...all, usual: 'view', permissions: ['purge', 'people', 'settings'] }),
      send: await add('Sky', { ...all, permissions: ['types', 'purge', 'people', 'settings'] }),
    }
    const channel = (await owner.ask('POST', '/channels', { name: 'Blog' })).json
    const thing = (
      await owner.ask('POST', '/types', { ...type, fields, sending: true, channels: [{ id: channel.id }] })
    ).json
    const entry = (await owner.ask('POST', '/entries', { type: thing.id, values: { name: 'One' } })).json
    const item = (await owner.ask('POST', `/entries/${entry.id}/log`, { text: 'One' })).json
    const recorded = (
      await owner.ask('POST', `/entries/${entry.id}/releases/en/${channel.id}/sends`, { marker: 0, anyway: true })
    ).json
    // Something that the helpers of these tests can read as a reply, when it is sent.
    const file = await upload({ app }, owner, 'one.json', '{}')
    await owner.ask('PATCH', `/entries/${entry.id}`, { marker: entry.marker, values: { photos: [file.id] } })
    const { items: versions } = (await owner.ask('GET', `/entries/${entry.id}/history`)).json
    const view = (await owner.ask('POST', '/views', { type: thing.id, name: 'Mine' })).json
    const al = await add('Al')
    const invitation = (await owner.ask('POST', '/invitations', { email: 'a@example.com', access })).json
    await owner.ask('POST', `/members/${al.id}/password-link`)
    const everything = async () => [
      (await owner.ask('GET', '/members')).json,
      (await owner.ask('GET', '/invitations')).json,
      (await owner.ask('GET', '/types')).json,
      (await owner.ask('GET', `/entries/${entry.id}`)).json,
      (await owner.ask('GET', `/entries/${entry.id}/log`)).json,
      (await owner.ask('GET', `/entries/${entry.id}/history`)).json,
      (await owner.ask('GET', '/views')).json,
      (await owner.ask('GET', '/brand')).json,
      (await owner.ask('GET', '/home')).json,
      (await owner.ask('GET', `/files/${file.id}`)).json,
      (await owner.ask('GET', '/channels')).json,
      (await owner.ask('GET', `/entries/${entry.id}/releases`)).json,
      (await owner.ask('GET', `/entries/${entry.id}/releases/en/${channel.id}/sends`)).json,
    ]
    const before = await everything()

    for (const [address, body] of Object.entries(addresses)) {
      const [method, pattern] = address.split(' ') as [string, string]
      const said = described.find(each => `${each.method} ${each.path}` === address.split('?')[0])!
      const needs = said.who
      if (needs === 'open') continue
      const ids = {
        members: al.id,
        invitations: invitation.id,
        types: thing.id,
        entries: entry.id,
        files: file.id,
        views: view.id,
        channels: channel.id,
        sends: recorded.id,
      } as Record<string, string>
      const path = pattern
        .replace(':id', ids[pattern.split('/')[1]!]!)
        .replace(':field', thing.fields[1].id)
        .replace(':item', item.id)
        .replace(':version', versions[0].id)
        .replace(':type', thing.id)
        .replace(':language', 'en')
        .replace(':channel', channel.id)
        .replace(':view', view.id)
      const filled = JSON.stringify(body)
        .replace(':type', thing.id)
        .replace(':entry', entry.id)
        .replace(':send', recorded.id)
      const sent = body ? JSON.parse(filled.replace(':channel', channel.id)) : undefined
      const stranger = await openBrowser(app).ask(method, path, sent)
      expect([address, stranger.status, stranger.codes]).toEqual([address, 401, ['not_signed_in']])
      const { status, codes } = await without[needs === 'own' || needs === 'mine' ? 'people' : needs].ask(
        method,
        path,
        sent,
      )
      const refused = needs === 'mine' ? [404, ['not_found']] : [403, ['not_allowed']]
      expect([address, status, codes]).toEqual([address, ...(needs === 'own' ? [statusOf(said), []] : refused)])
    }
    expect(await everything()).toEqual(before)
    expect((await openBrowser(app).ask('GET', '/nothing')).status).toBe(401)
    expect((await owner.ask('GET', '/nothing')).status).toBe(404)
  })

  test('refuses changes that another website asks for', async () => {
    const { app, tools } = await setUpInstall(db())
    const body = { email: 'sam@example.com', password }
    const elsewhere = createApp({ ...tools, address: 'https://things.example' }, '.')
    for (const [headers, allowed] of [
      [{}, true],
      [{ 'sec-fetch-site': 'same-origin' }, true],
      [{ 'sec-fetch-site': 'none' }, true],
      [{ 'sec-fetch-site': 'same-site' }, false],
      [{ 'sec-fetch-site': 'cross-site' }, false],
      // Browsers leave that header out on plain HTTP, but send this one.
      [{ origin: 'http://192.168.1.5:3000', host: '192.168.1.5:3000' }, true],
      [{ origin: 'http://evil.example', host: '192.168.1.5:3000' }, false],
      [{ origin: 'null', host: '192.168.1.5:3000' }, false],
      [{ origin: 'https://things.example', host: 'inside:3000' }, true],
    ] as [Record<string, string>, boolean][]) {
      const app_ = headers.origin === 'https://things.example' ? elsewhere : app
      const { status, codes } = await openBrowser(app_).ask('POST', '/session', body, headers)
      expect([headers, status, codes]).toEqual([headers, ...(allowed ? [204, []] : [403, ['not_same_site']])])
    }
  })

  test('a download that another website starts is refused, since a copy of it is kept', async () => {
    const { owner } = await setUpInstall(db())
    const type = await owner.ask('POST', '/types', {
      ...{ name: 'Note', plural: 'Notes', icon: 'star', color: 'green', private: false },
      fields: [{ name: 'Name', kind: 'text', title: true }],
    })
    const entry = await owner.ask('POST', '/entries', { type: type.json.id, values: { name: 'Hi' } })
    for (const path of ['/export', `/entries/${entry.json.id}/file`])
      for (const [headers, allowed] of [
        [{}, true],
        [{ 'sec-fetch-site': 'same-origin' }, true],
        [{ 'sec-fetch-site': 'none' }, true],
        [{ 'sec-fetch-site': 'same-site' }, false],
        [{ 'sec-fetch-site': 'cross-site' }, false],
      ] as [Record<string, string>, boolean][]) {
        const { status, codes } = await owner.ask('GET', path, undefined, headers)
        expect([path, headers, status, codes]).toEqual([
          path,
          headers,
          ...(allowed ? [200, []] : [403, ['not_same_site']]),
        ])
      }
  })

  test('cookies are kept from scripts and other sites, and answers are never stored', async () => {
    const { owner, tools } = await setUpInstall(db())
    const body = { email: 'sam@example.com', password }
    const plain = await owner.ask('POST', '/session', body)
    expect(plain.headers.getSetCookie()).toEqual([expect.stringMatching(/HttpOnly; SameSite=Lax/i)])
    expect(plain.headers.getSetCookie()[0]).not.toMatch(/; Secure/i)
    expect(plain.headers.get('cache-control')).toBe('no-store')
    const overHttps = createApp(toolsFor(tools.db, 'https://things.example'), '.')
    const cookie = (await openBrowser(overHttps).ask('POST', '/session', body)).headers.getSetCookie()[0]
    expect(cookie).toMatch(/^__Secure-.*; Secure/i)
  })

  test('behind a proxy, each visitor has their own limit', async () => {
    const guess = { email: 'sam@example.com', password: 'wrong' }
    const { app } = await setUpInstall(db(), 1)
    const proxy = openBrowser(app, '172.17.0.1')
    const from = (address: string) => ({ 'x-forwarded-for': `1.1.1.1, ${address}` })
    for (let i = 0; i < 10; i++) await proxy.ask('POST', '/session', guess, from('8.8.8.8'))
    expect((await proxy.ask('POST', '/session', guess, from('8.8.8.8'))).status).toBe(429)
    expect((await proxy.ask('POST', '/session', guess, from('9.9.9.9'))).status).toBe(401)
  })

  test('without one, nobody can pretend to be someone else', async () => {
    const guess = { email: 'sam@example.com', password: 'wrong' }
    const { app } = await setUpInstall(db())
    const { ask } = openBrowser(app)
    for (let i = 0; i < 10; i++) await ask('POST', '/session', guess, { 'x-forwarded-for': `8.8.8.${i}` })
    expect((await ask('POST', '/session', guess, { 'x-forwarded-for': '8.8.8.99' })).status).toBe(429)
  })
})

test('addresses of one home count as one visitor', () => {
  expect(network('::ffff:10.0.0.1')).toBe('10.0.0.1')
  expect(network('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2::/64')
  expect(network('2001:0db8:0001:0002::9')).toBe('2001:db8:1:2::/64')
  expect(network('fe80::1%en0')).toBe('fe80:0:0:0::/64')
  expect(network('::1')).toBe('0:0:0:0::/64')
  expect(network('unknown')).toBe('unknown')
})
