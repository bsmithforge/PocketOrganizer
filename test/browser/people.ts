// The install that the browser tests share, and quick ways to get into it.

import { type Browser, type BrowserContext, expect, type Page } from '@playwright/test'

export const setupCode = 'a code for tests'
export const owner = { name: 'Sam Lee', email: 'sam@example.com', password: 'a long password' }

/** From the last time the owner signed in. Only so many are let in each quarter of an hour, and there are more tests. */
let cookies: Awaited<ReturnType<BrowserContext['cookies']>> = []

/** Sets the install up, unless an earlier test has. */
export async function openAsOwner(page: Page) {
  const { name, email, password } = owner
  const setup = { code: setupCode, place: 'Harbour', timeZone: 'Europe/Paris', name, email, password }
  await page.request.post('/api/v1/setup', { data: setup })
  await page.context().addCookies(cookies)
  if (!(await page.request.get('/api/v1/members')).ok()) {
    await page.request.post('/api/v1/session', { data: { email, password } })
    cookies = await page.context().cookies()
  }
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible()
}

/** Adds a type without using the builder. */
export async function addType(page: Page, input: object) {
  const look = { icon: 'star', color: 'blue', private: false }
  const answer = await page.request.post('/api/v1/types', { data: { ...look, ...input } })
  expect(answer.status(), await answer.text()).toBe(201)
  return answer.json()
}

/** Adds a channel. A removed one keeps its name, so one of the same name is brought back instead. */
export async function addChannel(page: Page, data: { name: string; formatted?: boolean }) {
  const all = (await (await page.request.get('/api/v1/channels')).json()).items
  const old = all.find((each: { name: string }) => each.name === data.name)
  if (old) {
    const back = await page.request.patch(`/api/v1/channels/${old.id}`, {
      data: { marker: old.marker, removed: false, languages: [], formatted: data.formatted ?? true },
    })
    expect(back.status(), await back.text()).toBe(200)
    return back.json()
  }
  const answer = await page.request.post('/api/v1/channels', { data })
  expect(answer.status(), await answer.text()).toBe(201)
  return answer.json()
}

/** Adds an entry without using the form. */
export async function addEntry(page: Page, type: { id: string }, values: object, extra: object[] = []) {
  const answer = await page.request.post('/api/v1/entries', { data: { type: type.id, values, extra } })
  expect(answer.status(), await answer.text()).toBe(201)
  return answer.json()
}

/** Removes every type with all its entries, so that the next test starts with nothing. */
export async function removeTypes(page: Page) {
  const read = async (path: string) => (await (await page.request.get(`/api/v1${path}`)).json()).items
  for (const { id: type } of await read('/types')) {
    // A list gives no more than 100 at once.
    for (const list of [`/entries?type=${type}&limit=100`, `/entries?type=${type}&trashed=true&limit=100`])
      for (let items = await read(list); items.length; items = await read(list))
        for (const { id, trashed } of items)
          await (trashed
            ? page.request.post(`/api/v1/entries/${id}/delete-for-good`)
            : page.request.delete(`/api/v1/entries/${id}`))
    expect((await page.request.delete(`/api/v1/types/${type}`)).status()).toBe(204)
  }
}

/** Someone else, on their own device. */
export const otherPerson = async (browser: Browser) => (await browser.newContext()).newPage()

/** Someone else, invited by whoever uses this page, and signed in. */
export async function invite(page: Page, browser: Browser, name: string, access: object) {
  const email = `${name.toLowerCase()}@example.com`
  const all = { role: 'viewer', usual: 'view', permissions: [], types: {}, ...access }
  const invited = await page.request.post('/api/v1/invitations', { data: { email, access: all } })
  expect(invited.status(), await invited.text()).toBe(201)
  const other = await otherPerson(browser)
  const token = (await invited.json()).link.split('#')[1]
  await other.request.post('/api/v1/links/join', { data: { token, name, password: 'another password' } })
  return other
}

export async function removeOthers(page: Page) {
  const { items } = await (await page.request.get('/api/v1/members')).json()
  for (const { id, access } of items) if (access.role !== 'owner') await page.request.delete(`/api/v1/members/${id}`)
}

/** Opens a part of the type builder that starts closed, by the start of its line. */
export async function openSection(page: Page, label: string) {
  const line = page.getByRole('heading').getByRole('button', { name: new RegExp(`^${label}`) })
  if ((await line.getAttribute('aria-expanded')) === 'false') await line.click()
}
